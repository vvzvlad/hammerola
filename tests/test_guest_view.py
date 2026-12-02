"""Guest view: who may look at a project without a role on it, and the cookie a
browser's sign-in rides in (SPEC 3, 5.4, 7.4; `src/app.py`).

Every test here takes `closed_hub`, a hub as it ships: guest view is off for
every project. The rest of the suite takes `hub`, where it is on for every pid.
"""

import re
import sqlite3
from types import SimpleNamespace

import pytest
from harness import TOKEN, good_build, start_hub, stop_hub
from loguru import logger

from src import accounts
from src.accounts import ACCOUNTS_FILE
from src.app import READ_ONLY_ERROR

HEADER = "X-Hammerola-Token"
AS_OWNER = {HEADER: TOKEN}
COOKIE = "hammerola_session"
CLEAR = f"{COOKIE}=; Max-Age=0; Path=/"
PRIVATE = "private, max-age=31536000, immutable"
PUBLIC = "public, max-age=31536000, immutable"

NOT_FOUND = {"error": "not found"}


@pytest.fixture(autouse=True)
def cheap_hashes(monkeypatch):
    monkeypatch.setattr(accounts, "PASSWORD_ITERATIONS", 1)


def call(hub, method, path, token=None, **kw):
    headers = {HEADER: token} if token else {}
    return hub.request(method, path, headers=headers, **kw)


def person(hub, login, roles=None):
    """An account the admin makes, signed in once: its session, and its
    personal token."""
    once = call(hub, "POST", "/api/v1/accounts", TOKEN,
                json={"login": login}).json()["password"]
    session = call(hub, "POST", "/api/v1/login", json={
        "login": login, "password": once, "new": f"password-of-{login}",
    }).json()["token"]
    token = call(hub, "POST", "/api/v1/me/token", session).json()["token"]
    for pid, role in (roles or {}).items():
        assert call(hub, "POST", f"/api/v1/projects/{pid}/members/{login}",
                    TOKEN, json={"role": role}).status_code == 200
    return SimpleNamespace(login=login, session=session, token=token)


def switch(hub, on, who=TOKEN, pid="proj1"):
    return call(hub, "POST", f"/api/v1/projects/{pid}/guest", who,
                json={"on": on})


@pytest.fixture
def world(closed_hub):
    """`proj1` with a revision and a closed file in it; `alice` reads it, `bob`
    writes it, `carol` has no role."""
    hub = closed_hub
    hub.publish("proj1", "abc123", good_build(
        extra_files={"scene.obj": b"o x\n"}))
    return SimpleNamespace(
        hub=hub, alice=person(hub, "alice", {"proj1": "read"}),
        bob=person(hub, "bob", {"proj1": "write"}), carol=person(hub, "carol"))


def addresses():
    """What a reader may meet under a project, as `(path, is a page)`."""
    return [("/project/proj1/", True), ("/project/proj1/abc123/", True),
            ("/project/proj1/latest/", True), ("/project/proj1/dev/", True),
            ("/project/proj1/abc123/index.html", True),
            ("/project/proj1/aaa111/compare/abc123/", True),
            ("/project/proj1/v/other/latest/", True),
            ("/project/proj1/variants.json", False),
            ("/project/proj1/abc123/meta.json", False),
            ("/project/proj1/latest/assembled.json", False),
            ("/project/proj1/abc123/scene.obj", False),
            ("/project/proj1/abc123/scene.obj?files=" + "0" * 32, False)]


# -- off: a project nobody may look at is one that is not there ---------------

def test_without_guest_view_every_address_is_not_found(world):
    hub = world.hub
    front = hub.get("/").content
    for who in (None, world.carol.token, world.carol.session):
        headers = {HEADER: who} if who else {}
        for path, page in addresses():
            reply = hub.get(path, headers=headers)
            assert reply.status_code == 404, (who, path)
            if page:
                # The front page, whose bundle shows the sign-in form.
                assert reply.content == front, (who, path)
                assert reply.headers["Content-Type"].startswith("text/html")
            else:
                assert reply.json() == NOT_FOUND, (who, path)


def test_a_project_that_is_not_there_answers_as_a_closed_one(world):
    hub = world.hub
    absent = hub.get("/project/nothere/latest/")
    closed = hub.get("/project/proj1/latest/")
    assert (absent.status_code, absent.content) == (404, closed.content)
    assert hub.get("/project/nothere/variants.json").json() == NOT_FOUND


