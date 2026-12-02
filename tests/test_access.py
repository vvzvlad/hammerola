"""Who may do what on a hub: the accounts API, the roles on projects, git with a
password and the two kinds of file keys (SPEC 4, 7.5; `src/app.py`)."""

import re
from pathlib import Path
from types import SimpleNamespace

import pytest
from harness import (JPEG_BYTES, PNG_BYTES, TOKEN, comment_payload,
                     commit_all, good_build, git, project_files, push,
                     settings_for, start_hub, stop_hub, write_files)
from loguru import logger

from src import accounts
from src.accounts import AccountsUnreadable
from src.app import (GIT_NO_ROLE_TEXT, GIT_NO_TOKEN_TEXT,
                     NO_SUCH_ACCOUNT_ERROR, READ_ONLY_ERROR, create_server)

HEADER = "X-Hammerola-Token"
AS_OWNER = {HEADER: TOKEN}


@pytest.fixture(autouse=True)
def cheap_hashes(monkeypatch):
    monkeypatch.setattr(accounts, "PASSWORD_ITERATIONS", 1)


def call(hub, method, path, token=None, **kw):
    headers = {HEADER: token} if token else {}
    return hub.request(method, path, headers=headers, **kw)


def account(hub, login, roles=None):
    """An account the admin makes, signed in once with a password of its own,
    with a personal token, and given `roles` (`{pid: role}`)."""
    made = call(hub, "POST", "/api/v1/accounts", TOKEN, json={"login": login})
    once = made.json()["password"]
    mine = f"password-of-{login}"
    session = call(hub, "POST", "/api/v1/login", json={
        "login": login, "password": once, "new": mine}).json()["token"]
    token = call(hub, "POST", "/api/v1/me/token", session).json()["token"]
    for pid, role in (roles or {}).items():
        given = call(hub, "POST", f"/api/v1/projects/{pid}/members/{login}",
                     TOKEN, json={"role": role})
        assert given.status_code == 200, given.text
    return SimpleNamespace(login=login, token=token, session=session,
                           password=mine)


@pytest.fixture
def world(closed_hub):
    """Two projects, guest view off; `alice` reads and `bob` writes proj1;
    `carol` has no role."""
    hub = closed_hub
    hub.publish("proj1", "aaa111", good_build(
        "a", extra_files={"scene.obj": b"o y\n"}))
    hub.publish("proj1", "abc123", good_build(extra_files={"scene.obj": b"o x\n"}))
    hub.publish("proj2", "def456", good_build("b"))
    posted = hub.post_comment("proj1", "abc123", comment_payload(),
                              photo=("p.jpg", JPEG_BYTES, "image/jpeg"),
                              shot=("s.png", PNG_BYTES, "image/png"))
    # What the routes that hand back a stored file have to hand back.
    hub.store.build_log_path("proj1", "abc123").write_text("built\n")
    compared = hub.store.compare_dir("proj1", "aaa111", "abc123", "assembled")
    compared.mkdir(parents=True)
    for name in ("scene.json", "report.json"):
        (compared / name).write_text("{}")
    assert hub.proposal("proj1", "POST", PROPOSAL).status_code == 200
    return SimpleNamespace(
        hub=hub, comment=posted.json()["id"],
        job=hub.server.jobs.create("proj1", "abc123")["id"],
        other_job=hub.server.jobs.create("proj2", "def456")["id"],
        alice=account(hub, "alice", {"proj1": "read"}),
        bob=account(hub, "bob", {"proj1": "write"}),
        carol=account(hub, "carol"))


PROPOSAL = {"doc": {"version": 1, "nodes": []}, "text": None}
COMPARED = "/project/proj1/aaa111/compare/abc123"


