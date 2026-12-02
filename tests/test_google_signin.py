"""Signing in with Google (SPEC 7.5; `src/googleauth.py`, `src/app.py`).

Google's token endpoint is a server of this file's own, which the module's
`TOKEN_ENDPOINT` is pointed at; the browser's part is played by hand: the
cookie the start sets is sent back to the callback.
"""

import base64
import json
import sqlite3
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, urlsplit

import pytest
from harness import start_hub, stop_hub
from loguru import logger
from pydantic import ValidationError

from src import accounts, googleauth
from src.accounts import AccountStore
from src.config_errors import load_settings_or_exit
from src.settings import Settings

CLIENT_ID = "client-id.apps.googleusercontent.com"
CLIENT_SECRET = "GOCSPX-the-client-secret"
SUB = "1234567890"
HEADER = "X-Hammerola-Token"


@pytest.fixture(autouse=True)
def cheap_hashes(monkeypatch):
    monkeypatch.setattr(accounts, "PASSWORD_ITERATIONS", 1)


class FakeGoogle:
    """The token endpoint: answers what `reply` set, and keeps what it was
    asked."""

    def __init__(self):
        self.status, self.body = 200, b"{}"
        # Bytes the answer declares and never sends: a reply cut off mid-body.
        self.missing = 0
        self.requests = []
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                length = int(self.headers["Content-Length"])
                fake.requests.append(
                    {k: v[0] for k, v in parse_qs(
                        self.rfile.read(length).decode()).items()})
                self.send_response(fake.status)
                self.send_header("Content-Length",
                                 str(len(fake.body) + fake.missing))
                self.end_headers()
                self.wfile.write(fake.body)

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}/token"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def reply(self, status, body):
        self.status = status
        self.body = json.dumps(body).encode()

    def reply_token(self, nonce, /, **claims):
        document = {"iss": "https://accounts.google.com", "aud": CLIENT_ID,
                    "exp": time.time() + 3600, "nonce": nonce, "sub": SUB,
                    "email": "alice@gmail.com", "email_verified": True}
        document.update(claims)
        payload = base64.urlsafe_b64encode(
            json.dumps(document).encode()).decode().rstrip("=")
        self.reply(200, {"id_token": f"e30.{payload}.signature"})


@pytest.fixture
def google(monkeypatch):
    fake = FakeGoogle()
    monkeypatch.setattr(googleauth, "TOKEN_ENDPOINT", fake.url)
    yield fake
    fake.server.shutdown()
    fake.server.server_close()


@pytest.fixture
def hub(hub_factory, google):
    return hub_factory(google_client_id=CLIENT_ID,
                       google_client_secret=CLIENT_SECRET)


def make_account(hub, login):
    """An account with an unused one-time password. -> that password."""
    return hub.server.accounts.create_with_one_time_password(login)


def google_sub_of(hub, login):
    connection = sqlite3.connect(str(hub.server.accounts.path))
    try:
        return connection.execute(
            "SELECT google_sub FROM accounts WHERE login = ?",
            (login,)).fetchone()[0]
    finally:
        connection.close()


def begin(hub):
    """The start of a sign-in. -> `(state, nonce, reply)`."""
    reply = hub.get("/auth/google")
    cookie = reply.headers["set-cookie"].split(";")[0]
    state, nonce = cookie.split("=", 1)[1].split(".")
    return state, nonce, reply


def callback(hub, state, cookie_state=None, nonce=None, **query):
    """Google's return to the hub, from the browser that began. -> a reply."""
    query = {"code": "the-code", "state": state, **query}
    headers = {}
    if nonce is not None:
        headers["Cookie"] = f"{googleauth.COOKIE_NAME}={cookie_state or state}.{nonce}"
    path = "/auth/google/callback?" + "&".join(
        f"{k}={quote(v, safe='')}" for k, v in query.items() if v is not None)
    return hub.get(path, headers=headers)


def sign_in(hub, google, **claims):
    """A whole sign-in that Google answers with `claims`. -> the callback's
    reply."""
    state, nonce, _ = begin(hub)
    google.reply_token(nonce, **claims)
    return callback(hub, state, nonce=nonce)


def where(reply):
    assert reply.status_code == 302
    return reply.headers["location"]