def test_head_answers_the_same_without_a_body(world):
    reply = world.hub.request("HEAD", "/project/proj1/latest/")
    assert reply.status_code == 404 and reply.content == b""


def test_a_role_opens_everything_with_guest_view_off(world):
    hub = world.hub
    for who in (world.alice.token, world.bob.session, TOKEN):
        for path in ("/project/proj1/", "/project/proj1/abc123/",
                     "/project/proj1/variants.json",
                     "/project/proj1/abc123/meta.json",
                     "/project/proj1/abc123/scene.obj"):
            assert hub.get(path, headers={HEADER: who}).status_code in (
                200, 302), (who, path)


def test_the_refusal_is_a_warning_with_the_path_and_the_login(world):
    seen = []
    sink = logger.add(lambda message: seen.append(str(message)), level="WARNING")
    try:
        world.hub.get("/project/proj1/latest/meta.json?x=1",
                      headers={HEADER: world.carol.token})
        world.hub.get("/project/proj1/latest/meta.json")
    finally:
        logger.remove(sink)
    lines = [line for line in seen if "no access to proj1" in line]
    assert len(lines) == 2
    refused = [line.split("refused:", 1)[1] for line in lines]
    assert " by carol " in refused[0]
    assert "/project/proj1/latest/meta.json" in refused[0]
    assert "?x=1" not in refused[0]
    assert " by " not in refused[1]


# -- on ----------------------------------------------------------------------

def test_with_guest_view_on_a_guest_sees_what_it_always_saw(world):
    hub = world.hub
    assert switch(hub, True).status_code == 200
    for path in ("/project/proj1/", "/project/proj1/abc123/",
                 "/project/proj1/latest/", "/project/proj1/variants.json",
                 "/project/proj1/abc123/meta.json",
                 "/project/proj1/latest/assembled.json"):
        assert hub.get(path).status_code in (200, 302), path
    # Not the list of revisions, and not a closed file.
    assert hub.get("/project/proj1/builds.json").status_code == 403
    assert hub.get("/project/proj1/abc123/scene.obj").status_code == 403
    # Carol has no role, and sees it as a guest does.
    assert hub.get("/project/proj1/abc123/meta.json",
                   headers={HEADER: world.carol.token}).status_code == 200
    assert switch(hub, False).status_code == 200
    assert hub.get("/project/proj1/abc123/meta.json").status_code == 404


def test_a_year_is_public_with_guest_view_on_and_private_off(world):
    hub = world.hub
    path = "/project/proj1/abc123/meta.json"
    assert hub.get(path, headers=AS_OWNER).headers["Cache-Control"] == PRIVATE
    assert hub.get("/project/proj1/abc123/scene.obj", headers=AS_OWNER
                   ).headers["Cache-Control"] == PRIVATE
    switch(hub, True)
    assert hub.get(path).headers["Cache-Control"] == PUBLIC


# -- a key opens a closed file with guest view off ---------------------------

def test_a_key_opens_a_closed_file_and_a_wrong_one_is_not_found(world):
    hub = world.hub
    key = hub.files_key("proj1", "abc123")
    path = "/project/proj1/abc123/scene.obj"
    opened = hub.get(f"{path}?files={key}")
    assert (opened.status_code, opened.content) == (200, b"o x\n")
    assert opened.headers["Cache-Control"] == PRIVATE
    for wrong in ("0" * 32, hub.files_key("proj1", "latest")):
        assert hub.get(f"{path}?files={wrong}").status_code == 404
    assert hub.get(path).status_code == 404
    # The key is for the file, not the page.
    assert hub.get(f"/project/proj1/abc123/?files={key}").status_code == 404
    # With guest view on a wrong key is the 403 it was.
    switch(hub, True)
    assert hub.get(f"{path}?files={'0' * 32}").status_code == 403


# -- the switch --------------------------------------------------------------