def closed_routes(world):
    """`(need, method, path, kw, answer)` of the closed routes of proj1, the
    rows of the table in SPEC 4. `answer` is the status of a request that is
    let in, or None where that is only "not the refusal of the door" (the
    request is bad on purpose, or the project holds nothing to answer with)."""
    return [
        ("read", "GET", "/project/proj1/builds.json", {}, 200),
        ("read", "GET", f"/api/v1/jobs/{world.job}", {}, 200),
        ("read", "GET", f"/api/v1/jobs/{world.job}/log", {}, 200),
        ("read", "GET", f"/api/v1/comments/{world.comment}", {}, 200),
        ("read", "GET", f"/api/v1/comments/{world.comment}/photo", {}, 200),
        ("read", "GET", f"/api/v1/comments/{world.comment}/shot", {}, 200),
        ("read", "GET", f"{COMPARED}/scene.json?v=assembled", {}, 200),
        ("read", "GET", f"{COMPARED}/report.json?v=assembled", {}, 200),
        ("read", "POST", "/api/v1/compare/proj1/aaa111/abc123", {}, 202),
        ("read", "POST", "/api/v1/snapshot/proj1/abc123",
         {"json": {"angle": "iso", "hide": []}}, 202),
        ("read", "POST", "/api/v1/measure/proj1/abc123",
         {"json": {"parts": ["lid", "pin"]}}, 202),
        ("read", "GET", "/api/v1/logs/proj1/abc123", {}, 200),
        ("read", "GET", "/api/v1/source/proj1/abc123", {}, None),
        ("read", "GET", "/api/v1/proposals/proj1", {}, 200),
        ("write", "POST", "/api/v1/proposals/proj1", {"json": PROPOSAL}, 200),
        ("write", "POST", "/api/v1/projects/proj1/title",
         {"json": {"title": "A title"}}, 200),
        ("write", "POST", "/api/v1/projects/proj1/names", {"content": b"x"},
         422),
        ("write", "POST", "/api/v1/source/proj1/blob", {"content": b"bytes"},
         200),
        ("write", "POST", "/api/v1/source/proj1/commit", {"content": b"x"},
         422),
        ("write", "POST", f"/api/v1/comments/{world.comment}/resolve", {}, 200),
        ("write", "DELETE", "/api/v1/proposals/proj1", {}, 200),
    ]


def let_in(reply, answer):
    """Whether `reply` is that of a request the door let through."""
    if answer is not None:
        return reply.status_code == answer
    return reply.status_code != 403 and not (
        reply.status_code == 404 and reply.json() == {"error": "not found"})


def test_every_closed_route_asks_the_account_then_the_project_then_the_role(
        world):
    hub = world.hub
    for need, method, path, kw, answer in closed_routes(world):
        where = f"{method} {path}"
        anonymous = call(hub, method, path, **kw)
        assert anonymous.status_code == 403, where
        assert anonymous.json() == {"error": f"invalid or missing {HEADER}"}
        assert call(hub, method, path, "wrong", **kw).status_code == 403, where
        # An account with no role on the project sees none.
        outsider = call(hub, method, path, world.carol.token, **kw)
        assert (outsider.status_code, outsider.json()) == (
            404, {"error": "not found"}), where
        reader = call(hub, method, path, world.alice.token, **kw)
        if need == "write":
            assert (reader.status_code, reader.json()) == (
                403, {"error": READ_ONLY_ERROR}), where
        else:
            assert let_in(reader, answer), (where, reader.status_code)
        for who in (world.bob.token, TOKEN):
            asked = call(hub, method, path, who, **kw)
            assert let_in(asked, answer), (where, asked.status_code)


def test_a_variant_s_builds_list_is_read_by_a_role_alone(world, tmp_path):
    hub = world.hub
    work = tmp_path / "work"
    git("init", "--quiet", "--initial-branch=main", work)
    write_files(work, project_files("proj3"))
    commit_all(work, "first")
    git("-C", work, "switch", "--quiet", "-c", "ceiling")
    write_files(work, project_files("proj3", "b"))
    commit_all(work, "ceiling")
    assert push(hub, work, "proj3", "main", "ceiling").returncode == 0
    hub.server.accounts.set_role("proj3", "alice", "read")
    path = "/project/proj3/v/ceiling/builds.json"
    assert call(hub, "GET", path).status_code == 403
    assert call(hub, "GET", path, world.carol.token).status_code == 404
    for who in (world.alice.token, TOKEN):
        assert call(hub, "GET", path, who).status_code == 200