# -- the start ----------------------------------------------------------------
def test_without_google_the_routes_are_not_there_and_the_manifest_says_so(
        hub_factory):
    plain = hub_factory()
    assert plain.get("/auth/google").status_code == 404
    assert plain.get("/auth/google/callback?code=c&state=s").status_code == 404
    assert plain.get("/start").json()["google"] is False


def test_the_start_sends_the_browser_to_google_with_state_and_nonce_in_a_cookie(
        hub):
    assert hub.get("/start").json()["google"] is True
    state, nonce, reply = begin(hub)
    sent = urlsplit(where(reply))
    assert f"{sent.scheme}://{sent.netloc}{sent.path}" == (
        googleauth.AUTHORIZATION_ENDPOINT)
    asked = {k: v[0] for k, v in parse_qs(sent.query).items()}
    assert asked == {
        "client_id": CLIENT_ID, "response_type": "code",
        "scope": "openid email", "state": state, "nonce": nonce,
        "redirect_uri": f"https://{hub.url.removeprefix('http://')}"
                        "/auth/google/callback"}
    assert state != nonce and len(state) >= 43
    assert reply.headers["set-cookie"] == (
        f"hammerola_oidc={state}.{nonce}; HttpOnly; Secure; SameSite=Lax; "
        "Path=/auth/google; Max-Age=600")


# -- the way in ---------------------------------------------------------------
def test_a_verified_address_that_is_a_login_signs_in_and_binds_the_google_account(
        hub, google):
    once = make_account(hub, "alice@gmail.com")
    reply = sign_in(hub, google)
    session = where(reply).removeprefix("/#session=")
    assert hub.get("/index.json", headers={HEADER: session}).status_code == 200
    assert hub.get("/api/v1/me", headers={HEADER: session}).json()["login"] \
        == "alice@gmail.com"
    assert google_sub_of(hub, "alice@gmail.com") == SUB
    # The browser drops a cookie only when the name and the Path match.
    assert reply.headers["set-cookie"] == (
        "hammerola_oidc=; HttpOnly; Secure; SameSite=Lax; Path=/auth/google; "
        "Max-Age=0")
    # Google takes the code only with the very redirect_uri the start sent.
    assert google.requests[0] == {
        "code": "the-code", "client_id": CLIENT_ID,
        "client_secret": CLIENT_SECRET, "grant_type": "authorization_code",
        "redirect_uri": f"https://{hub.url.removeprefix('http://')}"
                        "/auth/google/callback"}
    # The one-time password was a first sign-in's, and this was one.
    login = hub.request("POST", "/api/v1/login", json={
        "login": "alice@gmail.com", "password": once, "new": "eight-chars"})
    assert login.status_code == 403
    assert login.json() == {"error": "wrong login or password"}


def test_the_bound_account_is_found_by_sub_when_the_address_has_changed(
        hub, google):
    make_account(hub, "alice@gmail.com")
    sign_in(hub, google)
    again = sign_in(hub, google, email="alice@example.org")
    assert where(again).startswith("/#session=")


def test_the_address_is_lower_cased_before_it_is_looked_for(hub, google):
    make_account(hub, "alice@gmail.com")
    reply = sign_in(hub, google, email="Alice@GMail.com")
    assert where(reply).startswith("/#session=")


def test_the_issuer_without_its_scheme_is_accepted(hub, google):
    make_account(hub, "alice@gmail.com")
    reply = sign_in(hub, google, iss="accounts.google.com")
    assert where(reply).startswith("/#session=")


def test_a_verified_flag_written_as_a_string_is_accepted(hub, google):
    make_account(hub, "alice@gmail.com")
    reply = sign_in(hub, google, email_verified="true")
    assert where(reply).startswith("/#session=")


def test_an_account_without_a_password_sets_one_without_the_current(hub, google):
    make_account(hub, "alice@gmail.com")
    session = where(sign_in(hub, google)).removeprefix("/#session=")
    as_alice = {HEADER: session}
    assert hub.get("/api/v1/me", headers=as_alice).json()["has_password"] \
        is False
    changed = hub.request("POST", "/api/v1/me/password", headers=as_alice,
                          json={"new": "eight-chars"})
    assert changed.status_code == 200
    assert hub.get("/api/v1/me", headers=as_alice).json()["has_password"] is True
    login = hub.request("POST", "/api/v1/login", json={
        "login": "alice@gmail.com", "password": "eight-chars"})
    assert login.status_code == 200
    # Now it has one, and the change asks for it.
    again = hub.request("POST", "/api/v1/me/password", headers=as_alice,
                        json={"new": "another-one"})
    assert again.status_code == 403


