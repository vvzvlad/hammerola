"""Signing in with a Google account (SPEC 7.5): OpenID Connect, code flow.

Google is a second way into an account the admin already made, never a way to
get one. The hub sends the browser to Google, Google sends it back to
`/auth/google/callback` with a code, and the hub exchanges the code for an ID
token over its own HTTPS connection to Google's token endpoint.

The token's signature is not checked: OIDC Core 1.0 3.1.3.7 item 6 lets the TLS
validation of that direct connection stand in for it, and Google's guide says
the same of a token received there with the client secret. So no JWT library;
the claims are read and checked here (`check_id_token`).

The two endpoints are constants rather than a discovery document fetched at
each sign-in: one network failure fewer. A test points `TOKEN_ENDPOINT` at a
server of its own.

`state` and `nonce` travel in a cookie of the browser that started the sign-in,
not in a table of the hub: Google requires `state` to be checked against the
session of that very browser, a table shared by every browser would take a
`state` issued to another one, and a restart between the two steps would break
a sign-in that nothing is wrong with.

Nothing here logs a code, a token or the secret; a refusal of Google's is
reported by its status and its `error` field only.
"""

import base64
import hmac
import http.client
import json
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request

AUTHORIZATION_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token"
# Google issues its tokens under either spelling.
ISSUERS = ("https://accounts.google.com", "accounts.google.com")
SCOPE = "openid email"
TOKEN_TIMEOUT_SECONDS = 10

START_PATH = "/auth/google"
CALLBACK_PATH = "/auth/google/callback"

COOKIE_NAME = "hammerola_oidc"
COOKIE_MAX_AGE_SECONDS = 600

# The `#signin=` reasons the page knows (`ui/src/HammerolaEntry.jsx`).
EXPIRED = "expired"
CANCELLED = "cancelled"
UNREACHABLE = "google-unreachable"
GOOGLE_REFUSED = "google-refused"
REFUSED = "refused"
NO_ACCOUNT = "no-account"
OTHER_GOOGLE_ACCOUNT = "other-google-account"


class GoogleUnreachable(Exception):
    """The network failed, or Google answered 5xx; `detail` is safe to log."""

    def __init__(self, detail: str):
        super().__init__(detail)
        self.detail = detail


class GoogleRefused(Exception):
    """Google answered the token request with a 4xx; `status` and the `error`
    field of its answer, and nothing else of the body: it may hold a token."""

    def __init__(self, status: int, error: str):
        super().__init__(f"{status} {error}")
        self.status = status
        self.error = error


class IdTokenRefused(Exception):
    """The ID token failed a check; `check` names it."""

    def __init__(self, check: str):
        super().__init__(check)
        self.check = check


def new_state_and_nonce() -> tuple[str, str]:
    return secrets.token_urlsafe(32), secrets.token_urlsafe(32)


def authorization_url(client_id: str, redirect_uri: str, state: str,
                      nonce: str) -> str:
    query = urllib.parse.urlencode({
        "client_id": client_id, "response_type": "code", "scope": SCOPE,
        "redirect_uri": redirect_uri, "state": state, "nonce": nonce})
    return f"{AUTHORIZATION_ENDPOINT}?{query}"


def set_cookie(state: str, nonce: str) -> str:
    """The `Set-Cookie` value that holds a sign-in's `state` and `nonce`
    (neither contains a `.`)."""
    return (f"{COOKIE_NAME}={state}.{nonce}; HttpOnly; Secure; SameSite=Lax; "
            f"Path={START_PATH}; Max-Age={COOKIE_MAX_AGE_SECONDS}")


def clear_cookie() -> str:
    return (f"{COOKIE_NAME}=; HttpOnly; Secure; SameSite=Lax; "
            f"Path={START_PATH}; Max-Age=0")