def test_write_and_the_admin_switch_it_and_a_reader_may_not(world):
    hub = world.hub
    refused = switch(hub, True, world.alice.token)
    assert (refused.status_code, refused.json()) == (
        403, {"error": READ_ONLY_ERROR})
    assert switch(hub, True, world.carol.token).status_code == 404
    assert call(hub, "POST", "/api/v1/projects/proj1/guest", None,
                json={"on": True}).status_code == 403
    assert hub.get("/project/proj1/latest/meta.json").status_code == 404
    assert switch(hub, True, world.bob.token).json() == {"guest": True}
    assert hub.get("/project/proj1/latest/meta.json").status_code == 200
    assert switch(hub, False).json() == {"guest": False}
    assert hub.get("/project/proj1/latest/meta.json").status_code == 404


def test_the_switch_takes_a_boolean_and_a_project_that_is_there(world):
    hub = world.hub
    for body in ({}, {"on": "yes"}, {"on": 1}, {"on": None}):
        assert call(hub, "POST", "/api/v1/projects/proj1/guest", TOKEN,
                    json=body).status_code == 422, body
    assert switch(hub, True, pid="nothere").status_code == 404


def test_the_state_is_in_members_and_builds_json(world):
    hub = world.hub
    members = "/api/v1/projects/proj1/members"
    assert call(hub, "GET", members, TOKEN).json()["guest"] is False
    assert hub.builds("proj1").json()["guest"] is False
    switch(hub, True)
    assert call(hub, "GET", members, TOKEN).json()["guest"] is True
    assert hub.builds("proj1").json()["guest"] is True
    assert hub.builds("proj1", world.alice.token).json()["guest"] is True


def test_the_row_goes_with_the_project_and_nothing_starts_on(world):
    hub = world.hub
    switch(hub, True)
    assert hub.server.accounts.guest_view("proj1")
    assert not hub.server.accounts.guest_view("proj2")
    assert call(hub, "DELETE", "/api/v1/projects/proj1", TOKEN
                ).status_code == 200
    assert not hub.server.accounts.guest_view("proj1")
    rows = sqlite3.connect(str(hub.data / ACCOUNTS_FILE)).execute(
        "SELECT pid FROM guests").fetchall()
    assert rows == []


def test_the_switch_survives_a_restart(world):
    hub = world.hub
    switch(hub, True)
    data = hub.data
    stop_hub(hub)
    again = start_hub(data)
    try:
        assert again.get("/project/proj1/latest/meta.json").status_code == 200
    finally:
        stop_hub(again)


# -- the cookie --------------------------------------------------------------

def test_a_session_in_the_header_is_answered_with_the_cookie(world):
    hub = world.hub
    session = world.alice.session
    expected = (f"{COOKIE}={session}; Secure; SameSite=Lax; Path=/; "
                f"Max-Age={400 * 24 * 60 * 60}")
    assert expected.endswith("Max-Age=34560000")
    # On every answer to it, a refusal and a file among them.
    for path in ("/api/v1/me", "/index.json", "/project/proj1/latest/",
                 "/project/proj1/abc123/meta.json", "/api/v1/jobs/nothing"):
        reply = hub.get(path, headers={HEADER: session})
        assert reply.headers.get("set-cookie") == expected, path
    assert call(hub, "POST", "/api/v1/me/token", session
                ).headers["set-cookie"] == expected


def test_no_cookie_for_a_personal_token_or_no_account(world):
    hub = world.hub
    for headers in ({HEADER: world.alice.token}, AS_OWNER, {},
                    {HEADER: "unknown"}):
        reply = hub.get("/api/v1/me", headers=headers)
        assert "set-cookie" not in reply.headers, headers
    assert "set-cookie" not in hub.get("/index.json").headers


def test_the_cookie_is_read_on_get_and_head(world):
    hub = world.hub
    jar = {"Cookie": f"{COOKIE}={world.alice.session}"}
    assert hub.get("/api/v1/me", headers=jar).json()["login"] == "alice"
    assert hub.get("/project/proj1/abc123/meta.json", headers=jar
                   ).status_code == 200
    assert hub.request("HEAD", "/project/proj1/abc123/meta.json", headers=jar
                       ).status_code == 200
    # A cookie answers no `Set-Cookie`: the header's session renews it.
    assert "set-cookie" not in hub.get("/api/v1/me", headers=jar).headers
    # Among cookies of the page, one of which cannot be parsed.
    mixed = {"Cookie": f"theme=dark; ;broken; {COOKIE}={world.alice.session}; x"}
    assert hub.get("/api/v1/me", headers=mixed).status_code == 200


