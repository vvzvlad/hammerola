"""Serving the site: routes, cache headers, and what must never be reachable.

Cache-Control is the half of SPEC 3.2 / 7.4 that cannot be checked by looking at
the disk. `immutable` on a commit URL is a promise a browser acts on for a year
without revalidating, so it is only safe because a commit directory can never
change — and `latest` is the one thing that moves, so it is the one thing that may
not carry it. Getting these two backwards is invisible in development and
permanent in production.
"""

import json
import os
import re

from harness import (DEFAULT_EXPORTS, TOKEN, good_build, meta_bytes, tar_gz,
                     view_bytes)
from loguru import logger

from src import render
from src.app import STATIC_DIR

IMMUTABLE = "public, max-age=31536000, immutable"
IMMUTABLE_PRIVATE = "private, max-age=31536000, immutable"
# The owner's request: a build's STEP, STL and 3MF are served to it.
OWNER = {"X-Hammerola-Token": TOKEN}


def test_health_is_ok(hub):
    r = hub.get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


def test_health_is_not_cached(hub):
    # The compose healthcheck polls this every 15s; a cached answer would keep
    # reporting healthy after the service stopped being so.
    assert hub.get("/health").headers["Cache-Control"] == "no-cache"


def test_commit_urls_are_immutable(hub):
    # The build's CONTENT — everything that can never change once published.
    hub.publish("proj1", "abc123", good_build())
    for path in ("/project/proj1/abc123/meta.json",
                 "/project/proj1/abc123/assembled.json"):
        assert hub.get(path).headers["Cache-Control"] == IMMUTABLE, path


def test_the_build_page_shell_is_never_immutable(hub):
    # The page itself is the one thing at a commit URL that is NOT part of the
    # build: it is generated from the image's template, identical everywhere, and
    # it changes whenever the viewer needs a new element. A year of `immutable`
    # on it would pin every already-published build to the markup of the day it
    # was pushed, and a build's permanent URL is the whole promise here.
    hub.publish("proj1", "abc123", good_build())
    for path in ("/project/proj1/abc123/", "/project/proj1/abc123/index.html"):
        r = hub.get(path)
        assert r.status_code == 200, path
        assert r.headers["Cache-Control"] == "no-cache", path
        assert r.headers["Content-Type"].startswith("text/html"), path
    # And it is not a file in the build directory at all, so a viewer change
    # reaches every build that was ever published.
    assert not (hub.project_dir("proj1") / "abc123" / "index.html").exists()


def test_an_uploaded_index_html_is_never_served(hub):
    # A push may contain a file called index.html. That URL belongs to the
    # generated page, so the uploaded one must not appear at it — serving it as
    # text/html would be a stored XSS on a permanent same-origin URL.
    hub.publish("proj1", "abc123", good_build(extra_files={
        "index.html": b"<script>alert(document.domain)</script>"}))
    for path in ("/project/proj1/abc123/", "/project/proj1/abc123/index.html"):
        body = hub.get(path).text
        assert "alert(document.domain)" not in body, path
        assert "/_v/hammerola.js" in body, path


def test_latest_urls_are_not_cached(hub):
    hub.publish("proj1", "abc123", good_build())
    for path in ("/project/proj1/latest/",
                 "/project/proj1/latest/meta.json",
                 "/project/proj1/latest/assembled.json"):
        assert hub.get(path).headers["Cache-Control"] == "no-cache", path


def test_a_pointer_file_revalidates_instead_of_being_sent_twice(hub):
    """`no-cache` on `latest` is only affordable with a validator, as for `/_v/`.

    Without one the browser refetches every file of the build on each visit,
    and the 3D model of a board is 40 MB of them.
    """
    hub.publish("proj1", "abc123", good_build())
    for path in ("/project/proj1/latest/assembled.json",
                 "/project/proj1/latest/meta.json"):
        first = hub.get(path)
        etag = first.headers.get("ETag")
        assert etag and etag.startswith('W/"'), path
        again = hub.get(path, headers={"If-None-Match": etag})
        assert again.status_code == 304, path
        assert again.headers["Cache-Control"] == "no-cache", path
        assert not again.content, path
        # a tag that does not match gets the file
        stale = hub.get(path, headers={"If-None-Match": 'W/"0-0-0"'})
        assert stale.status_code == 200 and stale.content, path


def test_the_vendored_viewer_is_not_immutable(hub):
    # The fork in `viewer/` is rebuilt by `make viewer` under these exact names, so
    # an immutable year would leave returning readers on a stale viewer.
    for path in ("/_v/three-cad-viewer.css", "/_v/three.module.js"):
        r = hub.get(path)
        assert r.status_code == 200, path
        assert r.headers["Cache-Control"] == "no-cache", path


def test_an_asset_revalidates_instead_of_being_sent_twice(hub):
    """`no-cache` is only affordable because the reply carries a validator.

    Without one the browser has nothing to make a conditional request WITH, so
    every visit refetches the whole of `static/_v/` -- 3.6 MB of viewer and
    three since the fork. This is the half that makes the header cheap, and it
    is invisible in any single response, which is why it is asserted here.
    """
    for path in ("/_v/three.module.js", "/_v/pointer.js", "/_v/tokens.css"):
        first = hub.get(path)
        assert first.status_code == 200, path
        etag = first.headers.get("ETag")
        assert etag and etag.startswith('W/"'), path
        again = hub.get(path, headers={"If-None-Match": etag})
        assert again.status_code == 304, path
        assert again.headers["ETag"] == etag, path
        # A 304 carries no body: that is the entire saving.
        assert not again.content, path
        # A tag that does not match gets the file, not another 304: the check
        # has to be able to say NO, or it would serve a stale copy for ever.
        stale = hub.get(path, headers={"If-None-Match": 'W/"0-0"'})
        assert stale.status_code == 200, path
        assert stale.content, path