def test_a_pid_that_is_no_name_is_not_found_even_for_the_admin(world):
    hub = world.hub
    # `<data>/project/../project` is a directory, so without the pid check
    # this compare would be queued (202), not refused.
    assert call(hub, "POST", "/api/v1/compare/%2E%2E/project/project",
                TOKEN).status_code == 404
    assert call(hub, "POST", "/api/v1/projects/%2E%2E/members/bob", TOKEN,
                json={"role": "read"}).status_code == 404


def test_a_reader_neither_removes_the_project_nor_hands_out_roles(world):
    hub = world.hub
    for method, path, kw in (
            ("DELETE", "/api/v1/projects/proj1", {}),
            ("POST", "/api/v1/projects/proj1/members/carol",
             {"json": {"role": "read"}}),
            ("DELETE", "/api/v1/projects/proj1/members/bob", {})):
        reader = call(hub, method, path, world.alice.token, **kw)
        assert (reader.status_code, reader.json()) == (
            403, {"error": READ_ONLY_ERROR}), path
        assert call(hub, method, path, world.carol.token,
                    **kw).status_code == 404, path
    assert hub.store.project_exists("proj1")
    assert {m["login"] for m in hub.server.accounts.members("proj1")} == {
        "alice", "bob"}


def test_a_comment_is_written_by_a_writer_alone(world):
    hub = world.hub
    refused = hub.post_comment("proj1", "abc123", comment_payload(),
                               token=world.alice.token)
    assert (refused.status_code, refused.json()) == (
        403, {"error": READ_ONLY_ERROR})
    assert hub.post_comment("proj1", "abc123", comment_payload(),
                            token=world.carol.token).status_code == 404
    assert hub.post_comment("proj1", "abc123", comment_payload(),
                            token=world.bob.token).status_code == 201


def test_a_job_of_a_project_nobody_gave_a_role_on_is_as_absent_as_none(world):
    hub = world.hub
    assert call(hub, "GET", f"/api/v1/jobs/{world.other_job}",
                world.alice.token).status_code == 404
    assert call(hub, "GET", f"/api/v1/jobs/{'0' * 22}",
                world.alice.token).status_code == 404
    # What `check_token` of the client stands on: a wrong token never gets 404.
    assert call(hub, "GET", f"/api/v1/jobs/{'0' * 22}",
                "wrong").status_code == 403


def test_the_list_holds_the_projects_with_a_role_and_says_which(world):
    cards = lambda who: {card["pid"]: card["role"] for card in  # noqa: E731
                         call(world.hub, "GET", "/index.json", who).json()}
    assert cards(world.alice.token) == {"proj1": "read"}
    assert cards(world.bob.token) == {"proj1": "write"}
    assert cards(world.carol.token) == {}
    assert cards(TOKEN) == {"proj1": "admin", "proj2": "admin"}
    comments = call(world.hub, "GET", "/api/v1/comments", world.carol.token)
    assert comments.json() == {"comments": []}
    assert len(call(world.hub, "GET", "/api/v1/comments?project=proj1",
                    world.alice.token).json()["comments"]) == 1


def test_a_removed_project_takes_its_roles_with_it(world):
    hub = world.hub
    removed = call(hub, "DELETE", "/api/v1/projects/proj1", world.bob.token)
    assert removed.status_code == 200
    assert hub.server.accounts.members("proj1") == []
    assert call(hub, "DELETE", "/api/v1/projects/proj2",
                world.bob.token).status_code == 404