def test_the_cookie_is_not_read_on_a_write(world):
    hub = world.hub
    jar = {"Cookie": f"{COOKIE}={world.alice.session}"}
    for method, path in (("POST", "/api/v1/me/token"),
                         ("POST", "/api/v1/logout"),
                         ("DELETE", "/api/v1/projects/proj1/members/bob")):
        assert hub.request(method, path, headers=jar,
                           json={} if method == "POST" else None
                           ).status_code == 403, path
    assert hub.server.accounts.token_of("alice") == world.alice.token
    assert hub.server.accounts.identify(world.alice.session)[0] == "alice"


def test_the_cookie_is_not_read_under_git(world):
    hub = world.hub
    jar = {"Cookie": f"{COOKIE}={world.bob.session}"}
    path = "/git/proj1.git/info/refs?service=git-upload-pack"
    assert hub.get(path, headers=jar).status_code == 401
    assert hub.get(path, headers={HEADER: world.bob.token}).status_code == 200


def test_the_header_decides_alone_when_it_is_there(world):
    hub = world.hub
    jar = f"{COOKIE}={world.alice.session}"
    wrong = hub.get("/api/v1/me", headers={HEADER: "unknown", "Cookie": jar})
    assert wrong.status_code == 403
    assert "set-cookie" not in wrong.headers
    other = hub.get("/api/v1/me", headers={HEADER: world.bob.token,
                                           "Cookie": jar})
    assert other.json()["login"] == "bob"


def test_a_cookie_of_no_session_is_forgotten(world):
    hub = world.hub
    for held in ("gone", world.alice.token):
        reply = hub.get("/project/proj1/latest/meta.json",
                        headers={"Cookie": f"{COOKIE}={held}"})
        assert reply.status_code == 404, held
        assert reply.headers["set-cookie"] == CLEAR, held
    # An empty one has nothing to forget.
    assert "set-cookie" not in hub.get(
        "/api/v1/me", headers={"Cookie": f"{COOKIE}="}).headers
    # And a session that was ended is no more known than any other.
    call(hub, "POST", "/api/v1/logout", world.carol.session)
    again = hub.get("/api/v1/me", headers={
        "Cookie": f"{COOKIE}={world.carol.session}"})
    assert again.status_code == 403 and again.headers["set-cookie"] == CLEAR


def test_a_session_to_the_page_reaches_the_cookie_by_its_first_request(world):
    """What the Google callback does: the page takes `/#session=` into its
    storage and asks `/api/v1/me`, and the cookie it then has opens a project
    by a plain link."""
    hub = world.hub
    session = world.alice.session
    first = hub.get("/api/v1/me", headers={HEADER: session})
    value = re.match(rf"{COOKIE}=([^;]+);", first.headers["set-cookie"]).group(1)
    assert value == session
    assert hub.get("/project/proj1/latest/meta.json",
                   headers={"Cookie": f"{COOKIE}={value}"}).status_code == 200


# -- logout ------------------------------------------------------------------

def test_logout_ends_the_session_and_clears_the_cookie(world):
    hub = world.hub
    reply = call(hub, "POST", "/api/v1/logout", world.alice.session)
    assert (reply.status_code, reply.headers["set-cookie"]) == (200, CLEAR)
    assert hub.server.accounts.identify(world.alice.session) == (None, None)
    assert call(hub, "GET", "/api/v1/me", world.alice.session
                ).status_code == 403
    # Another sign-in of the same account stays.
    assert call(hub, "GET", "/api/v1/me", world.bob.session).status_code == 200


def test_logout_needs_the_header_and_leaves_a_personal_token_alone(world):
    hub = world.hub
    assert call(hub, "POST", "/api/v1/logout", None, json={}
                ).status_code == 403
    assert call(hub, "POST", "/api/v1/logout", "unknown").status_code == 403
    reply = call(hub, "POST", "/api/v1/logout", world.alice.token)
    assert (reply.status_code, reply.headers["set-cookie"]) == (200, CLEAR)
    assert call(hub, "GET", "/api/v1/me", world.alice.token).status_code == 200
    assert call(hub, "GET", "/api/v1/me", world.alice.session).status_code == 200
