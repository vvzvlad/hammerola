"""Accounts, roles on projects and browser sign-ins, in one sqlite file.

`data/accounts.db` holds who may come in and what each may do (SPEC 7.5):

  * `accounts`: a login, its password (a PBKDF2 hash, or NULL), whether that
    password is a one-time one still unused, the personal token itself and the
    Google account bound to it (`google_sub`, bound by the first Google
    sign-in, `sign_in_google`);
  * `sessions`: the sha256 of each browser sign-in's token;
  * `members`: `read` or `write` on one project. The hub's admin is not written
    here; the admin may do everything (`HUB_ADMIN`, `ensure_admin`);
  * `guests`: a row per project whose guest view is on, a page anyone with a
    link may open without an account. No row, no guest view.

One connection per operation: `sqlite3` connections work in the thread that
made them, and the server answers every connection in a thread of its own.
A change of several rows is one `BEGIN IMMEDIATE` transaction, and there is no
state in memory, so no disagreement between the file and a copy of it. A hash
costs ~0.4 s and is computed before a transaction opens, never inside one.

The personal token is stored as it is, because the account menu shows it
whenever its owner asks. A session is stored hashed: nobody is shown it again.
"""

import base64
import contextlib
import hashlib
import hmac
import re
import secrets
import sqlite3
from pathlib import Path
from urllib.parse import quote

from src.store import atomic_write_bytes

# A login is lower case, 1-128 characters, and starts with a letter or a digit:
# a login of `..` would be folded out of `DELETE /api/v1/accounts/<login>` by a
# browser before it was sent. The apostrophe is there for Google Workspace
# addresses, which may carry one.
LOGIN_RE = re.compile(r"\A[a-z0-9][a-z0-9._@+'-]{0,127}\Z")

# PBKDF2-HMAC-SHA256 at the iteration count OWASP's Password Storage Cheat
# Sheet gives. A module constant so a test can lower it; a stored hash carries
# its own count, so raising this leaves the old hashes valid.
PASSWORD_ITERATIONS = 600_000
PASSWORD_SCHEME = "pbkdf2_sha256"
SALT_BYTES = 16
MIN_PASSWORD_CHARS = 8

ROLE_READ = "read"
ROLE_WRITE = "write"
ROLES = (ROLE_READ, ROLE_WRITE)
# What a request's role is for the admin; never stored in `members`.
ROLE_ADMIN = "admin"

# The answers of `login` that are not a session.
LOGIN_SET_PASSWORD = "set_password"
LOGIN_TOO_SHORT = "too_short"
LOGIN_WRONG = "wrong"

# The answers of `sign_in_google` that are not a session.
GOOGLE_NO_ACCOUNT = "no_account"
GOOGLE_OTHER_ACCOUNT = "other_account"

ACCOUNTS_FILE = "accounts.db"
SECRET_FILE = "hub-secret"

SCHEMA = """
CREATE TABLE IF NOT EXISTS accounts (
    login      TEXT PRIMARY KEY,
    password   TEXT,
    one_time   INTEGER NOT NULL DEFAULT 0,
    token      TEXT UNIQUE,
    google_sub TEXT UNIQUE
);
CREATE TABLE IF NOT EXISTS sessions (
    hash  TEXT PRIMARY KEY,
    login TEXT NOT NULL REFERENCES accounts(login) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS members (
    pid   TEXT NOT NULL,
    login TEXT NOT NULL REFERENCES accounts(login) ON DELETE CASCADE,
    role  TEXT NOT NULL CHECK (role IN ('read', 'write')),
    PRIMARY KEY (pid, login)
);
CREATE TABLE IF NOT EXISTS guests (
    pid TEXT PRIMARY KEY   -- a row: guest view is on for this project
);
"""


class AccountsUnreadable(Exception):
    """`accounts.db` cannot be read: the hub does not start, since opening
    the doors is the wrong way to fail."""


class LoginTaken(Exception):
    """A login that already names an account."""


def normalize_login(raw) -> str | None:
    """The login `raw` stands for, lower-cased, or None when it is not one."""
    if not isinstance(raw, str):
        return None
    login = raw.lower()
    return login if LOGIN_RE.match(login) else None


def hash_password(password: str, iterations: int | None = None) -> str:
    """`pbkdf2_sha256$<iterations>$<salt b64>$<hash b64>`."""
    iterations = PASSWORD_ITERATIONS if iterations is None else iterations
    salt = secrets.token_bytes(SALT_BYTES)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt,
                                 iterations)
    return "$".join((PASSWORD_SCHEME, str(iterations),
                     base64.b64encode(salt).decode("ascii"),
                     base64.b64encode(digest).decode("ascii")))