def test_the_keys_of_the_files_come_in_two_kinds(world):
    hub = world.hub
    page = "/project/proj1/abc123/scene.obj"
    key = lambda who: call(hub, "GET", "/project/proj1/builds.json",  # noqa: E731
                           who).json()
    reader, writer, admin = (key(world.alice.token), key(world.bob.token),
                             key(TOKEN))
    assert reader["role"] == "read" and "share_keys" not in reader
    assert writer["role"] == "write" and set(writer["share_keys"]) == set(
        writer["files_keys"])
    assert admin["role"] == "admin" and "share_keys" in admin
    # Every one opens the address it was made for, and the share key too.
    for body in (reader, writer, admin):
        for name, value in body["files_keys"].items():
            assert hub.get(f"/project/proj1/{name}/scene.obj?files={value}"
                           ).status_code == 200, (name, value)
    shared = writer["share_keys"]["abc123"]
    assert shared == hub.files_key("proj1", "abc123")
    assert hub.get(f"{page}?files={shared}").status_code == 200
    # ...and no other address.
    assert hub.get(f"/project/proj1/latest/scene.obj?files={shared}"
                   ).status_code == 404
    # Taking the role away closes the reader's links, `latest` among them.
    mine = reader["files_keys"]
    call(hub, "DELETE", "/api/v1/projects/proj1/members/alice", TOKEN)
    for address, name in (("abc123", "abc123"), ("latest", "latest")):
        assert hub.get(f"/project/proj1/{address}/scene.obj?files={mine[name]}"
                       ).status_code == 404
    assert hub.get(f"{page}", headers={HEADER: world.alice.token}
                   ).status_code == 404


def test_the_secret_of_the_keys_outlives_a_restart_and_dies_with_its_file(
        world, tmp_path):
    hub = world.hub
    shared = hub.files_key("proj1", "abc123")
    path = f"/project/proj1/abc123/scene.obj?files={shared}"
    data = hub.data
    stop_hub(hub)
    again = start_hub(data)
    try:
        assert again.get(path).status_code == 200
    finally:
        stop_hub(again)
    (data / "hub-secret").unlink()
    third = start_hub(data)
    try:
        assert third.get(path).status_code == 404
    finally:
        stop_hub(third)


# -- signing in ---------------------------------------------------------------
def test_a_one_time_password_comes_in_with_the_new_one_and_the_token_follows(hub):
    once = call(hub, "POST", "/api/v1/accounts", TOKEN,
                json={"login": "Dave"}).json()
    assert once["login"] == "dave"
    login = lambda **body: call(hub, "POST", "/api/v1/login",  # noqa: E731
                                json={"login": "dave", **body})
    asked = login(password=once["password"])
    assert (asked.status_code, asked.json()) == (
        403, {"error": "set your own password", "set_password": True})
    short = login(password=once["password"], new="short")
    assert (short.status_code, short.json()) == (
        422, {"error": "the new password is shorter than 8 characters"})
    session = login(password=once["password"], new="eight-chars").json()["token"]
    assert login(password=once["password"], new="another-one").json() == {
        "error": "wrong login or password"}
    assert call(hub, "GET", "/index.json", session).status_code == 200
    # No token until one is asked for, and then the same one, always.
    assert call(hub, "GET", "/api/v1/me", session).json() == {
        "login": "dave", "admin": False, "token": None, "has_password": True}
    first = call(hub, "POST", "/api/v1/me/token", session).json()["token"]
    assert call(hub, "GET", "/api/v1/me", session).json()["token"] == first
    second = call(hub, "POST", "/api/v1/me/token", first).json()["token"]
    assert second != first
    assert call(hub, "GET", "/index.json", first).status_code == 403
    assert call(hub, "GET", "/index.json", second).status_code == 200


def test_a_password_change_asks_for_the_old_one_and_ends_the_other_sessions(hub):
    me = account(hub, "erin")
    other = call(hub, "POST", "/api/v1/login", json={
        "login": "erin", "password": me.password}).json()["token"]
    change = lambda **body: call(hub, "POST", "/api/v1/me/password",  # noqa: E731
                                 me.session, json=body)
    assert change(password="wrong-one", new="eight-chars").status_code == 403
    assert change(password=me.password, new="short").status_code == 422
    assert change(password=me.password, new="eight-chars").status_code == 200
    assert call(hub, "GET", "/index.json", me.session).status_code == 200
    assert call(hub, "GET", "/index.json", other).status_code == 403
    assert call(hub, "GET", "/index.json", me.token).status_code == 200