def test_the_viewer_bundle_asks_the_hub_for_three_at_a_url_it_answers(hub):
    """The joint between two files that never meet, checked from both sides.

    `output.paths` in viewer/rollup.config.mjs writes the specifier INTO the
    bundle; `_serve_asset` here decides which URL the hub answers. Nothing else
    compares them. A typo in either survives `make viewer`, the whole suite and
    the CI smoke gate -- which asks whether the file is in the image, not whether
    anything points at it -- and fails only in a browser, as an empty canvas and
    a console line nobody is watching. This is that comparison.
    """
    bundle = (STATIC_DIR / "_v" / "three-cad-viewer.esm.js").read_text(
        encoding="utf-8", errors="replace")
    found = re.findall(r"""from ['"](/_v/[^'"]+)['"]""", bundle)
    assert found, "the bundle imports nothing from /_v/ -- is three still external?"
    for url in sorted(set(found)):
        r = hub.get(url)
        assert r.status_code == 200, url
        assert r.headers["Content-Type"].startswith("text/javascript"), url
    # three.module.js then imports three.core.js by a RELATIVE path, which is why
    # both names are flat under /_v/: `_safe_name` serves one path component, so
    # `./three.core.js` resolves to a URL the hub can answer and a nested layout
    # could not be reached at all.
    module = (STATIC_DIR / "_v" / "three.module.js").read_text(
        encoding="utf-8", errors="replace")
    relative = re.findall(r"""from ['"](\./[^'"]+)['"]""", module)
    assert relative, "three.module.js pulls nothing of its own"
    for name in sorted(set(relative)):
        r = hub.get("/_v/" + name[2:])
        assert r.status_code == 200, name


def test_our_own_assets_are_not_immutable(hub):
    # pointer.js and site.css DO change with the image under a stable name. An
    # immutable year on them means a deploy reaches nobody who has already loaded
    # the site, and there is no way to recall the cached copy.
    #
    # The browser BUNDLE is the same kind of file and is not named here, because
    # it cannot be: it is built rather than committed, so a checkout does not have
    # one and this suite runs against a checkout. What covers it is the rule
    # rather than the list -- `_serve_asset` decides the header from the path, and
    # `static/_v/` is `no-cache` whatever is in it.
    for path in ("/_v/tokens.css", "/_v/site.css", "/_v/pointer.js"):
        r = hub.get(path)
        assert r.status_code == 200, path
        assert r.headers["Cache-Control"] == "no-cache", path
    for path in ("/_v/tokens.css", "/_v/site.css"):
        assert hub.get(path).headers["Content-Type"].startswith("text/css"), path
    # A wrong Content-Type makes the browser refuse an ES module outright, and
    # every script this site loads is one (`<script type="module">`).
    for path in ("/_v/pointer.js", "/_v/pointer_pref.js"):
        assert hub.get(path).headers["Content-Type"].startswith("text/javascript"), path


def test_index_page_and_index_json_are_not_cached(hub):
    assert hub.get("/").headers["Cache-Control"] == "no-cache"
    assert hub.index().headers["Cache-Control"] == "no-cache"


def test_index_json_is_an_empty_list_before_any_push(hub):
    # The index page fetches this on first load; a 404 would render an error box
    # on a hub that is simply new.
    r = hub.index()
    assert r.status_code == 200
    assert r.json() == []


def test_the_list_of_projects_needs_the_token(hub):
    """`/index.json` is the one READ on this service that is guarded.

    It is the only document that answers "what is on this hub", and every id in
    it is the prefix of every permanent URL that project will ever have. The
    front page draws the sign-in screen on the 403 — but the refusal is here,
    not there: a page that fetched the cards and declined to render them would
    be a decoration one devtools tab wide.
    """
    hub.publish("proj1", "abc123", good_build())
    assert hub.index(token=None).status_code == 403
    assert hub.index(token="wrong-token").status_code == 403
    assert hub.index().status_code == 200


def test_the_refusal_says_nothing_about_what_is_behind_it(hub):
    """A 403 before the file is read, so a full hub answers like an empty one.

    Reading `index.json` first and refusing afterwards would leave the answer
    identical and the TIMING different, on the one route whose whole subject is
    whether anything exists here at all.
    """
    empty = hub.index(token=None)
    hub.publish("proj1", "abc123", good_build())
    hub.publish("proj2", "def456", good_build())
    full = hub.index(token=None)
    assert empty.status_code == full.status_code == 403
    assert empty.content == full.content


def test_a_build_stays_public_while_the_list_does_not(hub):
    """The line, stated as a test, because the two halves look inconsistent.

    A build URL is a permanent link somebody was GIVEN and pasted into a chat;
    asking its recipient for a secret is not a thing this product can do. The
    enumeration is the opposite — nobody is handed it. Closing these by accident
    while closing the list is the mistake this stops.
    """
    hub.publish("proj1", "abc123", good_build())
    for path in ("/", "/project/proj1/", "/project/proj1/abc123/",
                 "/project/proj1/abc123/meta.json",
                 "/project/proj1/abc123/assembled.json",
                 "/project/proj1/latest/meta.json",
                 "/_v/site.css"):
        assert hub.get(path).status_code == 200, path


def test_the_list_of_revisions_needs_the_token(hub):
    """A shared build link opens that build and not the project's history.

    `builds.json` names every revision, `latest` and the draft, so it is an
    enumeration like `/index.json` and takes the same token.
    """
    hub.publish("proj1", "abc123", good_build())
    assert hub.builds("proj1", token=None).status_code == 403
    assert hub.builds("proj1").status_code == 200


def test_the_front_page_shell_needs_no_token(hub):
    # It carries no data at all — a div and a <script>. Guarding it would mean
    # the browser had nothing to draw the sign-in screen WITH.
    r = hub.get("/")
    assert r.status_code == 200
    assert "hmr_index" in r.text


def test_index_page_is_served_from_templates(hub):
    """The shell comes from templates/, and it names the PROJECT.

    Asserted on the project's name, not a hostname: a test asserting on a hostname
    makes a template carry somebody's DNS.
    """
    r = hub.get("/")
    assert r.status_code == 200
    assert r.headers["Content-Type"].startswith("text/html")
    assert "hammerola" in r.text
    assert "vvzvlad" not in r.text, (
        "a hostname is not the name of this service, and this one has moved "
        "once already")


def test_project_root_serves_the_pointer_resolver(hub):
    # Not a redirect: which pointer to open is a localStorage answer (SPEC 9), and
    # the server cannot read it.
    hub.publish("proj1", "abc123", good_build())
    r = hub.get("/project/proj1/")
    assert r.status_code == 200
    assert r.headers["Content-Type"].startswith("text/html")
    assert "/_v/pointer.js" in r.text


