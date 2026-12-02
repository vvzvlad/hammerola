"""The account store (`src/accounts.py`): what a sign-in, a password and a role do
to the one sqlite file. The HTTP side is test_access.py's."""

import sqlite3

import pytest

from src import accounts
from src.accounts import (LOGIN_SET_PASSWORD, LOGIN_TOO_SHORT, LOGIN_WRONG,
                          AccountsUnreadable, AccountStore, LoginTaken,
                          check_password, hash_password, hub_secret,
                          normalize_login)


@pytest.fixture(autouse=True)
def cheap_hashes(monkeypatch):
    """The real count is 0.4 s a hash; a stored hash carries its own count."""
    monkeypatch.setattr(accounts, "PASSWORD_ITERATIONS", 1)


@pytest.fixture
def store(tmp_path):
    return AccountStore(tmp_path / "accounts.db")


@pytest.mark.parametrize("raw, login", [
    ("Alice", "alice"), ("a.b_c-d+e@Example.COM", "a.b_c-d+e@example.com"),
    ("o'brien@example.com", "o'brien@example.com"), ("0", "0"),
    ("a" * 128, "a" * 128)])
def test_a_login_is_lower_cased_and_in_the_alphabet(raw, login):
    assert normalize_login(raw) == login


@pytest.mark.parametrize("raw", ["", "..", ".a", "-a", "a b", "a/b", "a" * 129,
                                 "ä", None, 5])
def test_anything_else_is_no_login(raw):
    assert normalize_login(raw) is None


def test_a_hash_carries_its_own_count_so_it_outlives_a_change_of_the_constant(
        monkeypatch):
    stored = hash_password("correct horse")
    scheme, count, _salt, _digest = stored.split("$")
    assert (scheme, count) == ("pbkdf2_sha256", "1")
    monkeypatch.setattr(accounts, "PASSWORD_ITERATIONS", 600_000)
    assert check_password(stored, "correct horse")
    assert not check_password(stored, "correct horsf")
    assert not check_password(None, "x") and not check_password("junk", "x")


def test_a_one_time_password_is_taken_only_with_a_new_one(store):
    once = store.create_with_one_time_password("alice")
    assert store.sign_in("alice", once, None) == (None, LOGIN_SET_PASSWORD)
    assert store.sign_in("alice", once, "short") == (None, LOGIN_TOO_SHORT)
    # Neither used it up.
    session, why = store.sign_in("alice", once, "eight-chars")
    assert why is None and session
    assert store.sign_in("alice", once, "another-one") == (None, LOGIN_WRONG)
    assert store.sign_in("alice", "eight-chars", None)[1] is None


def test_an_unknown_login_and_a_wrong_password_look_alike(store):
    store.create("alice", hash_password("right-password"))
    assert (store.sign_in("alice", "wrong", None)
            == store.sign_in("nobody", "wrong", None) == (None, LOGIN_WRONG))


def test_a_login_is_unique(store):
    store.create("alice")
    with pytest.raises(LoginTaken):
        store.create("alice")


def test_the_admin_gets_a_fresh_one_time_password_until_they_set_their_own(store):
    first = store.ensure_admin("owner", google=False)
    second = store.ensure_admin("owner", google=False)
    assert first and second and first != second
    assert store.sign_in("owner", first, "eight-chars")[1] == LOGIN_WRONG
    assert store.sign_in("owner", second, "eight-chars")[1] is None
    assert store.ensure_admin("owner", google=False) is None


def test_a_session_and_a_token_are_told_apart_and_a_session_is_stored_hashed(
        store, tmp_path):
    store.create("alice", hash_password("right-password"))
    session, _ = store.sign_in("alice", "right-password", None)
    token = store.issue_token("alice")
    assert store.identify(token) == ("alice", None)
    login, digest = store.identify(session)
    assert login == "alice" and digest and digest != session
    assert store.login_of_token(session) is None
    assert store.identify("nothing") == (None, None)
    raw = sqlite3.connect(tmp_path / "accounts.db").execute(
        "SELECT hash FROM sessions").fetchall()
    assert raw == [(digest,)]