def test_a_reset_gives_a_one_time_password_and_keeps_the_token(hub):
    me = account(hub, "frank")
    reset = call(hub, "POST", "/api/v1/accounts/frank/password", TOKEN).json()
    assert call(hub, "GET", "/index.json", me.session).status_code == 403
    assert call(hub, "GET", "/index.json", me.token).status_code == 200
    assert call(hub, "POST", "/api/v1/login", json={
        "login": "frank", "password": reset["password"]}).status_code == 403
    assert call(hub, "POST", "/api/v1/accounts/nobody/password",
                TOKEN).status_code == 404


def test_the_admin_alone_makes_lists_resets_and_removes_accounts(world):
    hub = world.hub
    for who in (world.bob.token, world.alice.token):
        for method, path in (("GET", "/api/v1/accounts"),
                             ("POST", "/api/v1/accounts"),
                             ("POST", "/api/v1/accounts/bob/password"),
                             ("DELETE", "/api/v1/accounts/alice")):
            assert call(hub, method, path, who).status_code == 403, path
    listed = {row["login"]: row for row in
              call(hub, "GET", "/api/v1/accounts", TOKEN).json()}
    assert listed["alice"]["projects"] == {"proj1": "read"}
    assert listed["alice"]["has_token"] and not listed["alice"]["one_time"]
    taken = call(hub, "POST", "/api/v1/accounts", TOKEN, json={"login": "ALICE"})
    assert taken.status_code == 409
    for bad in ("..", "a b", 5):
        assert call(hub, "POST", "/api/v1/accounts", TOKEN,
                    json={"login": bad}).status_code == 422
    assert call(hub, "DELETE", "/api/v1/accounts/owner",
                TOKEN).status_code == 422
    assert call(hub, "DELETE", "/api/v1/accounts/alice", TOKEN).status_code == 200
    assert call(hub, "GET", "/index.json", world.alice.token).status_code == 403
    assert call(hub, "GET", "/api/v1/projects/proj1/members",
                TOKEN).json()["members"] == [{"login": "bob", "role": "write"}]


def test_the_login_of_an_address_is_a_path_segment_like_any_other(hub):
    assert call(hub, "POST", "/api/v1/accounts", TOKEN,
                json={"login": "o'a+b@example.com"}).status_code == 200
    removed = call(hub, "DELETE", "/api/v1/accounts/o'a%2Bb%40example.com", TOKEN)
    assert removed.status_code == 200
    unknown = call(hub, "DELETE", "/api/v1/accounts/x%40y.z", TOKEN)
    assert (unknown.status_code, unknown.json()) == (
        404, {"error": "no such account"})
    # The account comes first, ahead of the body check.
    refused = call(hub, "DELETE", "/api/v1/accounts/x", content=b"body")
    assert refused.status_code == 403


def test_a_writer_hands_out_roles_to_accounts_that_exist(world):
    hub = world.hub
    members = "/api/v1/projects/proj1/members"
    assert call(hub, "GET", members, world.alice.token).status_code == 403
    assert call(hub, "GET", members, world.carol.token).status_code == 404
    assert call(hub, "GET", "/api/v1/projects/nothing/members",
                TOKEN).status_code == 404
    seen = call(hub, "GET", members, world.bob.token).json()
    assert seen["admin"] == "owner"
    give = lambda login, **body: call(  # noqa: E731
        hub, "POST", f"{members}/{login}", world.bob.token, json=body)
    assert give("carol", role="read").status_code == 200
    assert give("carol", role="write").json() == {"login": "carol",
                                                  "role": "write"}
    assert give("carol", role="admin").status_code == 422
    assert give("ghost", role="read").json() == {"error": "no such account"}
    assert give("owner", role="read").status_code == 422
    assert {m["login"]: m["role"] for m in call(
        hub, "GET", members, TOKEN).json()["members"]}["carol"] == "write"
    assert call(hub, "DELETE", f"{members}/carol",
                world.bob.token).status_code == 200
    assert call(hub, "GET", "/project/proj1/builds.json",
                world.carol.token).status_code == 404