def test_project_root_without_slash_redirects_to_the_directory(hub):
    # To the DIRECTORY, not to `latest`: the resolver leaves by a relative URL
    # and its no-script link is a relative href, so both need the trailing slash.
    hub.publish("proj1", "abc123", good_build())
    r = hub.get("/project/proj1")
    assert r.status_code == 302
    assert r.headers["Location"] == "/project/proj1/"


def test_project_root_of_an_unknown_project_is_a_404(hub):
    # A page that resolves to a 404 one navigation later is worse than the 404.
    assert hub.get("/project/nosuch/").status_code == 404


def test_build_url_without_trailing_slash_redirects(hub):
    # The page derives every relative fetch from its own directory, so without
    # the trailing slash meta.json would be looked for one level too high.
    hub.publish("proj1", "abc123", good_build())
    r = hub.get("/project/proj1/abc123")
    assert r.status_code == 302
    assert r.headers["Location"] == "/project/proj1/abc123/"


def test_build_page_is_the_viewer(hub):
    hub.publish("proj1", "abc123", good_build())
    r = hub.get("/project/proj1/abc123/")
    assert r.status_code == 200
    assert r.headers["Content-Type"].startswith("text/html")
    assert "/_v/hammerola.js" in r.text


def test_a_build_link_unfurls_with_its_title_message_and_card(hub):
    """A link pasted into Telegram unfurls from the page's Open Graph tags
    (SPEC §4): the title, the commit's message and revision, and the front
    page's card picture at an absolute address. The title and the message come
    from a push, so they are escaped."""
    hub.publish("proj1", "rev12345678901234", good_build(
        title='Bracket <v2> & "lid"',
        views=[{"id": "assembled", "name": "assembled", "file": "assembled.json",
                "parts": ["lid", "pin"], "preview": "assembled_preview.png",
                "card": "assembled_card.png"}],
        extra_files={"assembled_preview.png": b"\x89PNG\r\n\x1a\n",
                     "assembled_card.png": b"\x89PNG\r\n\x1a\n"}),
        message='fix the "lid" & <clip>')
    page = hub.get("/project/proj1/rev12345678901234/", headers={
        "Host": "hub.example", "X-Forwarded-Proto": "https"}).text
    head = page[:page.index("</head>")]
    assert ('<meta property="og:title" content="Bracket &lt;v2&gt; &amp; '
            '&quot;lid&quot;">') in head
    assert ('<meta property="og:description" content="fix the &quot;lid&quot; '
            '&amp; &lt;clip&gt; · revision rev123456789">') in head
    assert ('<meta property="og:image" content="https://hub.example/project/'
            'proj1/rev12345678901234/assembled_card.png">') in head
    assert '<meta name="twitter:card" content="summary_large_image">' in head


def test_a_draft_with_no_picture_unfurls_without_one(hub):
    """No `og:image` for a build that has no picture, and a draft says it is
    one where a revision is named."""
    hub.publish_dev("proj1", good_build())
    page = hub.get("/project/proj1/dev/").text
    assert '<meta property="og:title" content="Demo project">' in page
    assert '<meta property="og:description" content="draft build">' in page
    assert "og:image" not in page


def test_a_project_link_unfurls_as_its_latest(hub):
    """`/project/<pid>/`, the link a reader most often copies, carries the
    tags of the project's `latest`, its picture under `latest/`; a project with
    only a draft carries none."""
    hub.publish_dev("proj2", good_build())
    drafted = hub.get("/project/proj2/")
    assert drafted.status_code == 200
    assert "og:" not in drafted.text
    hub.publish("proj1", "rev12345678901234", good_build(
        views=[{"id": "assembled", "name": "assembled", "file": "assembled.json",
                "parts": ["lid", "pin"], "preview": "assembled_preview.png",
                "card": "assembled_card.png"}],
        extra_files={"assembled_preview.png": b"\x89PNG\r\n\x1a\n",
                     "assembled_card.png": b"\x89PNG\r\n\x1a\n"}),
        message="first cut")
    page = hub.get("/project/proj1/", headers={
        "Host": "hub.example", "X-Forwarded-Proto": "https"}).text
    head = page[:page.index("</head>")]
    assert '<meta property="og:title" content="Demo project">' in head
    assert ('<meta property="og:description" content="first cut · revision '
            'rev123456789">') in head
    assert ('<meta property="og:image" content="https://hub.example/project/'
            'proj1/latest/assembled_card.png">') in head


def test_a_build_whose_meta_cannot_be_read_gets_the_plain_shell(hub):
    hub.publish("proj1", "abc123", good_build())
    (hub.project_dir("proj1") / "abc123" / "meta.json").write_bytes(b"{")
    r = hub.get("/project/proj1/abc123/")
    assert r.status_code == 200
    assert r.text == render.build_page_html(render.DEFAULT_THEME)


def test_latest_serves_the_newest_build(hub):
    hub.publish("proj1", "aaa111", good_build("first"))
    hub.publish("proj1", "bbb222", tar_gz({
        "meta.json": meta_bytes(built="2026-08-22T10:00:00Z"),
        "assembled.json": view_bytes("second"), **DEFAULT_EXPORTS}))

    served = hub.get("/project/proj1/latest/assembled.json").content
    assert served == view_bytes("second")
    meta = hub.get("/project/proj1/latest/meta.json").json()
    assert meta["commit"] == "bbb222"


def test_builds_json_is_served_and_not_cached(hub):
    hub.publish("proj1", "abc123", good_build())
    r = hub.builds("proj1")
    assert r.status_code == 200
    assert r.headers["Cache-Control"] == "no-cache"
    assert [b["commit"] for b in r.json()["builds"]] == ["abc123"]


def test_downloads_are_served_as_bytes(hub):
    hub.publish("proj1", "abc123", good_build(
        parts={"lid": {"kind": "printable", "files": {"stl": "model.stl"}}},
        views=[{"id": "assembled", "name": "assembled",
                "file": "assembled.json", "parts": ["lid"]}],
        view_keys=("lid",),
        extra_files={"model.stl": b"solid demo"}))
    r = hub.get("/project/proj1/abc123/model.stl", headers=OWNER)
    assert r.status_code == 200
    assert r.content == b"solid demo"
    # A model format, not something the browser should try to render inline.
    assert r.headers["Content-Type"] == "model/stl"
    assert r.headers["X-Content-Type-Options"] == "nosniff"