def cookie_pair(header: str) -> tuple[str, str] | None:
    """`(state, nonce)` of the sign-in cookie in a `Cookie` header, or None.

    Parsed by hand like `render.cookie_theme`, not with `http.cookies`:
    SimpleCookie drops the rest of the header when it meets a pair it cannot
    parse, and another cookie on this host could take ours with it.
    """
    for part in (header or "").split(";"):
        name, _, value = part.partition("=")
        if name.strip() == COOKIE_NAME:
            state, dot, nonce = value.strip().partition(".")
            return (state, nonce) if dot and state and nonce else None
    return None


def same_value(expected: str, presented: str) -> bool:
    """Whether a `state` or a `nonce` is the one this sign-in issued."""
    return hmac.compare_digest(expected.encode("utf-8"),
                               presented.encode("utf-8"))


def exchange_code(code: str, client_id: str, client_secret: str,
                  redirect_uri: str) -> str:
    """The `id_token` Google gives for `code`.

    Raises `GoogleUnreachable` for a network failure or a 5xx, and
    `GoogleRefused` for a 4xx (`invalid_client`, `invalid_grant`).
    """
    request = urllib.request.Request(
        TOKEN_ENDPOINT, method="POST",
        data=urllib.parse.urlencode({
            "code": code, "client_id": client_id,
            "client_secret": client_secret, "redirect_uri": redirect_uri,
            "grant_type": "authorization_code"}).encode("ascii"))
    try:
        with urllib.request.urlopen(request,
                                    timeout=TOKEN_TIMEOUT_SECONDS) as response:
            body = response.read()
    except urllib.error.HTTPError as error:
        try:
            field = _error_field(error.read())
        except (OSError, http.client.HTTPException):
            field = "unknown"
        if error.code >= 500:
            raise GoogleUnreachable(f"status {error.code} {field}") from error
        raise GoogleRefused(error.code, field) from error
    except (OSError, http.client.HTTPException) as error:
        # URLError is an OSError; a reply cut off mid-body is an
        # HTTPException (IncompleteRead), which is not.
        raise GoogleUnreachable(
            str(getattr(error, "reason", None) or error)) from error
    try:
        id_token = json.loads(body)["id_token"]
    except (ValueError, KeyError, TypeError) as error:
        raise IdTokenRefused("id_token missing from the token response") \
            from error
    if not isinstance(id_token, str):
        raise IdTokenRefused("id_token missing from the token response")
    return id_token


def _error_field(body: bytes) -> str:
    """The `error` field of a refusal's JSON body, `unknown` when it has none."""
    try:
        error = json.loads(body).get("error")
    except (ValueError, AttributeError):
        return "unknown"
    return error if isinstance(error, str) and error else "unknown"


def check_id_token(id_token: str, client_id: str, nonce: str,
                   now: float | None = None) -> tuple[str, str]:
    """`(sub, email)` of an ID token that passed every check, else
    `IdTokenRefused`. The email is lower-cased.

    The signature is not one of the checks (see the module's docstring).
    """
    now = time.time() if now is None else now
    try:
        payload = id_token.split(".")[1]
        claims = json.loads(base64.urlsafe_b64decode(
            payload + "=" * (-len(payload) % 4)))
    except (IndexError, ValueError):
        raise IdTokenRefused("malformed") from None
    if not isinstance(claims, dict):
        raise IdTokenRefused("malformed")
    if claims.get("iss") not in ISSUERS:
        raise IdTokenRefused("iss")
    if claims.get("aud") != client_id:
        raise IdTokenRefused("aud")
    exp = claims.get("exp")
    if isinstance(exp, bool) or not isinstance(exp, (int, float)) \
            or exp <= now:
        raise IdTokenRefused("exp")
    claimed = claims.get("nonce")
    if not isinstance(claimed, str) or not same_value(nonce, claimed):
        raise IdTokenRefused("nonce")
    # Google writes the boolean, and its examples show the string.
    if claims.get("email_verified") not in (True, "true"):
        raise IdTokenRefused("email_verified")
    sub, email = claims.get("sub"), claims.get("email")
    if not (isinstance(sub, str) and sub and isinstance(email, str) and email):
        raise IdTokenRefused("sub and email")
    return sub, email.lower()