def test_every_refusal_is_one_line_with_the_login_and_never_a_token(world):
    said = []
    sink = logger.add(said.append, level="WARNING")
    try:
        call(world.hub, "POST", "/api/v1/projects/proj1/title",
             world.alice.token, json={"title": "x"})
        call(world.hub, "GET", "/index.json", "wrong-token-value")
    finally:
        logger.remove(sink)
    lines = [str(line) for line in said]
    assert any("alice" in line and "/api/v1/projects/proj1/title" in line
               for line in lines)
    assert not any(world.alice.token in line or "wrong-token-value" in line
                   for line in lines)


# -- git ----------------------------------------------------------------------
def url_of(hub, pid, login=None, token=None):
    host = hub.url.removeprefix("http://")
    auth = f"{login}:{token}@" if login else ""
    return f"http://{auth}{host}/git/{pid}.git"


def header(token):
    return f"http.extraHeader={HEADER}: {token}"


def test_plain_git_is_asked_for_a_password_and_a_token_is_one(world, tmp_path):
    hub = world.hub
    ref = "/git/proj1.git/info/refs?service=git-upload-pack"
    anonymous = hub.get(ref)
    assert anonymous.status_code == 401
    assert anonymous.headers["WWW-Authenticate"] == 'Basic realm="hammerola"'
    assert anonymous.headers["Content-Type"].startswith("text/plain")
    assert anonymous.text == GIT_NO_TOKEN_TEXT
    asked = git("clone", url_of(hub, "proj1"), tmp_path / "none", check=False)
    assert "could not read Username" in asked.stderr, asked.stderr

    # Any login does: the password is what is looked up.
    basic = hub.get(ref, auth=("whoever", world.alice.token))
    assert basic.status_code == 200
    assert hub.get(ref, auth=("alice", world.alice.password)).status_code == 401
    assert hub.get(ref, auth=("alice", world.alice.session)).status_code == 401
    cloned = git("clone", url_of(hub, "proj1", "alice", world.alice.token),
                 tmp_path / "alice", check=False)
    assert cloned.returncode == 0, cloned.stderr


def test_the_header_outranks_basic_and_a_wrong_one_is_a_403_not_a_prompt(world):
    hub = world.hub
    ref = "/git/proj1.git/info/refs?service=git-upload-pack"
    both = hub.get(ref, headers={HEADER: world.alice.token},
                   auth=("proxy", "proxy-password"))
    assert both.status_code == 200
    wrong = hub.get(ref, headers={HEADER: "wrong"},
                    auth=("alice", world.alice.token))
    assert wrong.status_code == 403
    assert (wrong.text, wrong.headers["Content-Type"].split(";")[0]) == (
        GIT_NO_TOKEN_TEXT, "text/plain")
    assert "WWW-Authenticate" not in wrong.headers


def test_a_reader_clones_and_does_not_push_and_a_stranger_sees_no_project(
        world, tmp_path):
    hub = world.hub
    work = tmp_path / "work"
    git("init", "--quiet", "--initial-branch=main", work)
    git("-C", work, "commit", "--quiet", "--allow-empty", "-m", "x")
    main = lambda: git("-C", hub.store.repo_dir("proj1"), "rev-parse",  # noqa: E731
                       "refs/heads/main", check=False).stdout
    before = main()
    pushed = git("-C", work, "-c", header(world.alice.token), "push",
                 url_of(hub, "proj1"), "main", check=False)
    assert pushed.returncode != 0
    assert "read-only access to this project" in pushed.stderr, pushed.stderr
    assert main() == before
    advertised = hub.get("/git/proj1.git/info/refs?service=git-receive-pack",
                         headers={HEADER: world.alice.token})
    assert (advertised.status_code, advertised.text) == (403, READ_ONLY_ERROR)

    stranger = hub.get("/git/proj1.git/info/refs?service=git-upload-pack",
                       headers={HEADER: world.carol.token})
    assert (stranger.status_code, stranger.text) == (404, GIT_NO_ROLE_TEXT)
    cloned = git("-c", header(world.carol.token), "clone",
                 url_of(hub, "proj1"), tmp_path / "carol", check=False)
    assert cloned.returncode != 0 and "not found" in cloned.stderr, cloned.stderr