# -- the files of a build: the token, or the key of that address --------------
#
# Everything but `.json` and `.png` leaves only to an account with a role or to
# `?files=<key>`, the key derived for the one address asked for. The page and
# its pictures stay open: a link must show the model without a secret.
PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 32
CLOSED = ("lid.step", "lid.stl", "lid.3mf", "assembled.stl")


def _shipping(marker="a"):
    """A build whose part exports all three formats, plus the view's mesh and
    picture — every kind of file a real build hands out."""
    return good_build(
        marker,
        parts={"lid": {"kind": "printable",
                       "files": {"step": "lid.step", "stl": "lid.stl",
                                 "3mf": "lid.3mf"}}},
        views=[{"id": "assembled", "name": "assembled",
                "file": "assembled.json", "parts": ["lid"],
                "overview": "assembled.stl",
                "preview": "assembled_preview.png"}],
        view_keys=("lid",),
        extra_files={"lid.step": b"ISO-10303-21;", "lid.3mf": b"PK 3mf",
                     "assembled.stl": b"solid all",
                     "assembled_preview.png": PNG})


def _key(hub, build, pid="proj1"):
    return hub.files_key(pid, build)


def test_the_files_are_refused_without_the_token_or_a_key(hub):
    hub.publish("proj1", "abc123", _shipping())
    for path in ([f"/project/proj1/abc123/{name}" for name in CLOSED]
                 + ["/project/proj1/latest/lid.stl"]):
        r = hub.get(path)
        assert r.status_code == 403, path
        assert r.json() == {
            "error": "this link does not include the files of this build"}, path
        # 401 is left to a password proxy in front of the hub.
        assert "WWW-Authenticate" not in r.headers, path


def test_what_the_page_draws_and_shows_needs_neither(hub):
    # Without meta.json and the view the browser draws nothing, and the front
    # page shows the pictures through `<img>`, which carries no token.
    hub.publish("proj1", "abc123", _shipping())
    for name in ("meta.json", "assembled.json", "assembled_preview.png"):
        assert hub.get(f"/project/proj1/abc123/{name}").status_code == 200, name


def test_a_key_opens_the_files_of_its_own_address(hub):
    hub.publish("proj1", "abc123", _shipping())
    for name in CLOSED:
        r = hub.get(f"/project/proj1/abc123/{name}?files={_key(hub, 'abc123')}")
        assert r.status_code == 200, name
        # The answer depends on what was presented, so no shared cache may
        # keep it for somebody who presented nothing.
        assert r.headers["Cache-Control"] == IMMUTABLE_PRIVATE, name
    r = hub.get(f"/project/proj1/latest/lid.stl?files={_key(hub, 'latest')}")
    assert r.status_code == 200
    assert r.headers["Cache-Control"] == "no-cache"


def test_a_key_opens_no_other_address(hub):
    hub.publish("proj1", "aaa111", _shipping("first"))
    hub.publish("proj1", "bbb222", _shipping("second"))
    for path, key in (("/project/proj1/bbb222/lid.stl", _key(hub, "aaa111")),
                      ("/project/proj1/latest/lid.stl", _key(hub, "bbb222")),
                      ("/project/proj1/bbb222/lid.stl", _key(hub, "latest")),
                      ("/project/proj1/bbb222/lid.stl", "0" * 32)):
        assert hub.get(f"{path}?files={key}").status_code == 403, (path, key)


def test_the_owner_is_handed_every_key_and_the_volume_none(hub):
    """`files_keys` and `share_keys` ride on the answer to an account with a
    role and are never written: a key is derived from the secret and does not
    belong on the volume."""
    hub.publish("proj1", "aaa111", _shipping("first"))
    hub.publish("proj1", "bbb222", _shipping("second"))
    keys = hub.builds("proj1").json()["files_keys"]
    # A commit fills the local slot with itself, so `dev` is offered too.
    assert set(keys) == {"latest", "dev", "aaa111", "bbb222"}
    for build, key in keys.items():
        assert hub.get(f"/project/proj1/{build}/lid.stl?files={key}"
                       ).status_code == 200, build
    shared = hub.builds("proj1").json()["share_keys"]
    assert shared["aaa111"] == hub.files_key("proj1", "aaa111")
    assert set(shared) == set(keys)
    on_disk = json.loads(hub.store.builds_json_path("proj1").read_bytes())
    assert "files_keys" not in on_disk and "share_keys" not in on_disk


def test_a_picker_that_does_not_parse_goes_out_as_it_is(hub):
    """The keys are an addition to the file, not a condition of serving it:
    the owner keeps the list the hub has, byte for byte, and the log is the
    only place that says why the Share window offers no files."""
    hub.publish("proj1", "aaa111", _shipping("first"))
    hub.store.builds_json_path("proj1").write_bytes(b"{")
    said = []
    sink = logger.add(said.append, level="WARNING")
    try:
        response = hub.builds("proj1")
    finally:
        logger.remove(sink)
    assert response.status_code == 200
    assert response.content == b"{"
    assert [line for line in said
            if "proj1" in line and "download keys" in line]


def test_a_format_nobody_declared_open_is_closed(hub):
    # The list is of what is OPEN, so a later export format starts closed.
    hub.publish("proj1", "abc123", good_build(extra_files={"scene.obj": b"o x\n"}))
    assert hub.get("/project/proj1/abc123/scene.obj").status_code == 403
    assert hub.get("/project/proj1/abc123/scene.obj",
                   headers=OWNER).status_code == 200