def test_a_cookie_among_other_cookies_is_still_read(hub, google):
    make_account(hub, "alice@gmail.com")
    state, nonce, _ = begin(hub)
    google.reply_token(nonce)
    reply = hub.get(f"/auth/google/callback?code=c&state={state}", headers={
        "Cookie": f"a=b; =junk; \x01garbage; hammerola_oidc={state}.{nonce}; z"})
    assert where(reply).startswith("/#session=")


# -- refusals -----------------------------------------------------------------
def refusal(hub, google, **claims):
    """A sign-in refused: -> `(where it went, what the log said)`."""
    said = []
    sink = logger.add(said.append, level="WARNING")
    try:
        reply = sign_in(hub, google, **claims)
    finally:
        logger.remove(sink)
    assert "Max-Age=0" in reply.headers["set-cookie"]
    return where(reply), "\n".join(map(str, said))


def test_a_google_account_with_no_account_here_is_told_so(hub, google):
    make_account(hub, "someone-else")
    sent, said = refusal(hub, google, email="Bob+x@gmail.com")
    assert sent == "/#signin=no-account&email=bob%2Bx%40gmail.com"
    assert "no account for bob+x@gmail.com" in said


def test_an_account_bound_to_another_google_account_is_not_taken_over(
        hub, google):
    make_account(hub, "alice@gmail.com")
    sign_in(hub, google)
    sent, said = refusal(hub, google, sub="9999")
    assert sent == "/#signin=other-google-account"
    assert "alice@gmail.com" in said
    assert google_sub_of(hub, "alice@gmail.com") == SUB


@pytest.mark.parametrize("claims, check", [
    ({"iss": "https://evil.example"}, "iss"),
    ({"aud": "another-client"}, "aud"),
    ({"exp": time.time() - 1}, "exp"),
    ({"nonce": "somebody-elses"}, "nonce"),
    ({"email_verified": False}, "email_verified"),
    ({"email_verified": "yes"}, "email_verified"),
])
def test_an_id_token_that_fails_a_check_is_refused_by_name(
        hub, google, claims, check):
    make_account(hub, "alice@gmail.com")
    sent, said = refusal(hub, google, **claims)
    assert sent == "/#signin=refused"
    assert f"failed {check}" in said
    assert google_sub_of(hub, "alice@gmail.com") is None


@pytest.mark.parametrize("body", [{}, {"id_token": "no-dots"},
                                  {"id_token": "a.!!!.c"}, {"id_token": 5}])
def test_a_token_response_without_a_readable_id_token_is_refused(
        hub, google, body):
    state, nonce, _ = begin(hub)
    google.reply(200, body)
    assert where(callback(hub, state, nonce=nonce)) == "/#signin=refused"


def test_a_return_without_the_cookie_or_with_another_state_has_expired(
        hub, google):
    state, nonce, _ = begin(hub)
    google.reply_token(nonce)
    make_account(hub, "alice@gmail.com")
    # Another browser, or a second opening of the same address.
    assert where(callback(hub, state)) == "/#signin=expired"
    assert where(callback(hub, "another-state", cookie_state=state,
                          nonce=nonce)) == "/#signin=expired"
    assert where(callback(hub, "", cookie_state=state, nonce=nonce)) \
        == "/#signin=expired"
    assert google.requests == []
    assert google_sub_of(hub, "alice@gmail.com") is None


def test_a_sign_in_cancelled_at_google_says_so(hub, google):
    state, nonce, _ = begin(hub)
    reply = callback(hub, state, nonce=nonce, code=None, error="access_denied")
    assert where(reply) == "/#signin=cancelled"
    assert "Max-Age=0" in reply.headers["set-cookie"]