def test_a_writer_pushes_a_revision_that_builds(world, tmp_path):
    work = tmp_path / "work"
    git("-c", header(world.bob.token), "clone", url_of(world.hub, "proj1"), work)
    write_files(work, project_files("proj1", "b"))
    commit_all(work, "x")
    pushed = git("-C", work, "-c", header(world.bob.token), "push", "origin",
                 "HEAD:refs/heads/main", check=False)
    assert pushed.returncode == 0, pushed.stderr
    sent = git("-C", work, "rev-parse", "HEAD").stdout
    assert git("-C", world.hub.store.repo_dir("proj1"), "rev-parse",
               "refs/heads/main").stdout == sent


def test_only_the_admin_starts_a_project(world):
    hub = world.hub
    ref = "/git/fresh1.git/info/refs?service=git-receive-pack"
    assert hub.get(ref, headers={HEADER: world.bob.token}).status_code == 404
    # Not even a stale role makes one.
    hub.server.accounts.set_role("fresh2", "bob", "write")
    assert hub.get(ref.replace("fresh1", "fresh2"),
                   headers={HEADER: world.bob.token}).status_code == 404
    assert not hub.store.repo_dir("fresh1").exists()
    assert not hub.store.repo_dir("fresh2").exists()
    assert hub.get(ref, headers=AS_OWNER).status_code == 200
    assert hub.store.repo_dir("fresh1").is_dir()


# -- the admin, and a file that cannot be read -----------------------------------
def start_line(captured):
    return re.search(r"one-time password for fresh: (\w+) — open "
                     r"/#login=fresh&otp=\1 on this hub and set your own",
                     captured)


def test_every_start_gives_the_admin_a_new_one_time_password_until_they_set_one(
        tmp_path, capsys):
    data = tmp_path / "data"
    stop_hub(start_hub(data, hub_admin="fresh"))
    first = start_line(capsys.readouterr().err).group(1)
    hub = start_hub(data, hub_admin="fresh")
    try:
        second = start_line(capsys.readouterr().err).group(1)
        assert second != first
        login = lambda password, **kw: call(  # noqa: E731
            hub, "POST", "/api/v1/login",
            json={"login": "fresh", "password": password, **kw})
        assert login(first, new="eight-chars").status_code == 403
        assert login(second, new="eight-chars").status_code == 200
    finally:
        stop_hub(hub)
    stop_hub(start_hub(data, hub_admin="fresh"))
    assert start_line(capsys.readouterr().err) is None


def test_a_file_of_accounts_that_cannot_be_read_stops_the_hub(tmp_path):
    data = tmp_path / "data"
    data.mkdir()
    (data / "accounts.db").write_bytes(b"not a database" * 500)
    with pytest.raises(AccountsUnreadable, match="accounts.db is unreadable"):
        create_server(settings_for(data))


def test_the_admin_is_the_account_the_setting_names_and_no_other(hub_factory):
    other = hub_factory(hub_admin="someone-else")
    # `owner` is seeded with a token, but is an account like any other here.
    assert other.get("/api/v1/accounts", headers=AS_OWNER).status_code == 403
    assert other.get("/index.json", headers=AS_OWNER).json() == []
    assert "someone-else" in [row["login"] for row in
                              other.server.accounts.listing()]


@pytest.mark.parametrize("name, path, text", [
    ("READ_ONLY_ERROR", "ui/src/hub.js", READ_ONLY_ERROR),
    ("NO_SUCH_ACCOUNT_ERROR", "ui/src/accesswindow.jsx", NO_SUCH_ACCOUNT_ERROR),
])
def test_the_pages_spell_the_hubs_sentences_as_it_does(name, path, text):
    # The pages tell these two refusals from others by the hub's own words
    # (hubTrouble's role 403, the Access window's 404 of Add).
    source = (Path(__file__).resolve().parent.parent / path).read_text()
    assert re.search(rf"{name} = '{re.escape(text)}';", source), (name, path)