def test_a_preview_is_served_as_a_picture_and_not_as_a_download(hub):
    """The build's PNGs are shown, not downloaded.

    Off the whitelist a preview would come back as `application/octet-stream` with
    `Content-Disposition: attachment`, so opening the picture to check that a part
    is not upside down on the bed would save a file instead. PNG is on the list
    because a browser cannot be made to execute anything with it, which the test
    below asserts about everything NOT on it.
    """
    png = b"\x89PNG\r\n\x1a\n" + b"\0" * 32
    hub.publish("proj1", "abc123", good_build(
        # `files` beside the picture because a printable that exports nothing
        # is a 422 (`render._catalogue`); `lid.stl` is a member `good_build`
        # already ships. What this test is about is the PICTURE, two lines down.
        parts={"lid": {"kind": "printable", "files": {"stl": "lid.stl"},
                       "preview": "assembled_preview.png"}},
        views=[{"id": "assembled", "name": "assembled",
                "file": "assembled.json", "parts": ["lid"]}],
        view_keys=("lid",),
        extra_files={"assembled_preview.png": png}))
    r = hub.get("/project/proj1/abc123/assembled_preview.png")
    assert r.status_code == 200
    assert r.content == png
    assert r.headers["Content-Type"] == "image/png"
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    # Shown in the tab it is opened in, not saved to disk.
    assert "Content-Disposition" not in r.headers


def test_a_declared_preview_survives_publication_without_becoming_a_button(hub):
    """A part's picture reaches the reader intact and its files stay untouched.

    A per-part picture is DECLARED, so a client is told it exists without
    assembling its URL from a part name and a suffix, and it carries no button (ten
    parts would be ten buttons, and the part is already on the page in 3D). The hub
    rewrites this document, so the split is asserted after a real publication.
    `preview` and `files` sit two lines apart in `_catalogue` and both go through
    `_check_declared_file`; only the key each is emitted under keeps a picture out
    of the download row.
    """
    png = b"\x89PNG\r\n\x1a\n" + b"\0" * 32
    hub.publish("proj1", "abc123", good_build(
        parts={"base": {"kind": "printable", "preview": "base_preview.png",
                        "files": {"stl": "base.stl"}}},
        views=[{"id": "assembled", "name": "assembled",
                "file": "assembled.json", "parts": ["base"]}],
        view_keys=("base",),
        extra_files={"base_preview.png": png, "base.stl": b"solid base"}))
    meta = hub.get("/project/proj1/abc123/meta.json").json()
    record = meta["parts"]["base"]
    assert record["preview"] == "base_preview.png"
    assert "base_preview.png" not in record["files"].values()
    assert "base_preview.png" not in [v["file"] for v in meta["views"]]

    r = hub.get("/project/proj1/abc123/base_preview.png")
    assert r.status_code == 200
    assert r.content == png
    assert r.headers["Content-Type"] == "image/png"


def _csp_sources(policy: str, directive: str) -> list[str]:
    """The source list that actually applies to `directive`, per CSP fallback.

    Parsed rather than string-compared on purpose: what matters about this header
    is what a browser would DO with it, and a test pinned to one exact spelling
    both breaks on a harmless reordering and passes on a rewrite that quietly
    drops a scheme.
    """
    parsed = {}
    for chunk in policy.split(";"):
        parts = chunk.split()
        if parts:
            parsed.setdefault(parts[0].lower(), parts[1:])
    return parsed.get(directive, parsed.get("default-src", []))


def test_html_pages_carry_a_content_security_policy(hub):
    # The pages build their DOM with textContent; the CSP is the backstop that
    # keeps an injected inline <script> from running if that ever slips.
    hub.publish("proj1", "abc123", good_build())
    for path in ("/", "/project/proj1/abc123/"):
        r = hub.get(path)
        policy = r.headers["Content-Security-Policy"]
        assert "'self'" in _csp_sources(policy, "default-src"), path
        assert r.headers["X-Content-Type-Options"] == "nosniff", path


def test_the_policy_allows_data_uri_images(hub):
    # SPEC 2.2/7.4: the vendored viewer css carries its entire toolbar as 74
    # `--tcv-icon-*: url("data:image/svg+xml,...")` properties, and `'self'` does
    # NOT cover the data: scheme. A policy without it blanks every toolbar button
    # in production while every test that only asserts "a CSP is present" stays
    # green, so the assertion is about what the policy PERMITS, not how it reads.
    hub.publish("proj1", "abc123", good_build())
    css = (STATIC_DIR / "_v" / "three-cad-viewer.css").read_text(encoding="utf-8")
    assert 'url("data:image/svg+xml' in css, "premise of this test is gone"
    for path in ("/", "/project/proj1/abc123/"):
        policy = hub.get(path).headers["Content-Security-Policy"]
        assert "data:" in _csp_sources(policy, "img-src"), policy
        # ...and the loophole is images only. Scripts stay on 'self': the build
        # page renders push-controlled strings, so a data:/inline escape hatch
        # here would hand every project a same-origin XSS on a permanent URL.
        scripts = _csp_sources(policy, "script-src")
        for forbidden in ("data:", "'unsafe-inline'", "'unsafe-eval'", "*"):
            assert forbidden not in scripts, policy


def test_the_policy_allows_inline_style_attributes(hub):
    # The half of the CSP defect that hides: the page still renders. The vendored
    # viewer lays its tab bar out with `style="flex: 1"` ATTRIBUTES, and a policy
    # without 'unsafe-inline' for styles makes the browser ignore them: the tabs
    # collapse from 59px to 13px and read "T." "C" "M..." instead of "Tree"
    # "Clip" "Material".
    #
    # Asserted against the vendored bundle so the premise cannot rot silently: if
    # a future version stops laying out with inline attributes, this test says so.
    # The bundle builds that markup inside a JS string, so the quotes arrive
    # ESCAPED (`style=\"flex: 1\"`); the plain form would find nothing.
    bundle = (STATIC_DIR / "_v" / "three-cad-viewer.esm.js").read_text(
        encoding="utf-8", errors="replace")
    lays_out_inline = any(
        marker in bundle
        for marker in ('style=\\"flex', "style=\\'flex", 'style="flex', "style='flex")
    )
    assert lays_out_inline, (
        "the vendored viewer no longer lays out with inline style attributes; "
        "drop 'unsafe-inline' from style-src instead of keeping it out of habit")
    hub.publish("proj1", "abc123", good_build())
    for path in ("/", "/project/proj1/abc123/"):
        policy = hub.get(path).headers["Content-Security-Policy"]
        assert "'unsafe-inline'" in _csp_sources(policy, "style-src"), policy
        # Styles only. This must never leak into scripts, which the assertion
        # above already guards for img-src and guards here again by directive.
        assert "'unsafe-inline'" not in _csp_sources(policy, "script-src"), policy