def test_google_that_cannot_be_reached_or_fails_is_unreachable(
        hub, google, monkeypatch):
    state, nonce, _ = begin(hub)
    said = []
    sink = logger.add(said.append, level="ERROR")
    try:
        google.reply(503, {"error": "backend_error"})
        assert where(callback(hub, state, nonce=nonce)) == (
            "/#signin=google-unreachable")
        monkeypatch.setattr(googleauth, "TOKEN_ENDPOINT",
                            "http://127.0.0.1:1/token")
        assert where(callback(hub, state, nonce=nonce)) == (
            "/#signin=google-unreachable")
    finally:
        logger.remove(sink)
    # The log names the cause, not just that there was one.
    line = "\n".join(map(str, said))
    assert "status 503 backend_error" in line
    assert "Connection refused" in line


def test_an_answer_cut_off_mid_body_is_unreachable(hub, google):
    state, nonce, _ = begin(hub)
    google.reply_token(nonce)
    google.missing = 10
    reply = callback(hub, state, nonce=nonce)
    assert where(reply) == "/#signin=google-unreachable"
    assert "Max-Age=0" in reply.headers["set-cookie"]


def test_a_request_google_refuses_gives_its_error_and_logs_nothing_else(
        hub, google):
    state, nonce, _ = begin(hub)
    google.reply(401, {"error": "invalid_client",
                       "error_description": "secret-detail", "id_token": "x"})
    said = []
    sink = logger.add(said.append, level="ERROR")
    try:
        reply = callback(hub, state, nonce=nonce)
    finally:
        logger.remove(sink)
    assert where(reply) == "/#signin=google-refused&error=invalid_client"
    line = "\n".join(map(str, said))
    assert "401 invalid_client" in line
    assert "secret-detail" not in line and "the-code" not in line
    assert CLIENT_SECRET not in line


def test_no_refusal_logs_the_code_the_secret_or_a_token(hub, google):
    make_account(hub, "alice@gmail.com")
    said = []
    sink = logger.add(said.append, level="DEBUG")
    try:
        sign_in(hub, google, email_verified=False)
        sign_in(hub, google, email="nobody@gmail.com")
        session = where(sign_in(hub, google)).removeprefix("/#session=")
    finally:
        logger.remove(sink)
    text = "\n".join(map(str, said))
    for secret in ("the-code", CLIENT_SECRET, session, "signature"):
        assert secret not in text


# -- the one-time password of the admin ---------------------------------------
def test_an_admin_bound_to_google_gets_no_one_time_password_where_google_is_set(
        tmp_path):
    store = AccountStore(tmp_path / "accounts.db")
    assert store.ensure_admin("root", google=True) is not None
    token, _ = store.sign_in_google(SUB, "root")
    assert token
    # Bound now, and its one-time password spent: no password at all.
    assert store.has_password("root") is False
    assert store.ensure_admin("root", google=True) is None
    # The variables were taken out of the stack: a password in the log again.
    assert store.ensure_admin("root", google=False) is not None


def test_the_start_line_is_not_printed_for_a_bound_admin(tmp_path, capsys,
                                                          google):
    data = tmp_path / "data"
    first = start_hub(data, hub_admin="root", google_client_id=CLIENT_ID,
                      google_client_secret=CLIENT_SECRET)
    try:
        assert "one-time password for root" in capsys.readouterr().err
        first.server.accounts.sign_in_google(SUB, "root")
    finally:
        stop_hub(first)
    second = start_hub(data, hub_admin="root", google_client_id=CLIENT_ID,
                       google_client_secret=CLIENT_SECRET)
    stop_hub(second)
    assert "one-time password" not in capsys.readouterr().err
    third = start_hub(data, hub_admin="root")
    stop_hub(third)
    assert "one-time password for root" in capsys.readouterr().err


# -- the settings -------------------------------------------------------------
def test_both_google_variables_or_neither(capsys):
    assert Settings(_env_file=None).google_enabled is False
    both = Settings(_env_file=None, google_client_id=CLIENT_ID,
                    google_client_secret=CLIENT_SECRET)
    assert both.google_enabled is True
    # A blank value is "not set", as in a stack that lists the name.
    assert Settings(_env_file=None, google_client_id="",
                    google_client_secret="").google_enabled is False
    for only in ({"google_client_id": CLIENT_ID},
                 {"google_client_secret": CLIENT_SECRET}):
        with pytest.raises(ValidationError):
            Settings(_env_file=None, **only)
        with pytest.raises(SystemExit):
            load_settings_or_exit(lambda: Settings(_env_file=None, **only))
        assert ("set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither"
                in capsys.readouterr().err)