def check_password(stored: str | None, password: str) -> bool:
    """Does `password` match `stored`? The count of iterations is the one the
    string carries."""
    if not stored:
        return False
    try:
        scheme, iterations, salt, digest = stored.split("$")
        salt, digest = base64.b64decode(salt), base64.b64decode(digest)
        iterations = int(iterations)
    except ValueError:
        return False
    if scheme != PASSWORD_SCHEME:
        return False
    return hmac.compare_digest(
        hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt,
                            iterations), digest)


def new_token() -> str:
    """A personal token or a session's."""
    return secrets.token_urlsafe(32)


def new_one_time_password() -> str:
    """Letters and digits only, so a messenger does not cut the trailing `-`
    or `_` off a link that carries it."""
    return secrets.token_hex(8)


def _session_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def hub_secret(data_dir) -> str:
    """The secret the keys of a build's files are derived from
    (`src.app.files_key`): made at the first start, only read after."""
    path = Path(data_dir) / SECRET_FILE
    try:
        value = path.read_text(encoding="utf-8").strip()
    except FileNotFoundError:
        value = ""
    if not value:
        value = secrets.token_hex(32)
        path.parent.mkdir(parents=True, exist_ok=True)
        atomic_write_bytes(path, value.encode("utf-8"))
    return value