def test_the_policy_allows_what_the_kicad_viewer_builds_itself(hub):
    # SPEC 7.4: the vendored KiCad viewer draws its panel icons from an SVG
    # sprite it turns into a `blob:` URL, and triangulates with a WebAssembly
    # module embedded in its own file. Without `blob:` the icons are blank,
    # without 'wasm-unsafe-eval' it falls back to JS — the page still works, so
    # only an assertion on what the policy PERMITS notices. Both premises are
    # read off the bundle, so a viewer that stops needing them says so here.
    bundle = (STATIC_DIR / "_v" / "ecad-viewer.js").read_text(
        encoding="utf-8", errors="replace")
    assert 'type:"image/svg+xml"' in bundle and "createObjectURL" in bundle, (
        "the KiCad viewer no longer builds a blob: sprite; drop blob: from img-src")
    assert "WebAssembly.instantiate" in bundle, (
        "the KiCad viewer no longer compiles WebAssembly; drop 'wasm-unsafe-eval'")
    hub.publish("proj1", "abc123", good_build())
    for path in ("/", "/project/proj1/abc123/"):
        policy = hub.get(path).headers["Content-Security-Policy"]
        assert "blob:" in _csp_sources(policy, "img-src"), policy
        # WebAssembly compilation and nothing more: the scripts themselves still
        # come from this origin only.
        assert sorted(_csp_sources(policy, "script-src")) == sorted(
            ["'self'", "'wasm-unsafe-eval'"]), policy


def test_the_policy_lets_the_files_window_frame_a_pdf(hub):
    # SPEC 7.4: the Files window (ui/src/files.jsx) shows a PDF of the revision in a
    # frame from a `blob:` address it makes of the fetched bytes, which `'self'` does
    # not cover; the documents' frames come from this origin, so `'self'` stays.
    hub.publish("proj1", "abc123", good_build())
    for path in ("/", "/project/proj1/abc123/"):
        policy = hub.get(path).headers["Content-Security-Policy"]
        frames = _csp_sources(policy, "frame-src")
        assert "'self'" in frames and "blob:" in frames, policy


def test_the_index_page_has_no_inline_script(hub):
    # An inline script would be blocked by our own CSP, i.e. a blank index page.
    # The front page is drawn by the React bundle now, exactly like the build
    # page; which file it must be is checked in tests/test_ui_bundle.py, so all
    # this asks is that the page reaches for a script FILE rather than carrying
    # one.
    r = hub.get("/")
    assert re.search(r'<script[^>]*\bsrc="/_v/[^"]+"', r.text), r.text
    assert "<script type=\"module\">" not in r.text


# -- the theme, which the server decides ---------------------------------------
#
# The whole interface is painted from `data-theme` on `<html>`, and that
# attribute has to be right in the FIRST BYTE the browser parses: everything the
# bundle draws is an inline style, so the only thing that can repaint it is a
# `var()` resolved against an ancestor, and an ancestor stamped after the
# document arrives is a page that flashes the other theme first. An inline
# pre-paint script is refused by our own CSP and the resolver at /project/<pid>/
# runs no bundle, so the reader's answer travels on a cookie and the hub stamps
# it. What follows is that path, end to end, on all three pages.

# Every HTML document this hub serves, and the whole list: a page added without a
# theme is a page that comes up light while the rest of the site is dark.
def _pages(hub):
    hub.publish("proj1", "abc123", good_build())
    return ["/", "/project/proj1/", "/project/proj1/abc123/"]


def _theme_of(text):
    """The theme on the document's `<html>` element, and only there.

    READ OFF THE OPENING TAG rather than found anywhere in the file, for the same
    reason the server writes it there: `templates/build.html` quotes the
    library's own `[data-theme="light"]` selector in a comment while explaining
    the order of its stylesheets, so a check that searched the document would
    have two answers and would report whichever came first.
    """
    tags = re.findall(r"<html\b[^>]*>", text)
    assert len(tags) == 1, f"expected one <html> element, found {tags}"
    found = re.findall(r'data-theme="([^"]*)"', tags[0])
    assert len(found) == 1, f"expected one data-theme on <html>, found {found}"
    return found[0]


def test_a_page_with_no_cookie_comes_up_light(hub):
    for path in _pages(hub):
        r = hub.get(path)
        assert r.status_code == 200, path
        assert _theme_of(r.text) == "light", path


def test_the_cookie_decides_the_theme_of_every_page(hub):
    # The cookie is `Path=/`, so one answer covers the front page, the resolver
    # and a build page under /project/<pid>/<commit>/ — which is the whole point
    # of it not being keyed by project.
    for path in _pages(hub):
        r = hub.get(path, headers={"Cookie": "hammerola.theme=dark"})
        assert r.status_code == 200, path
        assert _theme_of(r.text) == "dark", path


def test_an_unrecognised_theme_is_answered_with_light(hub):
    # The header carries whatever any version of this site ever wrote, whatever
    # else is set on this host, and whatever was typed into a browser's cookie
    # inspector. An answer nobody recognises is not an answer, and the page opens
    # the way a first visit does — the same reading `readTheme` gives in
    # ui/src/store.js.
    for value in ("midnight", "", "DARK", "dark%20", "[dark]"):
        r = hub.get("/", headers={"Cookie": f"hammerola.theme={value}"})
        assert _theme_of(r.text) == "light", value


def test_other_cookies_on_the_host_do_not_disturb_it(hub):
    # A jar is a shared namespace and the hub is not the only thing that can set
    # one on this host. The parse is ours rather than `http.cookies` for exactly
    # this: SimpleCookie drops the rest of the header when it meets a pair it
    # cannot read, so one odd cookie belonging to something else would silently
    # take ours with it.
    jar = ('sessionid=abc; not_hammerola.theme=light; hammerola.theme=dark; '
           'broken; equals=in=value')
    assert _theme_of(hub.get("/", headers={"Cookie": jar}).text) == "dark"