def test_a_new_token_replaces_the_old_and_is_the_one_shown(store):
    store.create("alice")
    assert store.token_of("alice") is None
    old = store.issue_token("alice")
    new = store.issue_token("alice")
    assert store.token_of("alice") == new != old
    assert store.identify(old) == (None, None)


def test_changing_a_password_ends_the_other_sessions_and_keeps_this_one(store):
    store.create("alice", hash_password("right-password"))
    mine, _ = store.sign_in("alice", "right-password", None)
    other, _ = store.sign_in("alice", "right-password", None)
    _, keep = store.identify(mine)
    assert store.change_password("alice", "wrong", "eight-chars", keep) \
        == LOGIN_WRONG
    assert store.change_password("alice", "right-password", "short", keep) \
        == LOGIN_TOO_SHORT
    assert store.change_password("alice", "right-password", "eight-chars",
                                 keep) is None
    assert store.identify(mine)[0] == "alice"
    assert store.identify(other) == (None, None)
    assert store.sign_in("alice", "eight-chars", None)[1] is None


def test_a_reset_ends_every_session_and_keeps_the_token(store):
    store.create("alice", hash_password("right-password"))
    session, _ = store.sign_in("alice", "right-password", None)
    token = store.issue_token("alice")
    once = store.reset_password("alice")
    assert store.identify(session) == (None, None)
    assert store.identify(token)[0] == "alice"
    assert store.sign_in("alice", "right-password", None)[1] == LOGIN_WRONG
    assert store.sign_in("alice", once, None)[1] == LOGIN_SET_PASSWORD
    assert store.reset_password("nobody") is None


def test_removing_an_account_takes_its_sessions_and_roles(store):
    store.create("alice", hash_password("right-password"))
    session, _ = store.sign_in("alice", "right-password", None)
    assert store.set_role("p1", "alice", "write")
    assert store.delete("alice") and not store.delete("alice")
    assert store.identify(session) == (None, None)
    assert store.members("p1") == []


def test_a_role_goes_to_an_account_that_exists_and_is_changed_in_place(store):
    assert not store.set_role("p1", "ghost", "read")
    store.create("alice")
    store.set_role("p1", "alice", "read")
    store.set_role("p1", "alice", "write")
    assert store.members("p1") == [{"login": "alice", "role": "write"}]
    assert store.roles_of("alice") == {"p1": "write"}
    store.remove_project("p1")
    assert store.role_of("alice", "p1") is None


def test_the_listing_says_who_has_what(store):
    store.create("alice", hash_password("right-password"))
    store.create_with_one_time_password("bob")
    store.issue_token("alice")
    store.set_role("p1", "alice", "read")
    assert store.listing() == [
        {"login": "alice", "one_time": False, "has_token": True,
         "projects": {"p1": "read"}},
        {"login": "bob", "one_time": True, "has_token": False, "projects": {}}]


@pytest.mark.parametrize("damage", ["truncated", "foreign"])
def test_a_file_that_cannot_be_read_stops_the_start(tmp_path, damage):
    path = tmp_path / "accounts.db"
    filled = AccountStore(path)
    for number in range(300):
        filled.create(f"user{number}", hash_password("right-password"))
    data = path.read_bytes()
    if damage == "truncated":
        path.write_bytes(data[:len(data) // 2 + 17])
    else:
        path.write_bytes(b"this is not a database at all" * 200)
    with pytest.raises(AccountsUnreadable, match="accounts.db is unreadable"):
        AccountStore(path)


def test_the_secret_of_the_files_is_made_once_and_then_only_read(tmp_path):
    first = hub_secret(tmp_path)
    assert len(first) == 64 and hub_secret(tmp_path) == first
    (tmp_path / "hub-secret").unlink()
    assert hub_secret(tmp_path) != first