class AccountStore:
    """The accounts, sessions and roles of one hub, in `path`."""

    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        try:
            with self._connect() as connection:
                # Once, here: the mode is kept by the file. WAL so a read does
                # not wait for a write.
                connection.execute("PRAGMA journal_mode=WAL")
                verdict = connection.execute("PRAGMA quick_check").fetchone()
                if verdict is None or verdict[0] != "ok":
                    raise AccountsUnreadable(
                        f"accounts.db is unreadable: {verdict}")
                connection.executescript(SCHEMA)
        except sqlite3.DatabaseError as error:
            raise AccountsUnreadable(
                f"accounts.db is unreadable: {error}") from error

    @contextlib.contextmanager
    def _connect(self):
        # `foreign_keys` is a setting of its own connection.
        connection = sqlite3.connect(str(self.path), isolation_level=None)
        try:
            connection.execute("PRAGMA busy_timeout=5000")
            connection.execute("PRAGMA foreign_keys=ON")
            yield connection
        finally:
            connection.close()

    @contextlib.contextmanager
    def _transaction(self):
        with self._connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            try:
                yield connection
            except BaseException:
                connection.execute("ROLLBACK")
                raise
            connection.execute("COMMIT")

    # -- who is asking ---------------------------------------------
    def identify(self, presented: str):
        """`(login, session hash or None)` of a presented value: a personal
        token as it is, or else a session by its hash. `(None, None)` when it
        is neither."""
        with self._connect() as connection:
            row = connection.execute(
                "SELECT login FROM accounts WHERE token = ?",
                (presented,)).fetchone()
            if row is not None:
                return row[0], None
        return self.identify_session(presented)

    def identify_session(self, presented: str):
        """`(login, session hash)` of a browser sign-in, `(None, None)` when
        `presented` is not one: what a cookie may carry, a personal token not."""
        digest = _session_hash(presented)
        with self._connect() as connection:
            row = connection.execute(
                "SELECT login FROM sessions WHERE hash = ?",
                (digest,)).fetchone()
        return (row[0], digest) if row is not None else (None, None)

    def end_session(self, digest: str) -> None:
        """Forget one browser sign-in, by its hash."""
        with self._transaction() as connection:
            connection.execute("DELETE FROM sessions WHERE hash = ?",
                               (digest,))

    def login_of_token(self, token: str) -> str | None:
        """The account a personal token belongs to; a session does not count
        (`Authorization: Basic` carries the token only)."""
        with self._connect() as connection:
            row = connection.execute(
                "SELECT login FROM accounts WHERE token = ?",
                (token,)).fetchone()
        return row[0] if row is not None else None

    # -- creating --------------------------------------------------
    def create(self, login: str, password_hash: str | None = None,
               one_time: bool = False) -> None:
        try:
            with self._transaction() as connection:
                connection.execute(
                    "INSERT INTO accounts (login, password, one_time) "
                    "VALUES (?, ?, ?)", (login, password_hash, int(one_time)))
        except sqlite3.IntegrityError as error:
            raise LoginTaken(login) from error

    def create_with_one_time_password(self, login: str) -> str:
        """A new account and the one-time password it can come in with."""
        password = new_one_time_password()
        self.create(login, hash_password(password), one_time=True)
        return password

    def ensure_admin(self, login: str, google: bool) -> str | None:
        """Make sure the admin's account exists and can be come in to.

        -> a fresh one-time password when the account has none that works (it
        is new, or its password is unused, or it has no password), else None.
        An account bound to a Google account, on a hub where `google` is
        configured, can be come in to without one, and may never have a
        password: it would get a new one at every start.
        """
        with self._connect() as connection:
            row = connection.execute(
                "SELECT password, one_time, google_sub FROM accounts "
                "WHERE login = ?", (login,)).fetchone()
        if row is not None and row[0] is not None and not row[1]:
            return None
        if row is not None and google and row[2] is not None:
            return None
        password = new_one_time_password()
        hashed = hash_password(password)
        with self._transaction() as connection:
            connection.execute(
                "INSERT INTO accounts (login, password, one_time) "
                "VALUES (?, ?, 1) ON CONFLICT(login) DO UPDATE SET "
                "password = excluded.password, one_time = 1", (login, hashed))
        return password

    # -- signing in ------------------------------------------------
    def sign_in(self, login: str, password: str, new: str | None):
        """-> `(session token, None)` or `(None, why)`, `why` one of
        `LOGIN_SET_PASSWORD`, `LOGIN_TOO_SHORT` and `LOGIN_WRONG`.

        A one-time password is accepted only together with the new password
        that replaces it; without one it is not used up.
        """
        with self._connect() as connection:
            row = connection.execute(
                "SELECT password, one_time FROM accounts WHERE login = ?",
                (login,)).fetchone()
        if row is None or not check_password(row[0], password):
            return None, LOGIN_WRONG
        stored, one_time = row
        replacement = None
        if one_time:
            if not new:
                return None, LOGIN_SET_PASSWORD
            if len(new) < MIN_PASSWORD_CHARS:
                return None, LOGIN_TOO_SHORT
            replacement = hash_password(new)
        token = new_token()
        try:
            with self._transaction() as connection:
                if replacement is not None:
                    # Guarded by the hash read above: a reset in between
                    # leaves this sign-in refused.
                    changed = connection.execute(
                        "UPDATE accounts SET password = ?, one_time = 0 "
                        "WHERE login = ? AND password = ?",
                        (replacement, login, stored)).rowcount
                    if not changed:
                        raise LookupError
                connection.execute(
                    "INSERT INTO sessions (hash, login) VALUES (?, ?)",
                    (_session_hash(token), login))
        except LookupError:
            return None, LOGIN_WRONG
        return token, None

    def sign_in_google(self, sub: str, email: str):
        """-> `(session token, None)` or `(None, why)`, `why` one of
        `GOOGLE_NO_ACCOUNT` and `GOOGLE_OTHER_ACCOUNT`.

        The account is the one bound to `sub`. Failing that, the one whose
        login is `email` (lower case, verified by Google) and which has no
        Google account yet: `sub` is bound to it. A login equal to `email` that
        is bound to another `sub` is refused: the person made a new Google
        account with the same address.

        An unused one-time password is spent by this: it lasts until the first
        sign-in, and this is one.
        """
        token = new_token()
        with self._transaction() as connection:
            row = connection.execute(
                "SELECT login FROM accounts WHERE google_sub = ?",
                (sub,)).fetchone()
            if row is None:
                row = connection.execute(
                    "SELECT login, google_sub FROM accounts WHERE login = ?",
                    (email,)).fetchone()
                if row is None:
                    return None, GOOGLE_NO_ACCOUNT
                if row[1] is not None:
                    return None, GOOGLE_OTHER_ACCOUNT
                connection.execute(
                    "UPDATE accounts SET google_sub = ? WHERE login = ?",
                    (sub, row[0]))
            login = row[0]
            connection.execute(
                "UPDATE accounts SET password = NULL, one_time = 0 "
                "WHERE login = ? AND one_time = 1", (login,))
            connection.execute(
                "INSERT INTO sessions (hash, login) VALUES (?, ?)",
                (_session_hash(token), login))
        return token, None

    def has_password(self, login: str) -> bool:
        with self._connect() as connection:
            row = connection.execute(
                "SELECT password FROM accounts WHERE login = ?",
                (login,)).fetchone()
        return row is not None and row[0] is not None

    def change_password(self, login: str, current: str | None, new: str,
                        keep_session: str | None):
        """Set `new`, dropping every session but `keep_session`'s.

        -> None, or `LOGIN_WRONG` when the account has a password and
        `current` is not it, or `LOGIN_TOO_SHORT`.
        """
        with self._connect() as connection:
            row = connection.execute(
                "SELECT password FROM accounts WHERE login = ?",
                (login,)).fetchone()
        if row is None:
            return LOGIN_WRONG
        if row[0] is not None and not (
                isinstance(current, str) and check_password(row[0], current)):
            return LOGIN_WRONG
        if len(new) < MIN_PASSWORD_CHARS:
            return LOGIN_TOO_SHORT
        replacement = hash_password(new)
        with self._transaction() as connection:
            connection.execute(
                "UPDATE accounts SET password = ?, one_time = 0 "
                "WHERE login = ?", (replacement, login))
            connection.execute(
                "DELETE FROM sessions WHERE login = ? AND hash IS NOT ?",
                (login, keep_session))
        return None

    def reset_password(self, login: str) -> str | None:
        """A new one-time password for `login`, every session of it dropped,
        its token kept. None when there is no such account."""
        password = new_one_time_password()
        hashed = hash_password(password)
        with self._transaction() as connection:
            changed = connection.execute(
                "UPDATE accounts SET password = ?, one_time = 1 "
                "WHERE login = ?", (hashed, login)).rowcount
            if not changed:
                return None
            connection.execute("DELETE FROM sessions WHERE login = ?",
                               (login,))
        return password

    # -- the personal token ----------------------------------------
    def token_of(self, login: str) -> str | None:
        with self._connect() as connection:
            row = connection.execute(
                "SELECT token FROM accounts WHERE login = ?",
                (login,)).fetchone()
        return row[0] if row is not None else None

    def issue_token(self, login: str) -> str:
        """A new personal token in place of the old one."""
        token = new_token()
        with self._transaction() as connection:
            connection.execute("UPDATE accounts SET token = ? WHERE login = ?",
                               (token, login))
        return token

    # -- the list, and removing ------------------------------------
    def listing(self) -> list[dict]:
        with self._connect() as connection:
            accounts = connection.execute(
                "SELECT login, one_time, token IS NOT NULL FROM accounts "
                "ORDER BY login").fetchall()
            roles = connection.execute(
                "SELECT login, pid, role FROM members").fetchall()
        projects: dict[str, dict] = {}
        for login, pid, role in roles:
            projects.setdefault(login, {})[pid] = role
        return [{"login": login, "one_time": bool(one_time),
                 "has_token": bool(has_token),
                 "projects": projects.get(login, {})}
                for login, one_time, has_token in accounts]

    def delete(self, login: str) -> bool:
        """Remove an account with its sessions and roles. False if absent."""
        with self._transaction() as connection:
            return connection.execute("DELETE FROM accounts WHERE login = ?",
                                      (login,)).rowcount > 0

    # -- roles on projects -----------------------------------------
    def role_of(self, login: str, pid: str) -> str | None:
        with self._connect() as connection:
            row = connection.execute(
                "SELECT role FROM members WHERE pid = ? AND login = ?",
                (pid, login)).fetchone()
        return row[0] if row is not None else None

    def roles_of(self, login: str) -> dict:
        """`{pid: role}` of every project `login` has a role on."""
        with self._connect() as connection:
            rows = connection.execute(
                "SELECT pid, role FROM members WHERE login = ?",
                (login,)).fetchall()
        return dict(rows)

    def members(self, pid: str) -> list[dict]:
        with self._connect() as connection:
            rows = connection.execute(
                "SELECT login, role FROM members WHERE pid = ? "
                "ORDER BY login", (pid,)).fetchall()
        return [{"login": login, "role": role} for login, role in rows]

    def set_role(self, pid: str, login: str, role: str) -> bool:
        """Give or change a role. False when there is no such account."""
        try:
            with self._transaction() as connection:
                connection.execute(
                    "INSERT INTO members (pid, login, role) VALUES (?, ?, ?) "
                    "ON CONFLICT(pid, login) DO UPDATE SET role = "
                    "excluded.role", (pid, login, role))
        except sqlite3.IntegrityError:
            return False
        return True

    def remove_role(self, pid: str, login: str) -> None:
        with self._transaction() as connection:
            connection.execute(
                "DELETE FROM members WHERE pid = ? AND login = ?",
                (pid, login))

    def remove_project(self, pid: str) -> None:
        with self._transaction() as connection:
            connection.execute("DELETE FROM members WHERE pid = ?", (pid,))
            connection.execute("DELETE FROM guests WHERE pid = ?", (pid,))

    # -- guest view ------------------------------------------------
    def guest_view(self, pid: str) -> bool:
        """Is guest view on for `pid`?"""
        with self._connect() as connection:
            row = connection.execute(
                "SELECT 1 FROM guests WHERE pid = ?", (pid,)).fetchone()
        return row is not None

    def set_guest_view(self, pid: str, on: bool) -> None:
        with self._transaction() as connection:
            if on:
                connection.execute(
                    "INSERT OR IGNORE INTO guests (pid) VALUES (?)", (pid,))
            else:
                connection.execute("DELETE FROM guests WHERE pid = ?", (pid,))


def announce_one_time_password(login: str, password: str, stream) -> None:
    """The line that tells the operator how to come in the first time.

    Written to `stream` (stderr) directly, past the log level: with
    `LOG_LEVEL=ERROR` a logged line would never be seen, and there would be
    nothing to come in with. No address: the hub does not know its own.
    """
    print(f"one-time password for {login}: {password} — open "
          f"/#login={quote(login, safe='')}&otp={password} on this hub and "
          f"set your own", file=stream, flush=True)