def test_every_page_says_it_varies_on_the_cookie(hub):
    # The same URL answers with two different documents, so a cache that stored
    # one of them and handed it to the next reader would be serving somebody
    # else's theme. `no-cache` is not enough on its own: it permits STORING and
    # revalidating, and it is the stored copy this header is about.
    for path in _pages(hub):
        r = hub.get(path)
        assert r.headers.get("Vary") == "Cookie", path
        assert r.headers["Cache-Control"] == "no-cache", path


def test_the_theme_survives_a_head_request(hub):
    # HEAD answers the headers of the GET it stands for, and a cache keys on
    # those. Nothing here may depend on a body being written.
    hub.publish("proj1", "abc123", good_build())
    r = hub.request("HEAD", "/", headers={"Cookie": "hammerola.theme=dark"})
    assert r.status_code == 200
    assert r.headers["Vary"] == "Cookie"
    assert r.content == b""


def test_every_template_carries_the_stamp_the_server_replaces():
    """The substitution has to have something to land on, in every template.

    `render._template` swaps the DEFAULT attribute for the reader's, which keeps
    each file a working light page on its own — and makes a template that lost
    the attribute silently un-themeable: every reply would be light, with the
    cookie stored, sent and read correctly. Exactly once, because a second one is
    an attribute somewhere other than `<html>` that the swap would not reach.
    """
    from src import render

    for name in ("index.html", "build.html", "pointer.html"):
        text = (render.TEMPLATES_DIR / name).read_text(encoding="utf-8")
        # On the root element, which is where the swap looks and the only
        # ancestor that exists before the first byte of the body is parsed: a
        # `var()` anywhere on the page resolves against this and nothing else.
        assert _theme_of(text) == render.DEFAULT_THEME, name
        assert render.HTML_TAG.search(text).group(0).count(
            render.DEFAULT_STAMP) == 1, name
        # AND THE TAG IS THE FIRST ONE IN THE FILE, which is what `count=1`
        # depends on. These templates carry long comments, and a comment that
        # writes the opening tag in prose would be matched instead — the swap
        # would find no attribute there, do nothing, and every reply would be
        # light with the cookie stored, sent and read perfectly correctly.
        assert text.count("<html") == 1, (
            f"{name} writes `<html` more than once. The theme is stamped on the "
            f"FIRST match, so a second one — in prose, in a comment — silently "
            f"takes the stamp and the page stops being themeable")


def test_the_cookie_reader_answers_one_of_the_two_themes(hub):
    """The unit under the route, at the values a header can actually hold."""
    from src.render import DEFAULT_THEME, THEMES, cookie_theme

    assert cookie_theme("") == DEFAULT_THEME
    assert cookie_theme(None) == DEFAULT_THEME
    assert cookie_theme("hammerola.theme=dark") == "dark"
    assert cookie_theme("  hammerola.theme = dark  ") == "dark"
    assert cookie_theme("a=1;hammerola.theme=dark;b=2") == "dark"
    assert cookie_theme("hammerola.theme") == DEFAULT_THEME
    assert cookie_theme("hammerola.themex=dark") == DEFAULT_THEME
    for header in ("hammerola.theme=<script>", "hammerola.theme=" + "x" * 5000):
        assert cookie_theme(header) in THEMES


def test_a_page_asked_for_a_theme_that_does_not_exist_is_still_a_page():
    """The three page functions are public, annotated `str`, and take the theme
    straight through to a `maxsize=None` cache.

    Today every caller gets it from `cookie_theme` (only `light` or `dark`), but
    the functions themselves must not emit `data-theme="midnight"` or grow a cache
    key per distinct string somebody passes.
    """
    from src import render

    before = render._template.cache_info().currsize
    for junk in ("midnight", "", "Dark", "light dark"):
        page = render.index_page_html(junk)
        assert f'data-theme="{render.DEFAULT_THEME}"' in page, junk
        # The attribute, not the bare string: `""` is a substring of every
        # document ever written, and the question here is what was STAMPED.
        assert f'data-theme="{junk}"' not in page, junk
    # One key per (template, THEME) and no more, however many were asked for.
    assert render._template.cache_info().currsize <= before + len(render.THEMES)


def test_head_returns_headers_without_a_body(hub):
    hub.publish("proj1", "abc123", good_build())
    r = hub.request("HEAD", "/project/proj1/abc123/meta.json")
    assert r.status_code == 200
    assert r.headers["Cache-Control"] == IMMUTABLE
    assert int(r.headers["Content-Length"]) > 0
    assert r.content == b""


# -- what must not be reachable ---------------------------------------------
def test_the_payload_digest_file_is_not_served(hub):
    # It is what distinguishes a retry from a collision. Exposing it hands an
    # attacker the value they would need to forge an identical-content claim.
    hub.publish("proj1", "abc123", good_build())
    assert (hub.project_dir("proj1") / "abc123" / ".payload.sha256").is_file()
    assert hub.get("/project/proj1/abc123/.payload.sha256").status_code == 404


def test_a_directory_in_a_build_is_refused_without_leaking_a_descriptor(hub):
    """A directory in a build is refused without leaking a descriptor.

    The 404 is correct either way, so only the descriptor count can show this.
    `os.fdopen(os.open(...))` leaks: `os.open` SUCCEEDS on a directory, `os.fdopen`
    raises `IsADirectoryError` without closing the descriptor, and an
    `except OSError` turns that into the same 404, one descriptor lost per request
    on a public route, until `accept()` stops taking connections.

    Reachable because a model writes its own output directory (`os.makedirs` in
    `model.py`), publication moves it whole, and nothing prunes what was never
    declared (`store._hash_output`), so the directory lands at a permanent public
    URL.

    The hub runs in this process; the delta is measured rather than compared to
    zero because httpx opens and closes sockets of its own. `/dev/fd` carries no
    `skipif`: it exists on macOS and in the `python:3.11-slim` container CI uses
    (a symlink to `/proc/self/fd`), and a platform without it should fail loudly,
    since a skip is how a leak check stops checking.
    """
    hub.publish("proj1", "abc123", good_build())
    os.mkdir(hub.project_dir("proj1") / "abc123" / "subdir.json")
    requests = 50
    before = len(os.listdir("/dev/fd"))
    for _ in range(requests):
        assert hub.get("/project/proj1/abc123/subdir.json").status_code == 404
    grew = len(os.listdir("/dev/fd")) - before
    # A leak is exactly one per request; connection churn is a handful either
    # way. Anything at or above a fifth of the run is the defect back.
    assert grew < requests // 5, (
        f"{grew} descriptors left open across {requests} requests for a "
        f"directory — the open is leaking one per refusal")


def test_encoded_traversal_in_the_url_is_refused(hub):
    hub.publish("proj1", "abc123", good_build())
    # %2e%2e decodes to `..`. Decoding happens before validation precisely so that
    # this is seen and rejected rather than passed through as an opaque segment.
    for path in ("/project/proj1/abc123/%2e%2e%2fmeta.json",
                 "/project/proj1/%2e%2e/%2e%2e/index.json",
                 "/_v/%2e%2e%2f%2e%2e%2fmain.py"):
        assert hub.get(path).status_code == 404, path


def test_traversal_out_of_the_assets_directory_is_refused(hub):
    for path in ("/_v/../../main.py", "/_v/../templates/build.html"):
        assert hub.get(path).status_code == 404, path


def test_unknown_paths_are_404(hub):
    for path in ("/nope", "/project", "/project/proj1/abc123/missing.json",
                 "/api/v1/publish",
                 # THE PROJECT'S OWN BOOKKEEPING, which lives in the project
                 # directory beside the builds and is not a build: the renamed
                 # title and the pointer at the draft's last job. `SAFE_ID`
                 # forbids a dot in a build id and `builds.json` is the single
                 # named exception, so neither is reachable — but that is a
                 # sentence in a docstring until something asks for them.
                 "/project/proj1/title.json", "/project/proj1/draft.json"):
        assert hub.get(path).status_code == 404, path


def test_index_json_lists_projects_after_pushes(hub):
    hub.publish("proj1", "abc123", good_build())
    hub.publish("proj2", "def456", good_build())
    cards = hub.index().json()
    assert {c["pid"] for c in cards} == {"proj1", "proj2"}
    for card in cards:
        # Everything the index page renders must be present, or the card shows
        # "undefined" and nothing in the console says why.
        assert set(card) >= {"pid", "project", "title", "commit", "built",
                             "first_built", "dev", "printables", "views",
                             "mb"}


def test_a_card_counts_the_printed_parts_and_not_the_bought_ones(hub):
    """`printables`, and the two numbers it is deliberately NOT.

    Not `len(meta["parts"])`, which counts bought screws and scenery: the
    catalogue below holds one printed part, one piece of hardware and one mock,
    and "3 parts" would promise a print job that does not exist. Not the busiest
    VIEW's part count either: the two views below show different subsets, so that
    would say 2.
    """
    hub.publish("proj1", "abc123", good_build(
        # The printable owns an export because every printable does — the
        # count under test is of RECORDS by kind, and `lid.stl` is a member
        # `good_build` already ships.
        parts={"lid": {"kind": "printable", "files": {"stl": "lid.stl"}},
               "screw": {"kind": "hardware"},
               "hand": {"kind": "mock"}},
        views=[{"id": "assembled", "name": "assembled",
                "file": "assembled.json", "parts": ["lid", "screw", "hand"]},
               {"id": "print", "name": "as printed",
                "file": "print.json", "parts": ["lid"]}],
        view_keys=("lid", "screw", "hand"),
        # Two files, because the two views show different subsets and a view's
        # `parts` must be exactly what its file shows. That is also what a build
        # writes: `export_views` tessellates each view and names the field off
        # the nodes it wrote.
        extra_files={"print.json": view_bytes(keys=("lid",))}))
    card = {c["pid"]: c for c in hub.index().json()}["proj1"]
    assert card["printables"] == 1
    assert card["views"] == 2


def test_a_card_says_whether_the_project_has_uncommitted_work(hub):
    """`dev` on the card: work in the slot that no commit published.

    The front page shows a chip from this, and that chip is all it may say about
    the local slot: the card still describes the newest COMMIT (SPEC 7.6). It is
    not "the slot exists": a commit fills the slot with itself, so proj1 below has
    a slot holding its own revision and carries no chip.
    """
    hub.publish("proj1", "abc123", good_build())
    hub.publish("proj2", "def456", good_build())
    hub.publish_dev("proj2", good_build(marker="b"))

    cards = {c["pid"]: c for c in hub.index().json()}
    assert (hub.project_dir("proj1") / "dev" / "meta.json").is_file()
    assert cards["proj1"]["dev"] is False
    assert cards["proj2"]["dev"] is True
    # The slot is not a build: it moves neither the commit on the card nor the
    # timestamp, or the front page would start describing somebody's laptop.
    assert cards["proj2"]["commit"] == "def456"


def test_a_card_carries_the_oldest_build_as_well_as_the_newest(hub):
    """`first_built` — as close to "since when" as this hub can honestly get.

    Nothing records when a project was created (`hammerola create` mints an id in
    the author's own directory), so the card carries the earliest build it holds
    and the page labels it "first built" rather than "created". It is stable
    because there is no retention: builds are never swept (SPEC 5.3), so the
    oldest one stays the oldest.
    """
    # Two builds, deliberately published newest-first, so that a card reading
    # "the first one I saw" instead of "the oldest one there is" fails here.
    hub.publish("proj2", "newer", good_build(extra_files={
        "meta.json": meta_bytes(built="2026-08-21T04:16:00Z")}))
    hub.publish("proj2", "older", good_build(extra_files={
        "meta.json": meta_bytes(built="2024-01-02T03:04:00Z")}))

    card = {c["pid"]: c for c in hub.index().json()}["proj2"]
    assert card["commit"] == "newer"
    assert card["built"] == "2026-08-21T04:16:00Z"
    assert card["first_built"] == "2024-01-02T03:04:00Z"


def test_a_single_build_is_its_own_first(hub):
    # The ordinary case, and the one where the two fields agreeing is right
    # rather than a bug: one build is both the newest and the oldest.
    hub.publish("proj1", "abc123", good_build())
    card = hub.index().json()[0]
    assert card["first_built"] == card["built"]


def test_served_meta_matches_the_file_on_disk(hub):
    hub.publish("proj1", "abc123", good_build())
    on_disk = json.loads(
        (hub.project_dir("proj1") / "abc123" / "meta.json").read_text())
    assert hub.get("/project/proj1/abc123/meta.json").json() == on_disk
