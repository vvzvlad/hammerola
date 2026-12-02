"""HTTP surface: the git server, the pre-receive hook's answer and the site.

Standard library only — `ThreadingHTTPServer` over `BaseHTTPRequestHandler`. What
this service does is take a push and then serve files off disk, and neither half
is made simpler by a framework.

Routing (SPEC 3, 7.4):

    GET  /health                              liveness for the compose healthcheck
    GET  /                                    the front page shell, from templates/
    GET  /index.json                          what is on this hub      account
    GET  /_v/<file>                           shared viewer bundle, one per site
    GET  /start                               how to start: three paths, two
                                              versions, and whether this hub
                                              is empty
    GET  /start/skill.tar.gz                  the agent instructions, as the
                                              directory they are read from
    GET  /start/hammerola                     the client, as one file
    GET  /start/template.tar.gz               a model directory that builds
    GET  /favicon.ico                         the site icon, as SVG bytes; the
                                              HUB_LOGO file when one is set
    GET  /logo                                the operator's HUB_LOGO file; 404
                                              when none is set
    GET  /project/<pid>/                      picks the pointer this reader last
                                              opened (SPEC 9) of the default
                                              variant; the URL without the
                                              slash 302s to this one; every
                                              address under /project/<pid>/
                                              is a 404 to a reader with no
                                              role while the project's guest
                                              view is off, but the two
                                              `builds.json`, the files of a
                                              comparison (an account first,
                                              403 without one) and a closed
                                              file with the key of its address
    GET  /project/<pid>/builds.json           the default variant's build
                                              picker, and the key to each
                                              build's files            read
    GET  /project/<pid>/variants.json         the project's variants — its
                                              branches — the default first,
                                              each with its label
    GET  /project/<pid>/latest/<file>         newest build of a commit, no-cache
    GET  /project/<pid>/dev/<file>            the local slot, no-cache
    GET  /project/<pid>/v/<variant>/builds.json
                                              another variant's picker  read
    GET  /project/<pid>/v/<variant>/latest/<file>
                                              that variant's `latest`, no-cache
    GET  /project/<pid>/v/<variant>/dev/<file>
                                              and its local slot, no-cache;
                                              the default variant has its own
                                              addresses above and none here
    GET  /project/<pid>/<commit>/<file>       one build's files, immutable forever;
                                              of these three, every file but
                                              `.json` and a document's own
                                              types (the STEP, STL, 3MF)
                                              read or ?files=<key>;
                                              `<file>` may be a path, since a
                                              document keeps its place in the
                                              tree (`docs/cut-list.md`)
    GET  /project/<pid>/<commit>/             the page shell, from the template;
                                              `latest/` and `dev/` answer the
                                              same, and a URL without the slash
                                              302s to the one with it
    GET  /project/<pid>/<a>/compare/<b>/      the comparison page, always no-cache
    GET  /project/<pid>/<a>/compare/<b>/<name>?v=<view>
                                              scene.json and report.json of one
                                              computed comparison      read
    POST /api/v1/compare/<pid>/<old>/<new>    measure two revisions
                                              against each other, 202 +
                                              a job whose LOG is the
                                              report                   read
    POST /api/v1/compare/<pid>/<old>/<new>/<view>
                                              the same, and the job also
                                              builds the scene of that view
                                              for the page above       read
    POST /api/v1/snapshot/<pid>/<build>       picture one build from an
                                              angle, `<build>` a revision,
                                              `latest` or `dev`; 202 + a
                                              job, its picture below   read
    POST /api/v1/snapshot/<pid>/v/<variant>/<pointer>
                                              the same, of another
                                              variant's `latest` or `dev`
                                                                       read
    POST /api/v1/measure/<pid>/<build>        how near two of its parts
                                              come, 202 + a job whose LOG
                                              is the answer            read
    POST /api/v1/measure/<pid>/v/<variant>/<pointer>
                                              the same, of another
                                              variant's pointer        read
    GET  /api/v1/jobs/<id>                    how that build is going  read
    GET  /api/v1/jobs/<id>/log                what the build printed   read
    GET  /api/v1/jobs/<id>/snapshot.png       what a snapshot job drew read
    GET  /api/v1/logs/<pid>/<revision>        what the build of that
                                              revision printed         read
    GET  /api/v1/source/<pid>/<build>         the files of the project
                                              directory that build was
                                              made from, `<build>` as a
                                              snapshot's; ?path=<file>
                                              hands one over           read
    GET  /api/v1/source/<pid>/v/<variant>/<pointer>
                                              the same, of another
                                              variant's pointer        read
    POST /api/v1/source/<pid>/blob            the body, one file's bytes,
                                              into the project's
                                              repository: its sha      write
    POST /api/v1/source/<pid>/commit          the changes made to the
                                              files, as one commit on a
                                              variant's branch, built in
                                              the background: 202 + a
                                              job                      write

    POST   /api/v1/projects/<pid>/title       rename the project       write
    POST   /api/v1/projects/<pid>/names       rename the project, a
                                              variant, a view or a
                                              document by a commit to
                                              project.json, published
                                              as a revision            write
    DELETE /api/v1/projects/<pid>             remove it entirely       write

    GET  /git/<pid>.git/info/refs?service=<service>
                                              the refs, for one of the
                                              two services below       read, write
    POST /git/<pid>.git/git-upload-pack       clone and fetch          read
    POST /git/<pid>.git/git-receive-pack      push: a version or a
                                              draft                    write
    POST /internal/pre-receive                the hook of that push asking
                                              whether it may go in     the hook's
                                                                       secret
    POST /internal/post-receive               the hook telling the hub which
                                              refs git has written     the hook's
                                                                       secret

    POST /api/v1/comments/<pid>/<commit>      leave a comment          write
    POST /api/v1/comments/<pid>/v/<variant>/dev
                                              one on another variant's
                                              draft                    write
    GET  /api/v1/comments                     the queue                account
    GET  /api/v1/comments/<id>                one comment              read
    GET  /api/v1/comments/<id>/photo          its photo                read
    GET  /api/v1/comments/<id>/shot           its rendered frame       read
    POST /api/v1/comments/<id>/resolve        mark it handled          write

    GET    /api/v1/proposals/<pid>            the project's proposal   read
    POST   /api/v1/proposals/<pid>            store it, replacing
                                              whatever was there       write
    DELETE /api/v1/proposals/<pid>            put it away              write

    POST /api/v1/login                        sign in with a login and a
                                              password: a session; a
                                              one-time password comes with
                                              the new one            nothing
    POST /api/v1/logout                       end this browser sign-in and
                                              clear its cookie       account
    GET  /auth/google                         to Google's consent page; 404
                                              on a hub without Google  nothing
    GET  /auth/google/callback                Google's answer: back to the
                                              page with a session or a
                                              reason                   nothing
    GET  /api/v1/me                           who this is, and the
                                              personal token           account
    POST /api/v1/me/password                  change the password      account
    POST /api/v1/me/token                     issue a new personal token
                                              in place of the old      account
    GET  /api/v1/accounts                     every account and its roles
                                                                       admin
    POST /api/v1/accounts                     make an account: its
                                              one-time password        admin
    POST /api/v1/accounts/<login>/password    reset the password       admin
    DELETE /api/v1/accounts/<login>           remove the account       admin
    GET  /api/v1/projects/<pid>/members       who may do what here     write
    POST /api/v1/projects/<pid>/members/<login>
                                              give a role, or change
                                              it                       write
    DELETE /api/v1/projects/<pid>/members/<login>
                                              take the role away       write
    POST /api/v1/projects/<pid>/guest         `{"on"}`: switch guest view
                                              of the project           write

ACCOUNTS guard every write and every private read (SPEC 7.5). An account is a
login with a password and a personal token, kept in `data/accounts.db`
(`src/accounts.py`); its role on a project is `read` (clone and look) or
`write` (push, comment, rename, remove, hand out roles), and the hub's admin,
the account `HUB_ADMIN` names, may do everything and alone starts projects and
makes accounts. A request is an account when `TOKEN_HEADER` holds a personal
token or a browser sign-in; under `/git/` plain git's `Authorization: Basic`
does, its password being the personal token. The last column above names what
a route needs. On every closed route the order is the same: an account (403),
the project, the role on it (404 when there is none, as for a project that is
not there; 403 when `read` is not enough).

The line is not "pages public, API private". While the project's GUEST VIEW is
on (a row in `guests`, switched by `write` and the admin) a BUILD can be LOOKED
AT by anybody holding its address: its page, meta.json, the views and the
pictures, anonymous and cached for a year, because a shared link must work
without a secret, and so are the documents it lists, which are what its link with
`?d=` shows — whatever their extension, since a document may be a file the
page hands over rather than draws. Its other FILES — the ones this build does
not list as a document and whose extension is outside `OPEN_SUFFIXES`, so the
STEP, STL and 3MF — leave only to an account with a role on the project or to
a link carrying a key of that address (`files_key`): the Share window's, or a
member's own, which the hub stops honouring the moment the role is taken away.
THE ENUMERATION is not public at all: `/index.json` (what is on this hub, as
far as the account has a role) and `builds.json` (every revision of a variant,
and whether a draft exists) need an account. A link gets you that build, and
its files only if it says so; nothing gets you the list. The list of a
project's variants is the exception the owner chose (SPEC §4): `variants.json`
is open to anybody holding a link to a project with guest view on, so a reader
without an account switches variants as the owner does. With guest view off
every address of the project answers 404 to a reader with no role, the page
addresses with the hub's front page, except the two `builds.json` and the files
of a comparison, which ask for an account first (403 without one), and a closed
file with the key of its address (above), which still leaves; a revision's files
then go out `private`.

A browser carries its sign-in in the `hammerola_session` cookie as well as in
`TOKEN_HEADER`, because a link and the loads of a page cannot carry a header.
Every answer to a request whose account came from a session in the header sets
it (`_identify`); it is read only without the header, on GET and HEAD, and
never under `/git/`, so a page of another site cannot write as the browser.

`/start` is the one exception, at the width of two booleans: it is read
before login and says whether the hub is empty, so the sign-in page
(`ui/src/HammerolaEntry.jsx`) can offer first-run instructions, and whether it
takes a Google sign-in, so the page can offer the link. It must never grow a
number, a name or a date; see `src/onboarding.py`, which also names the
reader of each manifest field (`tests/test_onboarding.py` pins the set).
`Store.empty` is the only answer about the deployment given without an account.

Writing a comment needs `write` (SPEC 8A.1): the hub executes the code it is
sent, and an anonymous comment could become an agent's task to edit model.py.

The code of a revision opens to no key: it is the commit it was built from, in
the project's git repository, which `git http-backend` serves under `/git/`
behind a role (`src/githttp.py`), and `/api/v1/source/` file by file behind the
same.

The two project routes are the only ones that unmake something (SPEC 3.1):
`title` renames and nothing else, since no route ever changes an id; `DELETE`
removes the whole project, never one build, since that would break a permanent
URL.

A push is `git push`, and the hub publishes inside it. git receives the
objects and runs the pre-receive hook before it moves any ref; the hook posts
the ref updates to `/internal/pre-receive`, where `src/prereceive.py` checks
every ref, builds what is to be built in the ordinary queue (`src/jobs.py`) and
publishes it, streaming the build's log back as the hook's output. A failed
build refuses the push. Once git has written the refs, the post-receive hook
posts them to `/internal/post-receive`, where each branch whose `latest` is about
to move calls its project's `published(hub)`, when it has one
(`prereceive.run_after`); that can refuse nothing. Then the end of the request
recomputes `latest` from the branch (`githttp.end_of_request`).

Cache-Control is not a detail here, it is the load-bearing half of the URL scheme:
a commit directory is immutable by construction, so it gets a year; `latest` and
`dev` move, so they get none, and a weak ETag so that a revisit is a 304. `dev` is the only URL whose CONTENT is rewritten in
place (SPEC 7.6), and `no-cache` is precisely what makes that safe — which is why
it must never be able to fall through to the immutable branch.
"""

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import stat
import subprocess
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlencode

from loguru import logger

from hammerola import buildnames
# `proposals` as a module: it exports a `validate_payload` of its own, and so
# does `src.comments`.
from src import (githttp, googleauth, onboarding, prereceive, proposals,
                 render)
from src.accounts import (ACCOUNTS_FILE, GOOGLE_NO_ACCOUNT,
                          GOOGLE_OTHER_ACCOUNT, LOGIN_SET_PASSWORD,
                          LOGIN_TOO_SHORT, ROLE_ADMIN, ROLE_READ, ROLE_WRITE, ROLES,
                          AccountStore, LoginTaken,
                          announce_one_time_password, hub_secret,
                          normalize_login)
from src.comments import (PHOTO_KIND, SHOT_KIND, CommentError, CommentStore,
                          normalize_since, validate_payload)
from src.buildproc import INSPECT_MEASURE, INSPECT_SNAPSHOT
from src.jobs import (QUEUE_FULL_ERROR, QUEUE_FULL_RETRY_AFTER_SECONDS,
                      SNAPSHOT_NAME, STATE_FAILED, STOPPED_ERROR,
                      SUBMIT_ACCEPTED, SUBMIT_QUEUE_FULL, BuildQueue,
                      CompareTask, InspectTask, JobStore)
from src.mirror import Mirror, parse_credentials
from src.multipart import MultipartError, parse_multipart
from src.settings import build_environment
from src.store import (BUILD_META_FILE, COMPARE_FILES, DEV_LINK, JSON_TMP_PREFIX,
                       LATEST_LINK, MAIN_BRANCH, POINTER_NAMES, PROJECT_BUILDS_FILE, SITE_INDEX_FILE,
                       VARIANT_SEGMENT, VARIANTS_FILE, Store)

# SPEC 7.4. `immutable` tells a browser not to even revalidate on reload, which is
# only honest because a build directory can never change: republishing the same
# commit with different content is refused with a 409 rather than overwriting.
CACHE_IMMUTABLE = "public, max-age=31536000, immutable"
# The same year, only in the reader's own browser. The token travels in
# `TOKEN_HEADER`, not in `Authorization`, so RFC 9111 section 3.5 does not keep
# a shared cache off the request: a response with a lifetime and no `private`
# may be stored by a proxy and served to somebody who never presented the
# token. `private` is what keeps an answer behind an account out of one.
CACHE_IMMUTABLE_PRIVATE = "private, max-age=31536000, immutable"
CACHE_NONE = "no-cache"

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"

HTML_TYPE = "text/html; charset=utf-8"
OCTET_TYPE = "application/octet-stream"
# The two types the `/start` artefacts are served as. Markdown so the skill can
# be read in a browser as text — with `nosniff` on every reply, no browser
# renders it as a document — and gzip for the template, which is a tar.
MARKDOWN_TYPE = "text/markdown; charset=utf-8"
GZIP_TYPE = "application/gzip"

# The site icon, and the one asset with two URLs. The pages link it by its real
# name; `/favicon.ico` serves the same file for the clients that never parsed any
# HTML to find that link.
FAVICON_ASSET = "favicon.svg"

# The pages load everything from this origin, so the policy is strict. It is
# the backstop for the validation on the way in (`render._plain_text`,
# `render.check_view_file`), not a substitute: it stops script, not a <form> or
# an overlaid <a>.
#
# `img-src 'self' data: blob:`: the vendored viewer css carries its toolbar
# icons as `data:image/svg+xml` custom properties (SPEC 2.2), and the KiCad
# viewer (`/_v/ecad-viewer.js`) draws its panel icons from an SVG sprite it
# builds into a `blob:` URL; `'self'` covers neither scheme, and an SVG loaded
# as an image cannot run script.
#
# `script-src 'self' 'wasm-unsafe-eval'`: the KiCad viewer triangulates its
# polygons with a WebAssembly module embedded in its own file, and the Gerber
# renderer (`/_v/wasm_gerber_processor.js`) is a WebAssembly module fetched
# from beside it. The keyword allows compiling WebAssembly and nothing else —
# no `eval` of JS, no inline script, no source but this origin (SPEC 7.4).
#
# `style-src 'unsafe-inline'`: the viewer writes `style="flex: 1"` attributes at
# runtime with model-dependent values (no hash or nonce possible), and without
# it the tab bar collapses. Inline styles cannot execute code.
#
# `frame-src 'self' blob:`: the Files window (ui/src/files.jsx) shows a PDF of
# the revision in a frame from a `blob:` address it makes of the fetched bytes;
# `'self'` keeps the documents' frames, which come from this origin.
CSP_HTML = ("default-src 'self'; img-src 'self' data: blob:; "
            "script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; "
            "frame-src 'self' blob:")

# Extra headers on the three HTML pages: they are rendered in the theme the
# cookie asks for (`render.cookie_theme`), so one URL has two documents. The
# pages are `no-cache`, but a stored copy may still be revalidated.
PAGE_HEADERS = {"Vary": "Cookie"}

# Per-connection socket timeout, in seconds. See HubHandler.timeout below.
SOCKET_TIMEOUT = 30

# Ceiling on how long ONE request body may take to arrive, end to end.
#
# The socket timeout is rearmed by every packet, so a byte every 29 s would
# hold a thread forever (slowloris). A push has no size ceiling, so this is
# also what a big one has to beat: 300 s moves ~1 GB at ~27 Mbit/s sustained.
BODY_DEADLINE_SECONDS = 300

# Ceiling on the body of a resolve (one optional `note`, itself capped by
# `records.MAX_FIELD_CHARS`), so the endpoint is never handed a megabyte.
MAX_RESOLVE_BODY_BYTES = 8 * 1024

# The rename body: one JSON object with one short string (`render` refuses a
# title past MAX_TEXT).
MAX_TITLE_BODY_BYTES = 2 * 1024

# What `POST /api/v1/projects/<pid>/names` renames, each a key of project.json
# (`prereceive._rename`).
RENAMED_KINDS = ("project", "variant", "view", "document")

# A hook's call: the ref lines of one push, a few quarantine paths and the push
# options, as JSON.
MAX_HOOK_BODY_BYTES = 1024 * 1024

# The header the hook presents the secret in, made by this process at start
# and handed to git's environment only (`githttp.hook_environment`).
HOOK_SECRET_HEADER = "X-Hammerola-Hook-Secret"

# The header carrying a personal token or a browser sign-in. Its own, so
# `Authorization` stays free for a password proxy in front of the hub (Traefik
# basicAuth forwards its `Authorization: Basic` to the backend); the hub reads
# `Authorization` only under `/git/` and only when this header is absent, where
# plain git sends the token as the password.
TOKEN_HEADER = "X-Hammerola-Token"

# What a missing or wrong token is answered with. 403 and never 401, and with no
# `WWW-Authenticate`: a browser that gets a 401 without the proxy's Basic
# challenge drops the credentials it holds for that proxy and asks for them
# again, so a stale token in the interface would cost the reader the proxy's
# login. The one 401 is under `/git/` (`GIT_CHALLENGE`), which a browser's
# fetch never reaches and where git asks for a password only after one.
TOKEN_REFUSED_STATUS = 403
GIT_CHALLENGE = 'Basic realm="hammerola"'

# What a route needs of the account that asks (`HubHandler._require`): any
# account, a role on the project (`write` includes `read`) or the admin.
NEED_ACCOUNT = "account"
NEED_READ = ROLE_READ
NEED_WRITE = ROLE_WRITE
NEED_ADMIN = ROLE_ADMIN
ROLE_RANK = {ROLE_READ: 1, ROLE_WRITE: 2, ROLE_ADMIN: 3}

# The cookie of a browser sign-in: the session as it is in localStorage, so no
# `HttpOnly` (it would protect nothing and keep the page from erasing it at
# sign-out). 400 days, the most Chrome keeps one; the hub sets it again on every
# answer to a request with a session, so it does not run out for a browser that
# comes back.
SESSION_COOKIE = "hammerola_session"
SESSION_COOKIE_MAX_AGE = 400 * 24 * 60 * 60
CLEAR_SESSION_COOKIE = f"{SESSION_COOKIE}=; Max-Age=0; Path=/"

READ_ONLY_ERROR = "read-only access to this project"
SHORT_PASSWORD_ERROR = "the new password is shorter than 8 characters"
INVALID_LOGIN_ERROR = ("a login is lower-case letters, digits and . _ @ + ' -, "
                       "starts with a letter or a digit, at most 128 long")
NO_SUCH_ACCOUNT_ERROR = "no such account"
ADMIN_ONLY_ERROR = "this takes the hub's admin"
# The text of the refusals under `/git/`: git prints a `text/plain` body as
# `remote: ...` before its own `fatal`, and shows a JSON one not at all.
GIT_NO_TOKEN_TEXT = ("the hub did not accept this token: issue a personal "
                     "token in the account menu on the hub's page and run "
                     "hammerola login")
GIT_NO_ROLE_TEXT = ("no such project, or no access to it; new projects are "
                    "started by the hub's admin")

# A view id passes `cadbuild.hubspec.MEMBER_RE` at build time, but the
# comparison cache spells it as a directory, which is stricter. A sentence
# rather than a bare 404, because the author can rename the view. The name is
# not echoed (see `_handle_compare`).
VIEW_NOT_NAMEABLE_ERROR = (
    "this view cannot be compared: its name has to be a plain directory "
    "segment — letters, digits, dot, dash and underscore, starting with a "
    "letter or a digit, at most 128 characters. Rename the view and publish "
    "again."
)

# A view declared by only one of the two revisions has nothing to compare
# against: an ordinary case, still a 404, explained in words. The view is not
# echoed.
VIEW_NOT_IN_BOTH_ERROR = (
    "this view is not published in both revisions, so there is no pair of "
    "documents to build a comparison from. Compare a view both of them declare."
)

# The body of a snapshot or a measurement: a view, an angle and a few part
# names, as JSON.
MAX_INSPECT_BODY_BYTES = 8 * 1024

# The view a snapshot or a measurement is of when the request names none, if
# the build has it; otherwise its first. A copy of
# `cadbuild.artifacts.ASSEMBLED_VIEW_ID`, which the serving side may not
# import; `tests/test_inspect.py` holds the two equal.
DEFAULT_INSPECT_VIEW = "assembled"

# What a snapshot or a measurement of a build this hub does not hold is told.
NO_SUCH_BUILD_ERROR = "this project has no such build"

# What a request for the code of a build is told when the project's repository
# holds no tree of it, and when that tree holds no such file.
NO_SOURCE_ERROR = "the repository of this project holds no code of this build"
NO_SOURCE_FILE_ERROR = "the code of this build has no such file"

# Types our OWN files are served as — templates and generated JSON only.
CONTENT_TYPES = {
    ".html": HTML_TYPE,
    ".json": "application/json",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".map": "application/json",
    ".txt": "text/plain; charset=utf-8",
    # The Gerber renderer's module (static/_v/PROVENANCE.md): under any other
    # type `WebAssembly.instantiateStreaming` refuses it, and the module falls
    # back to the slower compile with a console warning.
    ".wasm": "application/wasm",
}

# Types a file that ARRIVED IN A PUSH is served as; everything else is an
# opaque attachment. The models' formats, and every type a build's documents
# may be (`render.DOCUMENT_TYPES`). HTML and SVG are among them and are
# served as themselves, scripts and all, WITHOUT the hub's CSP (`_send_file`):
# the owner's decision of 2026-10-23 (SPEC §4), on a hub with one user, so that
# a page or a drawing pushed by its author works as its author wrote it.
BUILD_CONTENT_TYPES = {
    ".json": "application/json",
    ".stl": "model/stl",
    ".step": "model/step",
    ".stp": "model/step",
    ".3mf": "model/3mf",
    ".png": "image/png",
    ".md": MARKDOWN_TYPE,
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".html": HTML_TYPE,
    ".htm": HTML_TYPE,
    ".svg": "image/svg+xml",
    # A KiCad design's files, which the page's viewer fetches and parses itself.
    **dict.fromkeys(render.KICAD_SUFFIXES, "text/plain; charset=utf-8"),
    # The 3D model of a board, and a board's Gerbers (`render.DOCUMENT_TYPES`).
    ".glb": "model/gltf-binary",
    ".zip": "application/zip",
    # The text documents, which the page reads and shows as they are; `.json`
    # among them keeps its own type, above.
    **{suffix: "text/plain; charset=utf-8" for suffix in render.TEXT_SUFFIXES
       if suffix != ".json"},
}

# A build file opens to anybody holding the build's address (while guest view is
# on, or to an account with a role) for one of two reasons, and this is the
# first of them: its EXTENSION. The documents the page draws the model from
# (meta.json and each view's tessellation), the pictures the front page shows
# through `<img>`, which carries no token, every type a document is DRAWN as,
# and the files of a KiCad design (decision of 2026-10-23, SPEC §4).
#
# The second reason is the build's OWN LIST, asked by `_listed_document`: a
# document may be a file of any extension (`render.FILE_TYPE`), so no table of
# extensions can answer for one, and a link with `?d=` has to show it without a
# key. That question is asked only of a request carrying neither the token nor
# a key, and it is about THIS build's meta.json, so what one project lists
# opens nothing in another.
#
# Everything else — the STEP, STL and 3MF a part exports, the overview meshes,
# and any format a later export adds — leaves only to an account with a role on
# the project or to a link carrying the key of its address (`files_key`). A list of what is OPEN rather
# than of what is closed, so a new format starts closed, and a part's exports
# stay closed however many files of their extension a project lists beside them.
OPEN_SUFFIXES = {".json", *render.DOCUMENT_TYPES, *render.KICAD_SUFFIXES}

# The body of the refusal of a closed file asked for without a role or the
# key; the status is `TOKEN_REFUSED_STATUS`, for its reasons.
FILES_REFUSED_ERROR = "this link does not include the files of this build"


def session_cookie(token: str) -> str:
    """The `Set-Cookie` value that carries a browser sign-in."""
    return (f"{SESSION_COOKIE}={token}; Secure; SameSite=Lax; Path=/; "
            f"Max-Age={SESSION_COOKIE_MAX_AGE}")


def files_key(secret: str, pid: str, build: str) -> str:
    """The key that opens the files of one build address, `<pid>/<build>`.

    The ONLY place a key is derived. `build` is the address past
    `/project/<pid>/` as asked for — `latest`, `dev`, a revision, or
    `v/<variant>/latest` and `v/<variant>/dev` — so a key opens exactly the
    address it was made for: the key of `latest` opens whatever `latest` is
    now and later, a revision's key that revision only, and one variant's
    `latest` key no other variant's. Derived from the hub's secret
    (`data/hub-secret`) and stored nowhere, so there is no table of links, and
    deleting the secret revokes every key at once. No id can hold a `/`
    (`store.SAFE_ID`), so the joined message is unambiguous. 32 hex
    characters, 128 bits.

    Two kinds come out of it. The key of a Share link is the address's own:
    whoever holds the link holds it, and only a `write` account is handed it
    (`share_keys`). A member's key is that of `<build>@<login>` (no id holds
    an `@` either): it is checked against the accounts that have a role NOW,
    so taking the role away closes every link made from it, `latest` included.
    """
    return hmac.new(secret.encode("utf-8"), f"{pid}/{build}".encode("utf-8"),
                    hashlib.sha256).hexdigest()[:32]


def member_address(address: str, login: str) -> str:
    """The `build` a member's key is derived for (`files_key`)."""
    return f"{address}@{login}"


# Types a comment attachment may be served as: the three extensions
# `comments.sniff_image` stores, decided from the file's leading bytes. No SVG.
ATTACHMENT_CONTENT_TYPES = {
    ".jpg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}


def content_type_for(name: str) -> str:
    """Content type by extension for files the image ships; unknown -> bytes."""
    return CONTENT_TYPES.get(Path(name).suffix.lower(), OCTET_TYPE)


def build_content_type(name: str) -> tuple[str, dict]:
    """(content type, extra headers) for a file that came out of a push.

    Anything not on the whitelist is handed back as an attachment: `attachment`
    with no filename on purpose, because the browser then uses the last URL
    segment, which is the member name — and there is nothing to quote or escape.
    """
    ctype = BUILD_CONTENT_TYPES.get(Path(name).suffix.lower())
    if ctype is not None:
        return ctype, {}
    return OCTET_TYPE, {"Content-Disposition": "attachment"}


def _safe_name(name: str) -> bool:
    """One ordinary filename under `/_v/`, and nothing that navigates.

    The shared name rule, `buildnames.unservable_reason`, on the one segment
    `/_v/<file>` takes; a build's files go through `_safe_build_path`.
    Rejecting a leading dot kills `.` and `..`; a URL segment arrives via
    `unquote` with `errors='replace'`, so it never carries a lone surrogate.

    Module-level so tests can call it without a server.
    """
    return buildnames.unservable_reason(name) is None


def _safe_build_path(path: str) -> bool:
    """A file under `/project/<pid>/<commit>/`, which may sit in a subdirectory.

    The name rule on every segment (`buildnames.unservable_path_reason`), the
    rule a document's path is declared under; a model's pointers are held to
    the same name rule on a single segment (`render._check_declared_file`), so a
    build can never declare a file this then refuses (`tests/test_publish.py`
    compares them), and the client re-checks both before writing
    (`hammerola/artifacts.py`).

    Rejecting a leading dot on every segment kills `.` and `..` at any depth and
    hides the store's bookkeeping files (`.payload.sha256`). Non-printable names
    (categories Cc, Cf) are refused too. Output names get no alphabet elsewhere
    (`runner._verify_output_file` checks shape, symlinks and existence only); an
    honest `cadbuild` writes only `<stem>.stl|.step|.3mf`, `<vid>.json`,
    `<stem>_preview.png`, `meta.json` and `metrics.json`, all at the top.

    Module-level so tests can call it without a server.
    """
    return buildnames.unservable_path_reason(path) is None


def _basic_password(header: str) -> str | None:
    """The password of an `Authorization: Basic` header, or None."""
    scheme, _, encoded = header.strip().partition(" ")
    if scheme.lower() != "basic":
        return None
    try:
        decoded = base64.b64decode(encoded.strip(), validate=True)
        return decoded.decode("utf-8").partition(":")[2] or None
    except ValueError:
        return None


def _is_page(tail: list[str]) -> bool:
    """Is `tail`, the path under a build's address, the build's page rather
    than one of its files?"""
    return not tail or tail == ["index.html"]


def _route_rest(pattern, segments: list[str]) -> list[str] | None:
    """The segments past `pattern`'s prefix, or None when it does not match.

    A pattern is `(prefix, count)`: the leading segments a route claims and,
    for a route of one fixed length, how many segments the whole path has. A
    `count` of None hands everything under the prefix to the route.
    """
    prefix, count = pattern
    if tuple(segments[:len(prefix)]) != prefix:
        return None
    if count is not None and len(segments) != count:
        return None
    return segments[len(prefix):]


def _route_comment(handler, rest, query, trailing_slash, with_body):
    return (handler._handle_comment_resolve(rest[0])
            if rest[1] == "resolve"
            else handler._handle_comment_post(rest[0], rest[1]))


def _route_variant_comment(handler, rest, query, trailing_slash, with_body):
    return (handler._handle_comment_post(rest[0], rest[3], variant=rest[2])
            if rest[1] == VARIANT_SEGMENT
            else handler._error(404, "not found", {"Connection": "close"}))


def _route_proposal(handler, rest, query, trailing_slash, with_body):
    return (handler._handle_proposal_post(rest[0])
            if len(rest) == 1
            else handler._error(404, "not found", {"Connection": "close"}))


class InspectRefused(ValueError):
    """A snapshot or a measurement that cannot be taken: the status it is
    answered with, and the sentence."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def inspection(kind: str, payload, meta: dict) -> dict:
    """What a snapshot or a measurement asks of one build, checked against that
    build's meta.json. -> `{"view", "angle", "hide", "parts"}`.

    The view and every part name are held to what meta.json declares (a view's
    `parts` are exactly the keys its file shows, `render._match_selection`),
    so a name that is not there is refused before anything is queued, with a
    sentence listing what is; the caller's own words are not echoed. The angle
    goes on as it came: `preview_png.camera_angles` reads it, in the child.
    """
    if not isinstance(payload, dict):
        raise InspectRefused(422, "the body must be a JSON object")
    views = [view for view in meta.get("views") or []
             if isinstance(view, dict)]
    ids = [view.get("id") for view in views]
    if not ids:
        raise InspectRefused(404, "this build holds documents only, so there "
                                  "is no view to picture or measure")
    view = payload.get("view")
    if view is None:
        view = DEFAULT_INSPECT_VIEW if DEFAULT_INSPECT_VIEW in ids else ids[0]
    if view not in ids or not Store.valid_view_id(view):
        raise InspectRefused(404, f"this build has no such view; its views "
                                  f"are {', '.join(map(str, ids))}")
    shown = views[ids.index(view)].get("parts") or []
    asked = {"view": view, "angle": None, "hide": (), "parts": ()}
    if kind == INSPECT_SNAPSHOT:
        angle, named = payload.get("angle"), payload.get("hide", [])
        if not isinstance(angle, str) or not isinstance(named, list):
            raise InspectRefused(422, "a snapshot takes `angle`, a string, "
                                      "and `hide`, a list of part names")
        asked.update(angle=angle, hide=tuple(named))
    else:
        named = payload.get("parts")
        if not isinstance(named, list) or len(named) != 2:
            raise InspectRefused(422, "a measurement takes `parts`, a list "
                                      "of two part names")
        asked["parts"] = tuple(named)
    if any(name not in shown for name in named):
        raise InspectRefused(404, f"view {view} shows no such part; its parts "
                                  f"are {', '.join(map(str, shown))}")
    return asked


def _route_project(handler, rest, query, trailing_slash, with_body):
    if len(rest) == 2 and rest[1] == "title":
        return handler._handle_rename(rest[0])
    if len(rest) == 2 and rest[1] == "names":
        return handler._handle_names(rest[0])
    if len(rest) == 3 and rest[1] == "members":
        return handler._handle_member(rest[0], rest[2])
    if len(rest) == 2 and rest[1] == "guest":
        return handler._handle_guest(rest[0])
    return handler._error(404, "not found", {"Connection": "close"})


def _route_members_get(handler, rest, query, trailing_slash, with_body):
    return (handler._serve_members(rest[0], with_body) if rest[1] == "members"
            else handler._error(404, "not found", with_body=with_body))


def _route_members_delete(handler, rest, query, trailing_slash, with_body):
    return (handler._remove_member(rest[0], rest[2]) if rest[1] == "members"
            else handler._error(404, "not found"))


def _route_source(handler, rest, query, trailing_slash, with_body):
    if rest[1] == "blob":
        return handler._handle_blob(rest[0])
    if rest[1] == "commit":
        return handler._handle_commit(rest[0])
    return handler._error(404, "not found", {"Connection": "close"})


# One entry per route, tried in order: a narrow route must stay above a wider
# one that would also match.
GET_ROUTES = (
    (((), 0),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._serve_page(render.index_page_html, with_body)),
    ((("health",), 1),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._json(200, {"status": "ok"}, CACHE_NONE,
                       with_body=with_body)),
    (((SITE_INDEX_FILE,), 1),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._serve_index_json(with_body)),
    ((("_v",), None),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._serve_asset(rest, with_body)),
    (((onboarding.START_SEGMENT,), None),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._serve_start(rest, with_body)),
    # SVG bytes at a `.ico` URL, deliberately: pages link the icon by
    # its real name, and the Content-Type comes from the file's own
    # extension. A hub with HUB_LOGO answers with that file instead: a
    # document opened on its own links no icon and lands here.
    ((("favicon.ico",), 1),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._serve_logo(with_body) if handler.server.settings.hub_logo
         else handler._serve_asset([FAVICON_ASSET], with_body)),
    # The operator's own mark (HUB_LOGO); 404 on a hub that has none.
    ((("logo",), 1),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._serve_logo(with_body)),
    ((("project",), None),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._serve_project(rest, trailing_slash, with_body, query)),
    ((("auth", "google"), 2),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._serve_google_start(with_body)),
    ((("auth", "google", "callback"), 3),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._serve_google_callback(query, with_body)),
    ((("api", "v1", "me"), 3),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._serve_me(with_body)),
    ((("api", "v1", "accounts"), 3),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._serve_accounts(with_body)),
    ((("api", "v1", "projects"), 5), _route_members_get),
    ((("api", "v1", "comments"), None),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._serve_comments(rest, query, with_body)),
    ((("api", "v1", "proposals"), None),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._serve_proposal(rest, with_body)),
    ((("api", "v1", "jobs"), None),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._serve_jobs(rest, with_body)),
    ((("api", "v1", "logs"), None),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._serve_build_log(rest, with_body)),
    ((("api", "v1", "source"), None),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._serve_source(rest, query, with_body)),
    # HEAD reaches this entry too, and is none of the three git requests.
    (((githttp.ROUTE,), None),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._serve_git("GET" if with_body else "HEAD", rest, query,
                            with_body)),
)

# One entry per route, tried in order.
POST_ROUTES = (
    ((("api", "v1", "login"), 3),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._handle_login()),
    ((("api", "v1", "logout"), 3),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._handle_logout()),
    ((("api", "v1", "me"), 4),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._handle_me(rest)),
    ((("api", "v1", "accounts"), None),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._handle_accounts(rest)),
    # Two routes share this shape: `<pid>/<commit>` to leave a
    # comment and `<id>/resolve` to close one. A build named
    # `resolve` can be published and served but not commented on.
    ((("api", "v1", "comments"), 5), _route_comment),
    ((("api", "v1", "comments"), 7), _route_variant_comment),
    ((("api", "v1", "proposals"), None), _route_proposal),
    ((("api", "v1", "projects"), None), _route_project),
    ((("api", "v1", "source"), 5), _route_source),
    ((("api", "v1", "compare"), None),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._handle_compare(rest)),
    ((("api", "v1", INSPECT_SNAPSHOT), None),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._handle_inspect(INSPECT_SNAPSHOT, rest)),
    ((("api", "v1", INSPECT_MEASURE), None),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._handle_inspect(INSPECT_MEASURE, rest)),
    (((githttp.ROUTE,), None),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._serve_git("POST", rest, query, with_body)),
    ((tuple(githttp.HOOK_PATH.strip("/").split("/")), 2),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._handle_pre_receive()),
    ((tuple(githttp.POST_HOOK_PATH.strip("/").split("/")), 2),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._handle_post_receive()),
)

DELETE_ROUTES = (
    ((("api", "v1", "accounts"), 4),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._remove_account(rest[0])),
    ((("api", "v1", "projects"), 6), _route_members_delete),
    ((("api", "v1", "projects"), 4),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._remove_project(rest[0])),
    ((("api", "v1", "proposals"), 4),
     lambda handler, rest, query, trailing_slash, with_body:
         handler._remove_proposal(rest[0])),
)


class HubHandler(BaseHTTPRequestHandler):
    # HTTP/1.1 for keep-alive: a build page pulls meta.json, a 2 MB view and,
    # for the owner, builds.json, and a fresh connection for each is pure
    # latency. Every reply below therefore carries an accurate Content-Length,
    # which is what makes persistent connections legal.
    protocol_version = "HTTP/1.1"
    server_version = "hammerola"
    sys_version = ""

    # Passed to the socket; without it a read blocks forever, and the
    # connection is accepted before the token (in a header) can be checked.
    timeout = SOCKET_TIMEOUT

    # Set by `_require`; read only after it has run on the same request.
    _login: str | None = None
    _session: str | None = None
    # The `Set-Cookie` this request's answers carry, set by `_identify` and
    # forgotten at the start of the next request on the connection.
    _cookie: str | None = None

    def handle_one_request(self):
        self._cookie = None
        super().handle_one_request()

    # -- plumbing --------------------------------------------------
    def log_message(self, fmt, *args):
        # Access logs at DEBUG: at INFO they would bury the startup line the
        # CI smoke gate greps for, and every 2 MB view fetch is one more line.
        # The callback's query holds Google's code, which no log may carry.
        line = re.sub(re.escape(googleauth.CALLBACK_PATH) + r"\?\S*",
                      googleauth.CALLBACK_PATH + "?(withheld)", fmt % args)
        logger.debug(f"{self.address_string()} {line}")

    def _headers(self, status: int, content_type: str, length: int,
                 cache: str, extra: dict | None = None, own: bool = True):
        """The one place a response line and its headers are written.

        `nosniff` on every reply, so the browser cannot override the
        content-type policy; on the hub's OWN HTML, the CSP. `own` is False for
        a file that arrived in a push: an HTML document of a build is its
        author's page and runs as written (see BUILD_CONTENT_TYPES).
        """
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        if own and content_type.startswith("text/html"):
            self.send_header("Content-Security-Policy", CSP_HTML)
        for key, value in (extra or {}).items():
            self.send_header(key, value)
        if self._cookie is not None:
            self.send_header("Set-Cookie", self._cookie)
        self.end_headers()

    def _send(self, status: int, body: bytes, content_type: str,
              cache: str = CACHE_NONE, extra: dict | None = None,
              with_body: bool = True):
        self._headers(status, content_type, len(body), cache, extra)
        if with_body:
            self.wfile.write(body)

    def _json(self, status: int, payload, cache: str = CACHE_NONE,
              extra: dict | None = None, with_body: bool = True):
        body = json.dumps(payload).encode("utf-8")
        self._send(status, body, "application/json", cache, extra, with_body)

    def _error(self, status: int, message: str, extra: dict | None = None,
               with_body: bool = True):
        self._json(status, {"error": message}, CACHE_NONE, extra, with_body)

    @staticmethod
    def _split(path: str) -> list[str]:
        """Decoded, non-empty path segments.

        Unquoted BEFORE validation, so `%2e%2e` becomes `..` and the
        whitelist sees it.
        """
        return [s for s in unquote(path).split("/") if s]

    # -- verbs -----------------------------------------------------
    def do_GET(self):
        self._handle_get(with_body=True)

    def do_HEAD(self):
        self._handle_get(with_body=False)

    def _handle_get(self, with_body: bool):
        path, _, query = self.path.partition("?")
        segments = self._split(path)
        trailing_slash = path.endswith("/")

        try:
            for pattern, call in GET_ROUTES:
                rest = _route_rest(pattern, segments)
                if rest is not None:
                    return call(self, rest, query, trailing_slash, with_body)
        except (BrokenPipeError, ConnectionResetError):
            # The client went away mid-download: ordinary, not an error.
            self.close_connection = True
            return None
        except sqlite3.Error:
            return self._database_failed(with_body)

        return self._error(404, "not found", with_body=with_body)

    def _database_failed(self, with_body: bool = True):
        """The accounts' file could not be read or written: a 500, logged. The
        change was one transaction, so nothing of it is left half done."""
        logger.exception("accounts.db could not be used")
        self.close_connection = True
        return self._error(500, "internal error", {"Connection": "close"},
                           with_body=with_body)

    def _serve_page(self, page, with_body: bool, status: int = 200):
        """One of the three HTML documents, in this reader's own theme.

        One place for all three: the theme comes from the cookie and the reply
        carries `Vary: Cookie`. `page` makes the document for a theme.
        """
        theme = render.cookie_theme(self.headers.get("Cookie", ""))
        settings = self.server.settings
        document = render.brand_page(
            page(theme), settings.hub_name, settings.hub_logo is not None)
        document = render.feature_page(
            document, settings.enable_primitives, settings.enable_files)
        self._send(status, document.encode("utf-8"), HTML_TYPE, CACHE_NONE,
                   PAGE_HEADERS, with_body)
        return None

    def _serve_index_json(self, with_body: bool):
        """The project cards — any account. Absent until the first push.

        The enumeration of the hub, hence behind an account (see the module
        docstring): each reader is shown the projects it has a role on, the
        admin all of them, and each card says which (`role`). The account is
        checked before the file is touched, so the refusal reveals nothing
        about the volume, not even by timing.

        `status` (what the project's draft is doing now) is live, so
        `render.index_card` writes it as null and it is filled here from the
        draft pointer and the job registry. Commit builds in flight write no
        pointer and stay invisible: a card describes what was published
        (SPEC 7.6).

        A file that is not a valid index is answered `[]` with a log line, as
        an absent one is.
        """
        login = self._require(None, NEED_ACCOUNT, with_body)
        if login is None:
            return None
        path = self.server.store.site_index_path()
        if not path.is_file():
            return self._json(200, [], CACHE_NONE, with_body=with_body)
        try:
            cards = json.loads(path.read_bytes())
            if login == self.server.settings.hub_admin:
                roles = {card["pid"]: ROLE_ADMIN for card in cards}
            else:
                roles = self.server.accounts.roles_of(login)
            cards = [card for card in cards if card["pid"] in roles]
            for card in cards:
                card["status"] = self._draft_status(card["pid"])
                card["role"] = roles[card["pid"]]
        except (ValueError, OSError, TypeError, KeyError) as error:
            logger.warning(
                f"the site index could not be read ({error}); answering "
                f"with an empty list")
            return self._json(200, [], CACHE_NONE, with_body=with_body)
        return self._json(200, cards, CACHE_NONE, with_body=with_body)

    def _draft_status(self, pid: str) -> str:
        """One card's `status`: what this project's draft is doing.

        No pointer, an unknown job or any state: `render.card_status` maps
        each to one of its three words.
        """
        job_id = self.server.store.draft_job(pid)
        record = None if job_id is None else self.server.jobs.get(job_id)
        return render.card_status(None if record is None
                                  else record["state"])

    # -- getting started -------------------------------------------
    def _serve_start(self, rest: list[str], with_body: bool):
        """`/start` and the three files it names. PUBLIC, all four.

        Read before login; see `src/onboarding.py` for why the manifest may
        say whether the hub is empty and nothing else. No cache: the files
        change with the image under stable names.

        Defects of the ARTEFACT are logged and answered 404: OSError (a file
        missing from the image, cf. `ci/smoke.py` REQUIRED_PATHS), ValueError
        (`onboarding._refuse_unservable` or `_refuse_unimportable`) and
        ImportError (a client module missing from the image, met by the
        template builder). The manifest reads the skill's files for their
        digest and is held to the same rule.
        """
        if not rest:
            # The manifest reads every file of the skill for its digest, so it
            # can fail the same way: a logged 404.
            try:
                document = onboarding.manifest(
                    empty=self.server.store.empty(),
                    google=self.server.settings.google_enabled)
            except OSError as error:
                logger.error(f"cannot serve /start: {error}. A file of the "
                             f"image's skill cannot be read.")
                return self._error(404, "not found", with_body=with_body)
            return self._json(200, document, CACHE_NONE,
                              with_body=with_body)
        if len(rest) != 1:
            return self._error(404, "not found", with_body=with_body)
        builders = {
            onboarding.SKILL_NAME: (onboarding.skill_bytes, GZIP_TYPE,
                                    {"Content-Disposition": "attachment"}),
            # An attachment: a zip with a shebang.
            onboarding.CLIENT_NAME: (onboarding.client_bytes, OCTET_TYPE,
                                     {"Content-Disposition": "attachment"}),
            onboarding.TEMPLATE_NAME: (onboarding.template_bytes, GZIP_TYPE,
                                       {"Content-Disposition": "attachment"}),
        }
        entry = builders.get(rest[0])
        if entry is None:
            return self._error(404, "not found", with_body=with_body)
        build, ctype, extra = entry
        try:
            body = build()
        except (OSError, ValueError, ImportError) as error:
            # The three artefact defects named in the docstring.
            logger.error(f"cannot serve /start/{rest[0]}: {error}. The "
                         f"image is missing a file ci/smoke.py checks for, "
                         f"carries a template path no client would unpack, "
                         f"or is missing a module the client imports.")
            return self._error(404, "not found", with_body=with_body)
        return self._send(200, body, ctype, CACHE_NONE, extra, with_body)

    # -- static files ----------------------------------------------
    def _send_file(self, path: Path, cache: str, with_body: bool,
                   uploaded: bool = False, content: tuple | None = None):
        """Stream a file, refusing anything that resolves outside the store.

        Defence in depth over whitelisted segments, done on the RESOLVED path
        (`store.resolve_inside`): `latest` is a symlink and following it is
        intended; the question is where it lands.

        `uploaded` says whether the bytes came out of a push, which decides
        how narrowly the content type is whitelisted. `content` overrides
        both the type and the extra headers outright, for the one file whose
        type is not a property of its NAME: a revision's source archive is
        served as an opaque attachment whatever it is called.
        """
        try:
            resolved = self.server.store.resolve_inside(path)
        except (OSError, ValueError):
            return self._error(404, "not found", with_body=with_body)

        # Opened before the first header: the file may vanish (e.g. the `dev`
        # slot being swapped), and a sent Content-Length cannot be retracted.
        try:
            handle = open(resolved, "rb")
        except OSError:
            return self._error(404, "not found", with_body=with_body)
        with handle:
            info = os.fstat(handle.fileno())
            if content is not None:
                ctype, extra = content
            elif uploaded:
                ctype, extra = build_content_type(resolved.name)
            else:
                ctype, extra = content_type_for(resolved.name), {}
            # A pointer (`latest`, `dev`) is `no-cache`, and with no validator
            # that is the whole file again on every visit: 40 MB for the 3D
            # model of a board. The weak tag comes from the open file's size,
            # mtime and inode, which change whenever its bytes do (`dev` is
            # rewritten in place) and stay put when a revision change leaves
            # a file as it was (the same hard link).
            if cache == CACHE_NONE:
                tag = 'W/"{:x}-{:x}-{:x}"'.format(
                    info.st_size, info.st_mtime_ns, info.st_ino)
                extra = {**extra, "ETag": tag}
                if self.headers.get("If-None-Match") == tag:
                    self._headers(304, ctype, 0, cache, extra,
                                  own=not uploaded)
                    return None
            # Size from the open handle: the bytes about to be sent.
            self._headers(200, ctype, info.st_size, cache, extra,
                          own=not uploaded)
            if not with_body:
                return None
            # In chunks: views and STEP files are megabytes.
            while True:
                chunk = handle.read(64 * 1024)
                if not chunk:
                    break
                self.wfile.write(chunk)
        return None

    def _serve_asset(self, rest: list[str], with_body: bool):
        """/_v/<file> — the shared viewer bundle, from the IMAGE not from data/.

        One copy for the entire site, not per build (SPEC 2.3).
        """
        if len(rest) != 1 or not _safe_name(rest[0]):
            return self._error(404, "not found", with_body=with_body)
        path = (STATIC_DIR / "_v" / rest[0]).resolve()
        assets_root = (STATIC_DIR / "_v").resolve()
        try:
            path.relative_to(assets_root)
        except ValueError:
            return self._error(404, "not found", with_body=with_body)
        return self._serve_static_file(path, content_type_for(path.name),
                                       with_body)

    def _serve_logo(self, with_body: bool):
        """/logo — the operator's HUB_LOGO file, in the type its suffix names."""
        logo = self.server.settings.hub_logo
        if logo is None:
            return self._error(404, "not found", with_body=with_body)
        path = Path(logo)
        return self._serve_static_file(
            path, render.LOGO_TYPES[path.suffix.lower()], with_body)

    def _serve_static_file(self, path: Path, ctype: str, with_body: bool):
        """One file the image or the operator ships, `no-cache` with a weak ETag.

        Shared by `/_v/<file>` and `/logo`. The file is opened before the first
        header, so a vanished or non-regular file is a 404 and not a Content-Length
        that cannot be retracted.
        """
        try:
            handle = open(path, "rb")
        except OSError:
            return self._error(404, "not found", with_body=with_body)
        with handle:
            info = os.fstat(handle.fileno())
            if not stat.S_ISREG(info.st_mode):
                return self._error(404, "not found", with_body=with_body)
            # No immutable year here: the files under `static/_v/` change
            # under a stable name with the image (`make viewer` rewrites
            # `three-cad-viewer.esm.js` too), and the operator's logo changes
            # on the host under the same path.
            #
            # `no-cache` is affordable only with a validator, or every visit
            # refetches megabytes. Weak, from size and mtime rather than a
            # hash: `make ui`, `make viewer`, the image build and an ordinary
            # copy onto the host all set a fresh mtime. A logo replaced with
            # its old size and mtime kept (`cp -p`) is not seen as new.
            etag = 'W/"{:x}-{:x}"'.format(info.st_size, info.st_mtime_ns)
            # Browsers echo the tag they were given; equality suffices.
            if self.headers.get("If-None-Match") == etag:
                self._headers(304, ctype, 0, CACHE_NONE, {"ETag": etag})
                return None
            self._headers(200, ctype, info.st_size, CACHE_NONE, {"ETag": etag})
            if not with_body:
                return None
            while True:
                chunk = handle.read(64 * 1024)
                if not chunk:
                    break
                self.wfile.write(chunk)
        return None

    def _serve_build_page(self, build_dir: Path, with_body: bool, page: str):
        """The shell of a build page — from the IMAGE, never from the build.

        The same for every build and changing with the image, so it is served
        from the template with no-cache rather than frozen into an immutable
        build directory. Everything build-specific comes from meta.json at
        runtime, except the link-preview tags a messenger reads, since it runs
        no script (`_link_preview`).

        Existence is decided by meta.json, not the directory (a restore or a
        hand-copy can leave a directory without one).
        """
        try:
            self.server.store.resolve_inside(build_dir / BUILD_META_FILE)
        except (OSError, ValueError):
            return self._error(404, "not found", with_body=with_body)
        preview = self._link_preview(build_dir, page)
        return self._serve_page(
            lambda theme: render.build_page_html(theme, preview), with_body)

    def _link_preview(self, build_dir: Path, page: str) -> str:
        """The link-preview tags of the build in `build_dir`
        (`render.link_preview`), or "" when its meta.json cannot be read. Their
        picture is named against `page`, the path of that build's directory,
        made absolute with the request's `X-Forwarded-Proto` and `Host`.
        """
        scheme = self.headers.get("X-Forwarded-Proto") or "http"
        try:
            meta = self.server.store.resolve_inside(build_dir / BUILD_META_FILE)
            return render.link_preview(
                json.loads(meta.read_bytes()),
                f"{scheme}://{self.headers.get('Host', '')}{page}")
        except (ValueError, OSError, TypeError, KeyError):
            return ""

    def _serve_pointer_page(self, pid: str, with_body: bool):
        """`/project/<pid>/` — the tiny page that picks a pointer (SPEC 9).

        `no-cache`: a cached decision page would freeze the decision. 404 for
        a project never pushed; the project directory is the test, not a
        build inside it.

        It is the link a reader most often copies, so it unfurls in a
        messenger as the project's `latest` does (`_link_preview`); a project
        with no `latest` gets no tags.
        """
        if not self.server.store.project_dir(pid).is_dir():
            return self._error(404, "not found", with_body=with_body)
        preview = self._link_preview(
            self.server.store.build_dir(pid, LATEST_LINK),
            f"/project/{pid}/{LATEST_LINK}/")
        return self._serve_page(
            lambda theme: render.pointer_page_html(theme, preview), with_body)

    def _serve_builds_json(self, pid: str, login: str, with_body: bool,
                           variant: str = MAIN_BRANCH):
        """A variant's build picker, with the keys to each build's files — an
        account with a role on the project.

        `files_keys` maps every address the picker offers to the asker's own
        key (`files_key` of `<address>@<login>`): `latest`, each revision of
        `builds`, and `dev` while the slot is occupied — another variant's
        `latest` and `dev` by the key of its own address, under the same two
        names. The page puts them into its download links, because a browser
        download cannot carry the token. `share_keys` are the same addresses'
        keys that belong to no login, for the Share window's links, and only
        a `write` account and the admin are given them. `role` is `read`,
        `write` or `admin`. Added here and never written: a key is derived
        from the secret and does not belong on the volume (the file is
        `render.builds_json`'s).

        A file that does not parse is served as it is, without keys, with a log
        line: the picker still works and only the downloads are lost.
        """
        try:
            path = self.server.store.resolve_inside(
                self.server.store.builds_json_path(pid, variant))
            raw = path.read_bytes()
        except (OSError, ValueError):
            return self._error(404, "not found", with_body=with_body)
        role = self._role(login, pid)
        prefix = ("" if variant == MAIN_BRANCH
                  else f"{VARIANT_SEGMENT}/{variant}/")
        try:
            picker = json.loads(raw)
            addresses = {"latest": f"{prefix}latest"}
            for entry in picker["builds"]:
                addresses[entry["commit"]] = entry["commit"]
            if picker.get("has_dev"):
                addresses["dev"] = f"{prefix}dev"
            secret = self.server.files_secret
            picker["role"] = role
            picker["guest"] = self.server.accounts.guest_view(pid)
            picker["files_keys"] = {
                name: files_key(secret, pid, member_address(address, login))
                for name, address in addresses.items()}
            if ROLE_RANK[role] >= ROLE_RANK[ROLE_WRITE]:
                picker["share_keys"] = {
                    name: files_key(secret, pid, address)
                    for name, address in addresses.items()}
        except (ValueError, TypeError, KeyError) as error:
            logger.warning(
                f"the build picker of {pid} could not be read ({error}); "
                f"serving it without the download keys")
            return self._send(200, raw, content_type_for(path.name),
                              CACHE_NONE, with_body=with_body)
        return self._json(200, picker, CACHE_NONE, with_body=with_body)

    def _may_open_files(self, pid: str, address: str, query: str) -> bool:
        """May this request have the closed files of `<pid>/<address>`,
        `address` being the one past the project (`files_key`)?

        An account with a role on the project; or `?files=` carrying the key
        of the address (a Share link), or the key of the admin or of an
        account that has a role now (a member's link). All keys are compared,
        in constant time, whichever matches.
        """
        login = self._account()
        if login is not None and self._role(login, pid) is not None:
            return True
        presented = (parse_qs(query).get("files") or [""])[0]
        if not presented:
            return False
        secret = self.server.files_secret
        admin = self.server.settings.hub_admin
        holders = [admin, *(member["login"] for member
                            in self.server.accounts.members(pid))]
        keys = [files_key(secret, pid, address)]
        keys += [files_key(secret, pid, member_address(address, holder))
                 for holder in holders]
        matched = [hmac.compare_digest(presented.encode("utf-8"),
                                       key.encode("utf-8")) for key in keys]
        return any(matched)

    def _redirect(self, location: str, with_body: bool,
                  extra: dict | None = None):
        self._json(302, {"location": location}, CACHE_NONE,
                   {"Location": location, **(extra or {})}, with_body)

    def _listed_document(self, build_dir: Path, name: str) -> bool:
        """Does THIS build publish the file at `name` as a document?

        The second half of the open/closed rule (`OPEN_SUFFIXES`), and the only
        one that can answer for a document the page does not draw: such a file
        has whatever extension its author gave it, so the question is not about
        extensions at all. `documents` in meta.json is rebuilt by
        `render._documents` from the push, and every `file` in it was checked
        at publish time against the same path rule the request went through.

        The cost is one `json.loads` of a file that every request reaching this
        far may fetch from this very address (only a request with access gets
        here: a role on the project, or guest view on), so it hands a reader
        nothing they could not fetch themselves, and it is paid only when
        neither the token nor a key was presented.

        A missing or unreadable meta.json answers "not open" rather than
        raising: `data/` is writable by every build (SPEC §7.4), and a reader
        who should get a 403 must not get a 500 instead.
        """
        try:
            path = self.server.store.resolve_inside(
                build_dir / BUILD_META_FILE)
            meta = json.loads(path.read_bytes())
        except (OSError, ValueError):
            return False
        documents = meta.get("documents") if isinstance(meta, dict) else None
        if not isinstance(documents, list):
            return False
        for entry in documents:
            if isinstance(entry, dict) and entry.get("file") == name:
                return True
        return False

    def _has_role(self, pid: str) -> bool:
        """Does the account of this request have a role on `pid`, the admin
        included?"""
        login = self._account()
        return login is not None and self._role(login, pid) is not None

    def _closed_project(self, pid: str, page: bool, with_body: bool):
        """The 404 of an address under a project this request has no access to
        (see `_serve_project`), the same for a project that is not there.

        A page address is answered with the front page of the hub, its status
        404: the bundle there shows the sign-in form, which can reload the
        address once the reader is in. Anything else is the usual JSON 404.
        """
        login = self._account()
        self._refuse(f"no access to {pid}, guest view is off", login)
        if page:
            return self._serve_page(render.index_page_html, with_body, 404)
        return self._error(404, "not found", with_body=with_body)

    def _serve_project(self, rest: list[str], trailing_slash: bool,
                       with_body: bool, query: str = ""):
        """Everything under /project/.

        `query` is read by the comparison branch (`?v=<view>`, SPEC 3) and by
        the gate on a build's closed files (`?files=<key>`).

        Who may look is decided once, here, and handed down as `access`: a
        role on the project (or the admin), or guest view on for it. Without
        it every branch answers 404, as for a project that is not there
        (`_closed_project`), except a closed file with the key of its address,
        and `builds.json`, which asks for an account on its own.
        """
        if not rest:
            return self._error(404, "not found", with_body=with_body)
        pid = rest[0]
        if not self.server.store.valid_pid(pid):
            return self._error(404, "not found", with_body=with_body)
        guest = self.server.accounts.guest_view(pid)
        access = guest or self._has_role(pid)

        # /project/<pid>/ opens whichever pointer this reader last looked at
        # (SPEC 9), a localStorage key, so a page reads it and leaves.
        if len(rest) == 1:
            if not access:
                return self._closed_project(pid, True, with_body)
            # The trailing slash matters: the page navigates by relative URL.
            if not trailing_slash:
                return self._redirect(f"/project/{pid}/", with_body)
            return self._serve_pointer_page(pid, with_body)

        second = rest[1]
        if second == PROJECT_BUILDS_FILE and len(rest) == 2:
            login = self._require(pid, NEED_READ, with_body)
            if login is None:
                return None
            return self._serve_builds_json(pid, login, with_body)
        if second == VARIANTS_FILE and len(rest) == 2:
            # Open to guest view: the owner chose that a reader without the
            # token sees and switches every variant (SPEC §4).
            if not access:
                return self._closed_project(pid, False, with_body)
            return self._send_file(self.server.store.variants_json_path(pid),
                                   CACHE_NONE, with_body)

        # Another variant's address. Before the comparison below, which reads
        # `compare` in the fourth position: `/v/compare/latest/` is the
        # `latest` of the variant `compare`.
        if second == VARIANT_SEGMENT:
            return self._serve_variant(pid, rest[2:], trailing_slash,
                                       with_body, query, access)

        # A comparison of two revisions. `compare` is in the fourth position
        # because it is a valid build id, so `/project/<pid>/compare/` could
        # be a published build. A build's file may sit deeper than that (a
        # document keeps its path), so a document path that starts with
        # `compare/` is refused where it is declared (`docsbuild`).
        if len(rest) in (4, 5) and rest[2] == "compare":
            return self._serve_compare(
                pid, rest[1], rest[3],
                rest[4] if len(rest) == 5 else None,
                query, trailing_slash, with_body, access)

        # `latest` and `dev` (SPEC 7.6) are the only moving targets, so no
        # cache; a commit directory never changes and gets a year (SPEC 3.2,
        # 7.4), public while guest view is on and `private` while it is off,
        # when a shared cache must not hand a file to a reader with no access.
        # Checked FIRST: `dev` is rewritten in place and must never reach the
        # immutable branch.
        if second in POINTER_NAMES:
            cache = CACHE_NONE
        elif self.server.store.valid_build_id(second):
            cache = CACHE_IMMUTABLE if guest else CACHE_IMMUTABLE_PRIVATE
        elif not access:
            return self._closed_project(pid, _is_page(rest[2:]), with_body)
        else:
            return self._error(404, "not found", with_body=with_body)
        return self._serve_build(pid, second,
                                 self.server.store.build_dir(pid, second),
                                 rest[2:], cache, trailing_slash, with_body,
                                 query, access)

    def _serve_variant(self, pid: str, rest: list[str], trailing_slash: bool,
                       with_body: bool, query: str, access: bool):
        """`/project/<pid>/v/<variant>/…`: another variant's `latest`, `dev`
        and `builds.json`, from `.variants/<variant>/`.

        The default variant has one address, its old one, so `v/main/` is a
        404, as is a variant with nothing there. A draft's variant whose
        branch the hub does not have yet answers for its `dev`.
        """
        store = self.server.store
        login = None
        if len(rest) == 2 and rest[1] == PROJECT_BUILDS_FILE:
            login = self._require(pid, NEED_READ, with_body)
            if login is None:
                return None
        if (len(rest) < 2 or not store.valid_variant(rest[0])
                or rest[0] == MAIN_BRANCH
                or (login is None and rest[1] not in POINTER_NAMES)):
            if not access:
                return self._closed_project(pid, _is_page(rest[2:]), with_body)
            return self._error(404, "not found", with_body=with_body)
        variant = rest[0]
        if login is not None:
            return self._serve_builds_json(pid, login, with_body, variant)
        return self._serve_build(
            pid, f"{VARIANT_SEGMENT}/{variant}/{rest[1]}",
            store.pointer_dir(pid, variant, rest[1]), rest[2:], CACHE_NONE,
            trailing_slash, with_body, query, access)

    def _serve_build(self, pid: str, address: str, build_dir: Path,
                     tail: list[str], cache: str, trailing_slash: bool,
                     with_body: bool, query: str, access: bool):
        """One build's page or one of its files.

        `address` is the build's address past `/project/<pid>/` — a revision,
        `latest`, `dev` or `v/<variant>/latest` — which a redirect repeats and
        whose key opens its closed files (`files_key`); `tail` is the path
        under it. `cache` is the year for a revision and `no-cache` for a
        pointer, which a key never makes private. Without `access` (see
        `_serve_project`) it is a 404 for everything but a closed file whose
        key is right.
        """
        if not tail:
            if not access:
                return self._closed_project(pid, True, with_body)
            # The viewer fetches relative to its directory, so the slash
            # matters.
            if not trailing_slash:
                return self._redirect(f"/project/{pid}/{address}/", with_body)
            return self._serve_build_page(build_dir, with_body,
                                          f"/project/{pid}/{address}/")

        # The rest of the address is one file of the build: a name at the top,
        # or a document's path in the tree.
        name = "/".join(tail)
        if not _safe_build_path(name):
            if not access:
                return self._closed_project(pid, False, with_body)
            return self._error(404, "not found", with_body=with_body)
        # Generated, never read from the build directory.
        if name == "index.html":
            if not access:
                return self._closed_project(pid, True, with_body)
            return self._serve_build_page(build_dir, with_body,
                                          f"/project/{pid}/{address}/")
        # A file whose extension does not open it leaves to an account with a
        # role, to a key of THIS address, or because this build lists it as a
        # document. The first two are checked before the volume is touched, and their
        # year is `private` on a revision: the answer depends on what was
        # presented, and a shared cache must not hand it to somebody who
        # presented nothing. The pointers stay `no-cache`.
        #
        # The third costs a read of meta.json, so it is asked last — of a
        # request that presented nothing, which is the only one that needs it.
        # A file open because it is a document keeps the PUBLIC year: it is
        # open to every reader who may open this build, exactly like a
        # document whose extension opens it, so there is nothing for a shared
        # cache to leak.
        #
        # A key is a permission of its own, so it opens the file with no
        # `access`; a request with neither is then a 404, and a 403 only for a
        # reader who has `access` and not the file.
        if Path(name).suffix.lower() not in OPEN_SUFFIXES:
            if self._may_open_files(pid, address, query):
                if cache == CACHE_IMMUTABLE:
                    cache = CACHE_IMMUTABLE_PRIVATE
            elif not access:
                return self._closed_project(pid, False, with_body)
            elif not self._listed_document(build_dir, name):
                logger.warning(
                    f"refused: no role and no files key from "
                    f"{self.address_string()} for {self.path.split('?', 1)[0]}")
                return self._error(TOKEN_REFUSED_STATUS, FILES_REFUSED_ERROR,
                                   with_body=with_body)
        elif not access:
            return self._closed_project(pid, False, with_body)
        # meta.json is written by the hub after validation; everything else in
        # a build directory arrived in the tarball and is served under the
        # narrow uploaded-file content-type whitelist.
        uploaded = name not in render.GENERATED_FILES
        return self._send_file(build_dir / name, cache, with_body,
                               uploaded=uploaded)

    # -- one comparison of two revisions ----------------------------
    def _serve_compare(self, pid: str, old: str, new: str,
                       name: str | None, query: str, trailing_slash: bool,
                       with_body: bool, access: bool):
        """`/project/<pid>/<a>/compare/<b>/` and the two files under it.

        The page is open to `access` (the build page's shell, identical
        everywhere, no-cache per SPEC 7.4), a 404 to any other; the files are
        a computed answer behind a role on the project, like asking for the
        computation (`_handle_compare`).

        The files get the year: both ends are always commits. Pointers are
        refused, as on the POST, because the cache is filed under the names
        asked with; the client resolves `latest` from `builds.json` first, and
        `dev` has no commit id.
        """
        if name is None and not access:
            return self._closed_project(pid, True, with_body)
        # The role first for the files, and BEFORE the ids are looked at,
        # for the reason `_serve_jobs` gives: a caller without one must not be
        # able to tell "no such revision" from "wrong token".
        if name is not None and self._require(pid, NEED_READ,
                                              with_body) is None:
            return None
        for revision in (old, new):
            # The POST's check: `latest` and `dev` fail it.
            if not self.server.store.valid_build_id(revision):
                return self._error(404, "not found", with_body=with_body)

        if name is None:
            return self._serve_compare_page(pid, old, new, trailing_slash,
                                            with_body)
        if name not in COMPARE_FILES:
            # A whitelist, so the answer never depends on what is on disk.
            return self._error(404, "not found", with_body=with_body)
        view = (parse_qs(query).get("v") or [None])[0]
        try:
            entry = self.server.store.compare_dir(pid, old, new, view)
        except ValueError:
            # No `?v=`, or a name no entry could be filed under
            # (`store.valid_view_id`). A plain 404: the page asks the POST
            # next, which explains the name.
            return self._error(404, "not found", with_body=with_body)
        # Uncomputed means a missing file and a 404. The year is safe: both
        # ends are commits. Private, because it is behind a role.
        return self._send_file(entry / name, CACHE_IMMUTABLE_PRIVATE,
                               with_body)

    def _serve_compare_page(self, pid: str, old: str, new: str,
                            trailing_slash: bool, with_body: bool):
        """The shell, once both ends of the pair are really there.

        Existence is decided by each revision's meta.json, as in
        `_serve_build_page`; whether the comparison is computed is asked by
        the page, behind the token.

        The same bytes as `<a>`'s build page: the bundle reads the pathname as
        build `<a>` compared against `<b>` (`pageFrom` in ui/src/hub.js).
        """
        if not trailing_slash:
            # The viewer fetches relative to its own directory.
            return self._redirect(f"/project/{pid}/{old}/compare/{new}/",
                                  with_body)
        for revision in (old, new):
            try:
                self.server.store.resolve_inside(
                    self.server.store.build_meta_path(pid, revision))
            except (OSError, ValueError):
                return self._error(404, "not found", with_body=with_body)
        return self._serve_page(render.build_page_html, with_body)

    # -- comment queue, read side ----------------------------------
    def _serve_comments(self, rest: list[str], query: str, with_body: bool):
        """Everything under GET /api/v1/comments (SPEC 7A.2).

        The account is checked BEFORE the shape of the request is, so a caller
        without one cannot use the difference between 403 and 404 to find out
        which comment ids exist; a comment is then shown to an account with a
        role on its project, and to no other, as one that is not there.
        """
        login = self._require(None, NEED_ACCOUNT, with_body)
        if login is None:
            return None

        if not rest:
            return self._serve_comment_list(query, with_body, login)

        cid = rest[0]
        if len(rest) > 2 or (len(rest) == 2
                             and rest[1] not in (PHOTO_KIND, SHOT_KIND)):
            return self._error(404, "not found", with_body=with_body)
        record = self.server.comment_store.get(cid)
        if record is None:
            return self._error(404, "not found", with_body=with_body)
        if not self._require_role(login, record["pid"], NEED_READ, with_body):
            return None
        if len(rest) == 1:
            return self._json(200, record, CACHE_NONE, with_body=with_body)
        return self._serve_attachment(cid, rest[1], with_body)

    def _serve_comment_list(self, query: str, with_body: bool, login: str):
        params = parse_qs(query, keep_blank_values=False)
        project = (params.get("project") or [None])[0]
        status = (params.get("status") or [None])[0]
        since = (params.get("since") or [None])[0]
        if project is not None and not self.server.store.valid_pid(project):
            return self._error(422, "invalid project", with_body=with_body)
        if status is not None and status not in ("open", "resolved"):
            return self._error(422, "invalid status", with_body=with_body)
        if since is not None:
            since = normalize_since(since)
            if since is None:
                return self._error(
                    422, "invalid since: expected an ISO-8601 timestamp",
                    with_body=with_body)
        records = self.server.comment_store.list(project=project,
                                                 status=status, since=since)
        if login != self.server.settings.hub_admin:
            roles = self.server.accounts.roles_of(login)
            records = [record for record in records
                       if record["pid"] in roles]
        return self._json(200, {"comments": records}, CACHE_NONE,
                          with_body=with_body)

    def _serve_attachment(self, cid: str, kind: str, with_body: bool):
        """An uploaded photo, or the viewer's render of the frame.

        Bytes that arrived outside the archive rules: the content type comes
        from the closed set above, never the request, plus
        `Content-Disposition: attachment`. Not cached.

        `O_NOFOLLOW` guards against a mistake, not an attacker: builds can
        write `data/comments/`, and a stray symlink in a model would otherwise
        make the hub serve another file under this URL.
        """
        path = self.server.comment_store.attachment(cid, kind)
        if path is None:
            return self._error(404, "not found", with_body=with_body)
        ctype = ATTACHMENT_CONTENT_TYPES.get(path.suffix.lower())
        if ctype is None:
            return self._error(404, "not found", with_body=with_body)
        try:
            with open(path, "rb", opener=lambda p, f: os.open(
                    p, f | os.O_NOFOLLOW)) as handle:
                data = handle.read()
        except OSError:
            return self._error(404, "not found", with_body=with_body)
        return self._send(200, data, ctype, CACHE_NONE,
                          {"Content-Disposition": "attachment"}, with_body)

    # -- the stored proposal, read side ----------------------------
    def _serve_proposal(self, rest: list[str], with_body: bool):
        """GET /api/v1/proposals/<pid> — this project's one proposal.

        The account is checked before the shape of the request, as in
        `_serve_comments`, and then the role on the project. A missing
        proposal and an invalid id get the same 404; the id is checked before
        it touches the store's root.
        """
        login = self._require(None, NEED_ACCOUNT, with_body)
        if login is None:
            return None
        if len(rest) != 1 or not self.server.store.valid_pid(rest[0]):
            return self._error(404, "not found", with_body=with_body)
        if not self._require_role(login, rest[0], NEED_READ, with_body):
            return None
        record = self.server.proposal_store.get(rest[0])
        if record is None:
            return self._error(404, "not found", with_body=with_body)
        return self._json(200, record, CACHE_NONE, with_body=with_body)

    # -- who is asking, and what they may do -------------------------
    def _identify(self, basic: bool = False):
        """`(login, session hash or None)` of the request, `(None, None)` when
        it carries no account.

        `TOKEN_HEADER` first: a personal token as it is, or a browser sign-in.
        A session there is answered with the cookie that carries it
        (`session_cookie`); a personal token, which machines use, is not.
        When the header is present it alone decides, and an unknown value
        means no account without a look at the cookie.

        Only when it is absent: for `basic` (the requests under `/git/`),
        `Authorization: Basic`, whose password is a personal token and whose
        login is not looked at; and otherwise the cookie, on GET and HEAD
        only. A write needs the header, so a page of another site cannot change
        anything as the browser that signed in, and `/git/` is left out
        because a GET there may start a repository, which `SameSite=Lax` lets
        a link from another site send. A cookie that names no session is
        answered with its erasure. The order matters: the client `hammerola`
        sends its header and, behind a password proxy, the proxy's
        `Authorization` as well, which is then not read at all.
        """
        accounts = self.server.accounts
        presented = self.headers.get(TOKEN_HEADER, "").strip()
        if presented:
            login, session = accounts.identify(presented)
            if session is not None:
                self._cookie = session_cookie(presented)
            return login, session
        if basic:
            password = _basic_password(self.headers.get("Authorization", ""))
            if password:
                return accounts.login_of_token(password), None
            return None, None
        if self.command in ("GET", "HEAD"):
            held = render.cookie_value(self.headers.get("Cookie", ""),
                                       SESSION_COOKIE)
            if held:
                login, session = accounts.identify_session(held)
                if session is None:
                    self._cookie = CLEAR_SESSION_COOKIE
                return login, session
        return None, None

    def _account(self) -> str | None:
        return self._identify()[0]

    def _role(self, login: str, pid: str) -> str | None:
        """`login`'s role on `pid`: `admin` for the hub's admin, else
        `read`, `write` or None."""
        if login == self.server.settings.hub_admin:
            return ROLE_ADMIN
        return self.server.accounts.role_of(login, pid)

    def _refuse(self, reason: str, login: str | None = None):
        who = "" if login is None else f" by {login}"
        logger.warning(f"refused: {reason}{who} from {self.address_string()} "
                       f"for {self.path.split('?', 1)[0]}")

    def _require(self, pid: str | None, need: str, with_body: bool = True,
                 close: bool = False) -> str | None:
        """The login of the request when it may do `need` on `pid`; else the
        refusal is written and this returns None.

        The order is the same on every closed route: an account (403 without
        one), then the project, then the role on it (404 without any, so a
        project nobody may see looks like one that is not there; 403 when
        `read` is not enough). `pid` is None for `account` and `admin`.
        `close` for the verbs that carry a body: refusing before reading it
        leaves the remains on the socket, and on a keep-alive connection
        those would be parsed as the next request.

        The account is left on the request as `_login`, and its browser
        sign-in (a hash, None for a personal token) as `_session`, so a route
        that needs them again does not look them up a second time.
        """
        login, self._session = self._identify()
        if login is None:
            self._refuse("bad or missing token")
            self._error(TOKEN_REFUSED_STATUS,
                        f"invalid or missing {TOKEN_HEADER}",
                        {"Connection": "close"} if close else None,
                        with_body=with_body)
            return None
        self._login = login
        if self._require_role(login, pid, need, with_body, close):
            return login
        return None

    def _require_role(self, login: str, pid: str | None, need: str,
                      with_body: bool = True, close: bool = False) -> bool:
        """The second half of `_require`, for a route that learns its project
        from a record after the account is known."""
        extra = {"Connection": "close"} if close else None
        if need == NEED_ACCOUNT:
            return True
        if need == NEED_ADMIN:
            if login == self.server.settings.hub_admin:
                return True
            self._refuse("not the admin", login)
            self._error(403, ADMIN_ONLY_ERROR, extra, with_body=with_body)
            return False
        role = self._role(login, pid)
        if role is None:
            self._refuse(f"no role on {pid}", login)
            self._error(404, "not found", extra, with_body=with_body)
            return False
        if ROLE_RANK[role] < ROLE_RANK[need]:
            self._refuse(f"{role} is not enough on {pid}", login)
            self._error(403, READ_ONLY_ERROR, extra, with_body=with_body)
            return False
        return True

    def do_POST(self):
        try:
            return self._handle_post()
        except (BrokenPipeError, ConnectionResetError):
            # The client went away mid-upload: ordinary, not a traceback.
            logger.info("request aborted: the client closed the connection")
            self.close_connection = True
            return None
        except sqlite3.Error:
            return self._database_failed()

    def _handle_post(self):
        path, _, query = self.path.partition("?")
        segments = self._split(path)

        for pattern, call in POST_ROUTES:
            rest = _route_rest(pattern, segments)
            if rest is not None:
                return call(self, rest, query, path.endswith("/"), True)
        return self._error(404, "not found", {"Connection": "close"})

    def _hook_answer(self, hook: str):
        """What `_handle_pre_receive` and `_handle_post_receive` share: check
        the secret, read and check the call, and start the text answer.
        -> `(request, say)`, or None when the call was answered with an error.

        Behind the secret this process made at start, which only git's
        environment carries, so a stray request on the loopback cannot publish;
        no account's token reaches git. The answer is text, written as the push
        goes; `say` writes one line of it.
        """
        presented = self.headers.get(HOOK_SECRET_HEADER, "")
        if not hmac.compare_digest(presented.encode("utf-8"),
                                   self.server.hook_secret.encode("utf-8")):
            logger.warning(f"refused: a {hook} call without this hub's "
                           f"secret from {self.address_string()}")
            self._error(TOKEN_REFUSED_STATUS, "not this hub's hook",
                        {"Connection": "close"})
            return None
        body = self._take_body(MAX_HOOK_BODY_BYTES,
                               too_large="the hook's call is too large")
        if body is None:
            return None
        try:
            request = prereceive.parse(body, self.server.store)
        except ValueError as error:
            self._error(400, str(error), {"Connection": "close"})
            return None

        self.send_response(200)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Cache-Control", CACHE_NONE)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Connection", "close")
        self.end_headers()
        self.close_connection = True
        present = True

        def say(line: str) -> None:
            # The push goes on to its end whether the hook still reads or not,
            # as `githttp.serve` lets it.
            nonlocal present
            if not present:
                return
            try:
                self.wfile.write(line.encode("utf-8", "replace") + b"\n")
                self.wfile.flush()
            except OSError:
                present = False

        return request, say

    def _handle_pre_receive(self):
        """POST /internal/pre-receive — the hook of a push asking whether it
        may go in (`githooks/pre-receive`).

        The answer is the push as it goes — building, the build's log,
        published or the refusal — and its last line is the verdict
        (`prereceive.VERDICT`).
        """
        answer = self._hook_answer("pre-receive")
        if answer is None:
            return None
        request, say = answer
        try:
            accepted = prereceive.run(self.server.store, self.server.jobs,
                                      self.server.builds,
                                      self.server.comment_store,
                                      self.server.mirror, request, say)
        except Exception:
            logger.exception(f"push {request.pid}: the hook could not be "
                             f"answered")
            say("the hub failed while answering this push")
            accepted = False
        say(prereceive.VERDICT
            + (prereceive.ACCEPTED if accepted else prereceive.REFUSED))
        return None

    def _handle_post_receive(self):
        """POST /internal/post-receive — the hook telling the hub which refs
        git has written (`githooks/post-receive`).

        The answer is the call of each branch's `published()` and its log, and
        has no verdict: the push is in, and nothing here can refuse it.
        """
        answer = self._hook_answer("post-receive")
        if answer is None:
            return None
        request, say = answer
        try:
            prereceive.run_after(self.server.store, self.server.jobs,
                                 self.server.builds, request, say)
        except Exception:
            logger.exception(f"push {request.pid}: the refs it wrote could "
                             f"not be announced")
            say("the hub failed while announcing this push")
        return None

    def _handle_compare(self, rest: list[str]):
        """POST /api/v1/compare/<pid>/<old>/<new> — 202 and a job.

        The comparison runs in a child, like a build: importing the CAD kernel
        costs ~450 MB resident, which the hub must not pay. The job's log is
        the report.

        The account is checked before the segments, as in `_serve_jobs`, and
        the role on the project before the revisions are looked at.

        Revisions are path segments, no body. `latest` and `dev` are refused:
        clients resolve them first (`hammerola/revdiff.py`, `commitOf` in
        ui/src/HammerolaViewer.jsx), since a result cached under a moving name
        would go stale (`store.compare_dir`).

        An optional fourth segment names a view: the job then also builds and
        caches the scene for `/project/<pid>/<old>/compare/<new>/`.
        `hammerola diff --material` omits it and reads only the log.

        Every reply closes the connection: this handler reads no body, and
        unread bytes on an HTTP/1.1 connection would be parsed as the next
        request.
        """
        login = self._require(None, NEED_ACCOUNT, close=True)
        if login is None:
            return None
        if len(rest) not in (3, 4):
            return self._error(404, "not found", {"Connection": "close"})
        pid, old, new = rest[:3]
        view = rest[3] if len(rest) == 4 else None
        if not self.server.store.valid_pid(pid):
            return self._error(404, "not found", {"Connection": "close"})
        if not self._require_role(login, pid, NEED_READ, close=True):
            return None
        if not (self.server.store.valid_build_id(old)
                and self.server.store.valid_build_id(new)):
            return self._error(404, "not found", {"Connection": "close"})
        for revision in (old, new):
            if not self.server.store.build_dir(pid, revision).is_dir():
                return self._error(404, "not found", {"Connection": "close"})
        if view is not None:
            # Asked of the store, which names the cache entry. A 422 with a
            # sentence (VIEW_NOT_NAMEABLE_ERROR), so the author knows to
            # rename the view; the caller's bytes are not echoed.
            if not self.server.store.valid_view_id(view):
                return self._error(
                    422, VIEW_NOT_NAMEABLE_ERROR, {"Connection": "close"})
            # The view must be in both revisions, or the job would certainly
            # fail. A 404 with a sentence, since the panel prints the body.
            for revision in (old, new):
                document = (self.server.store.build_dir(pid, revision)
                            / f"{view}.json")
                if not document.is_file():
                    return self._error(404, VIEW_NOT_IN_BOTH_ERROR,
                                       {"Connection": "close"})

        # The job is filed under the newer revision; both are in the log's
        # first line (`jobs._compare_and_record`).
        record = self.server.jobs.create(pid, new)
        job_id = record["id"]
        outcome = self.server.builds.submit(
            CompareTask(job_id=job_id, pid=pid, old=old, new=new,
                        view=view))
        if outcome == SUBMIT_QUEUE_FULL:
            # Failed rather than left `queued`.
            self.server.jobs.finish(job_id, state=STATE_FAILED, code=503,
                                    error=QUEUE_FULL_ERROR)
            logger.warning(
                f"compare {pid} {old} -> {new} refused: the build queue is "
                f"full")
            return self._json(
                503, {"error": QUEUE_FULL_ERROR}, CACHE_NONE,
                {"Retry-After": str(QUEUE_FULL_RETRY_AFTER_SECONDS),
                 "Connection": "close"})
        if outcome != SUBMIT_ACCEPTED:
            # The hub is stopping, and the JOB has already been answered by
            # the drain or by `submit` itself — so nothing is written over
            # it here.
            logger.warning(
                f"compare {pid} {old} -> {new} refused: the hub is stopping")
            return self._json(503, {"error": STOPPED_ERROR}, CACHE_NONE,
                              {"Connection": "close"})

        status_url = f"/api/v1/jobs/{job_id}"
        logger.info(f"compare {pid} {old} -> {new}: queued as job {job_id}")
        return self._json(
            202,
            {"job": job_id, "status_url": status_url,
             "log_url": f"{status_url}/log"},
            CACHE_NONE, {"Location": status_url, "Connection": "close"})

    def _handle_inspect(self, kind: str, rest: list[str]):
        """POST /api/v1/snapshot|measure/<pid>/<build> — 202 and a job.

        `<build>` is a revision, or `latest` or `dev` of the default variant;
        `<pid>/v/<variant>/<pointer>` is another variant's pointer. A pointer is
        taken, unlike in a comparison, because nothing is cached under its
        name; `latest` is followed here, so the job reads the revision it
        pointed at when asked, while `dev` is read where it stands.

        The account first, then the role on the project, then the body, then
        the build and what the body asks of it (`inspection`). The work runs in a child, as a comparison's does
        (`jobs.InspectTask`). Every reply closes the connection, as
        `_handle_compare`'s.
        """
        close = {"Connection": "close"}
        login = self._require(None, NEED_ACCOUNT, close=True)
        if login is None:
            return None
        if rest and not self._require_role(login, rest[0], NEED_READ,
                                           close=True):
            return None
        body = self._take_body(MAX_INSPECT_BODY_BYTES,
                               too_large="the request is too large")
        if body is None:
            return None
        located = self._inspected_build(rest)
        if located is None:
            return self._error(404, NO_SUCH_BUILD_ERROR, close)
        pid, revision, directory = located
        try:
            meta = json.loads((directory / BUILD_META_FILE).read_bytes())
        except (OSError, ValueError):
            return self._error(404, NO_SUCH_BUILD_ERROR, close)
        try:
            payload = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            return self._error(422, "the body is not valid JSON", close)
        try:
            asked = inspection(kind, payload, meta if isinstance(meta, dict)
                               else {})
        except InspectRefused as refusal:
            return self._error(refusal.status, str(refusal), close)

        record = self.server.jobs.create(pid, revision)
        job_id = record["id"]
        outcome = self.server.builds.submit(InspectTask(
            job_id=job_id, pid=pid, revision=revision, build_dir=directory,
            kind=kind, **asked))
        if outcome == SUBMIT_QUEUE_FULL:
            self.server.jobs.finish(job_id, state=STATE_FAILED, code=503,
                                    error=QUEUE_FULL_ERROR)
            logger.warning(f"{kind} {pid} {revision} refused: the build queue "
                           f"is full")
            return self._json(
                503, {"error": QUEUE_FULL_ERROR}, CACHE_NONE,
                {"Retry-After": str(QUEUE_FULL_RETRY_AFTER_SECONDS),
                 "Connection": "close"})
        if outcome != SUBMIT_ACCEPTED:
            logger.warning(f"{kind} {pid} {revision} refused: the hub is "
                           f"stopping")
            return self._json(503, {"error": STOPPED_ERROR}, CACHE_NONE, close)

        status_url = f"/api/v1/jobs/{job_id}"
        logger.info(f"{kind} {pid} {revision}: queued as job {job_id}")
        return self._json(
            202,
            {"job": job_id, "status_url": status_url,
             "log_url": f"{status_url}/log", "view": asked["view"]},
            CACHE_NONE, {"Location": status_url, "Connection": "close"})

    def _inspected_build(self, rest: list[str]):
        """`(pid, revision, directory)` of the build a snapshot, a measurement
        or a request for its code names, or None when this hub holds no such
        build.

        `revision` is what the job is filed under: the commit `latest` points
        at, a revision's own name, or `dev`.
        """
        store = self.server.store
        if len(rest) == 2:
            pid, variant, name = rest[0], MAIN_BRANCH, rest[1]
        elif (len(rest) == 4 and rest[1] == VARIANT_SEGMENT
              and rest[3] in POINTER_NAMES):
            pid, variant, name = rest[0], rest[2], rest[3]
        else:
            return None
        if not (store.valid_pid(pid) and store.valid_variant(variant)):
            return None
        if name in POINTER_NAMES:
            directory = store.pointer_dir(pid, variant, name)
        elif store.valid_build_id(name):
            directory = store.build_dir(pid, name)
        else:
            return None
        try:
            directory = store.resolve_inside(directory)
        except (OSError, ValueError):
            return None
        if not directory.is_dir():
            return None
        return pid, (DEV_LINK if name == DEV_LINK else directory.name), \
            directory

    # -- build jobs ------------------------------------------------
    def _serve_jobs(self, rest: list[str], with_body: bool):
        """GET /api/v1/jobs/<id>[/log] — for whoever may read the project the
        job belongs to (SPEC 8A.2).

        The account is checked before the id, so 403 vs 404 reveals nothing;
        a job of a project the account has no role on is as absent as one
        that never was.
        """
        login = self._require(None, NEED_ACCOUNT, with_body)
        if login is None:
            return None
        if not rest or len(rest) > 2:
            return self._error(404, "not found", with_body=with_body)
        if len(rest) == 2 and rest[1] not in ("log", SNAPSHOT_NAME):
            return self._error(404, "not found", with_body=with_body)

        job_id = rest[0]
        record = self.server.jobs.get(job_id)
        if record is None:
            return self._error(404, "not found", with_body=with_body)
        if not self._require_role(login, record["pid"], NEED_READ, with_body):
            return None

        if len(rest) == 2 and rest[1] == SNAPSHOT_NAME:
            # What a snapshot job drew, in its own directory; 404 until the
            # job has written it, and for a job of any other kind.
            try:
                picture = self.server.jobs.snapshot_path(job_id).read_bytes()
            except OSError:
                return self._error(404, "not found", with_body=with_body)
            return self._send(200, picture, "image/png", CACHE_NONE,
                              with_body=with_body)

        if len(rest) == 2:
            # text/plain, never HTML: output the model produced, on an origin
            # serving other people's builds.
            return self._send(
                200, (self.server.jobs.log(job_id) or "").encode("utf-8"),
                "text/plain; charset=utf-8", CACHE_NONE,
                with_body=with_body)

        payload = dict(record)
        payload["log_url"] = f"/api/v1/jobs/{job_id}/log"
        return self._json(200, payload, CACHE_NONE, with_body=with_body)

    # -- the log of a revision -------------------------------------
    def _serve_build_log(self, rest: list[str], with_body: bool):
        """GET /api/v1/logs/<pid>/<revision> — what its build printed.

        The revision's own `.build.log`; 404 when there is none, and for every
        malformed id. The account is checked first, as on every private route,
        then the role on the project.
        """
        login = self._require(None, NEED_ACCOUNT, with_body)
        if login is None:
            return None
        store = self.server.store
        if len(rest) != 2 or not store.valid_pid(rest[0]):
            return self._error(404, "not found", with_body=with_body)
        if not self._require_role(login, rest[0], NEED_READ, with_body):
            return None
        if not store.valid_build_id(rest[1]):
            return self._error(404, "not found", with_body=with_body)
        try:
            raw = store.build_log_path(rest[0], rest[1]).read_bytes()
        except OSError:
            return self._error(404, "not found", with_body=with_body)
        # text/plain, never HTML: output the model produced.
        return self._send(200, raw, "text/plain; charset=utf-8", CACHE_NONE,
                          with_body=with_body)

    # -- the code of a build ---------------------------------------
    def _serve_source(self, rest: list[str], query: str, with_body: bool):
        """GET /api/v1/source/<pid>/<build>[?path=<file>] — the files of the
        project directory the build was made from (`Store.source_tree`).

        The build is named as a snapshot names it (`_inspected_build`). Without
        `path`, `{"files": [{"path", "size"}, ...]}`; with it, that file's
        bytes as an attachment. `path` is looked up in that list and never
        handed to git, so no revision syntax of git's reaches it. The account
        first, as on every private route, then the role on the project.
        """
        login = self._require(None, NEED_ACCOUNT, with_body)
        if login is None:
            return None
        if rest and not self._require_role(login, rest[0], NEED_READ,
                                           with_body):
            return None
        store = self.server.store
        located = self._inspected_build(rest)
        if located is None:
            return self._error(404, NO_SUCH_BUILD_ERROR, with_body=with_body)
        pid, _revision, directory = located
        tree = store.source_tree(pid, directory)
        if tree is None:
            return self._error(404, NO_SOURCE_ERROR, with_body=with_body)
        files = store.source_files(pid, tree)
        asked = parse_qs(query, keep_blank_values=True).get("path")
        if asked is None:
            return self._json(200, {"files": [
                {"path": path, "size": size} for path, size, _sha in files]},
                CACHE_NONE, with_body=with_body)
        blob = next((sha for path, _size, sha in files if path == asked[0]),
                    None)
        if blob is None:
            return self._error(404, NO_SOURCE_FILE_ERROR, with_body=with_body)
        return self._send(200, store.source_blob(pid, blob), OCTET_TYPE,
                          CACHE_NONE, {"Content-Disposition": "attachment"},
                          with_body)

    def _handle_blob(self, pid: str):
        """POST /api/v1/source/<pid>/blob — the body, as one file's bytes, into
        the project's repository: 200 `{"blob": <sha>}`, which a commit names
        (`_handle_commit`).

        The role on the project, then its existence, then the body, which goes to a file on
        the volume as it arrives, under the deadline a push's body has, and
        from there into git (`Store.write_blob`): a file may be big, and
        nothing here holds it in memory. No ceiling on its size, as a push has
        none. A blob no commit names stays in the repository, unreachable.
        """
        close = {"Connection": "close"}
        if self._require(pid, NEED_WRITE, close=True) is None:
            return None
        store = self.server.store
        if not (store.valid_pid(pid) and store.repo_dir(pid).is_dir()):
            return self._error(404, "not found", close)
        length = self._body_length()
        if length is None:
            return None
        temporary = store.root / f"{JSON_TMP_PREFIX}blob-{uuid.uuid4().hex}"
        try:
            with temporary.open("wb") as sink:
                problem = self._copy_body(length, sink.write)
            if problem is not None:
                status, message = problem
                return self._error(status, message, close)
            blob = store.write_blob(pid, temporary)
        except (OSError, subprocess.CalledProcessError):
            logger.exception(f"blob {pid}: the body could not be stored")
            return self._error(500, "internal error", close)
        finally:
            temporary.unlink(missing_ok=True)
        return self._json(200, {"blob": blob})

    def _handle_commit(self, pid: str):
        """POST /api/v1/source/<pid>/commit — the changes the Files window made
        to the project's files, committed to a variant's branch
        (`prereceive.commit_changes`): 202 and a job, whose end the page
        follows at `/api/v1/jobs/<id>`; 200 `already` when the branch has them
        all; 409 with the conflicting paths; 422 and the reason otherwise.

        The role on the project first, then the body (JSON, a megabyte at
        most), then the project's existence, then the variant and the changes.
        """
        if self._require(pid, NEED_WRITE, close=True) is None:
            return None
        body = self._take_body(MAX_HOOK_BODY_BYTES,
                               too_large="the commit's body is too large")
        if body is None:
            return None
        try:
            request = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            return self._error(422, "body is not valid JSON")
        if not isinstance(request, dict):
            return self._error(422, "body must be a JSON object")
        store = self.server.store
        if not (store.valid_pid(pid) and store.repo_dir(pid).is_dir()):
            return self._error(404, "not found")
        status, answer = prereceive.commit_changes(
            store, self.server.jobs, self.server.builds, self.server.mirror,
            pid, request)
        return self._json(status, answer)

    # -- the git server --------------------------------------------
    def _serve_git(self, method: str, rest: list[str], query: str,
                   with_body: bool):
        """Everything under /git/: each project's repository, by git itself.

        The account first, before the shape of the request, as on every
        private route; here a personal token may also arrive as the password of
        `Authorization: Basic` (`_identify`). Then the request, whose service
        says the role (`upload-pack` reads, `receive-pack` writes), then
        `ensure_repo`. Only the three requests of the smart protocol reach
        `git http-backend` (`githttp.smart_request`); everything else under
        /git/, the dumb protocol's files included, is a 404. Every
        answer closes the connection: a git answer has no length, and a
        refusal may leave a body unread.

        The refusals are `text/plain`, one sentence, which git prints as
        `remote: ...`. Without any `TOKEN_HEADER` the refusal is a 401 with a
        Basic challenge, which is what makes plain git ask for a password; with
        a wrong one it is a 403, since the client `hammerola` is already
        configured and a prompt would end in an obscure `could not read
        Username` for an agent with no terminal. A project that is not there
        is started by the admin's push alone, and `ensure_repo` is not called
        for anybody else.
        """
        close = {"Connection": "close"}
        login, _session = self._identify(basic=True)
        if login is None:
            self._refuse("bad or missing token")
            if self.headers.get(TOKEN_HEADER, "").strip():
                return self._git_refusal(403, GIT_NO_TOKEN_TEXT, with_body)
            return self._git_refusal(401, GIT_NO_TOKEN_TEXT, with_body,
                                     {"WWW-Authenticate": GIT_CHALLENGE})
        request = githttp.smart_request(method, rest, query)
        if request is None:
            return self._error(404, "not found", close, with_body=with_body)
        need = NEED_WRITE if request.service == githttp.RECEIVE_PACK \
            else NEED_READ
        store = self.server.store
        admin = login == self.server.settings.hub_admin
        repo_exists = store.repo_dir(request.pid).is_dir()
        if repo_exists or not admin:
            role = self._role(login, request.pid) if repo_exists else None
            if role is None:
                self._refuse(f"no role on {request.pid}", login)
                return self._git_refusal(404, GIT_NO_ROLE_TEXT, with_body)
            if ROLE_RANK[role] < ROLE_RANK[need]:
                self._refuse(f"{role} is not enough on {request.pid}", login)
                return self._git_refusal(403, READ_ONLY_ERROR, with_body)
        length = 0
        if method == "POST":
            if self.headers.get("Transfer-Encoding", "").strip().lower() \
                    == "chunked":
                length = None
            else:
                length = self._body_length()
                if length is None:
                    return None
        try:
            self.server.store.ensure_repo(request.pid)
            code = githttp.serve(
                self, request, self.server.store.repos_dir, length,
                BODY_DEADLINE_SECONDS,
                githttp.hook_environment(self.server.server_address[1],
                                         self.server.hook_secret))
        except (OSError, subprocess.CalledProcessError):
            logger.exception(f"git {request.pid}: git could not be started")
            return self._error(500, "internal error", close)
        if code != 0:
            logger.warning(f"git {request.pid}: git http-backend exited {code}")
        githttp.end_of_request(self.server.store, request, self.server.mirror)
        return None

    def _git_refusal(self, status: int, text: str, with_body: bool,
                     extra: dict | None = None):
        """A refusal under `/git/`: the sentence as `text/plain`, and the
        connection closed."""
        self._send(status, text.encode("utf-8"), "text/plain; charset=utf-8",
                   CACHE_NONE, {"Connection": "close", **(extra or {})},
                   with_body)
        self.close_connection = True
        return None

    # -- the project itself: rename, and remove ---------------------
    def _handle_rename(self, pid: str):
        """POST /api/v1/projects/<pid>/title — the TITLE and nothing else.

        No route changes an id (SPEC 3.1): every permanent URL is built from
        it. The role on the project is checked first; a missing project, an
        invalid id and a project the account has no role on get the same 404.
        """
        if self._require(pid, NEED_WRITE, close=True) is None:
            return None
        body = self._take_body(MAX_TITLE_BODY_BYTES,
                               too_large="title body is too large")
        if body is None:
            return None
        try:
            payload = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            return self._error(422, "body is not valid JSON")
        if not isinstance(payload, dict):
            return self._error(422, "body must be a JSON object")
        try:
            # The same rule a build's own title goes through.
            title = render.project_title(payload.get("title"))
        except ValueError as error:
            return self._error(422, str(error))

        # Validated before the project is looked up, so no refusal above
        # reveals whether it exists.
        if not self.server.store.valid_pid(pid) or \
                not self.server.store.set_title(pid, title):
            return self._error(404, "not found")
        logger.info(f"project {pid} renamed")
        return self._json(200, {"pid": pid, "title": title})

    def _handle_names(self, pid: str):
        """POST /api/v1/projects/<pid>/names — a name changed on the page:
        `{"variant": <branch>, "kind": "project" | "variant" | "view" |
        "document", "id": <the view's or the document's id>, "name": ...}`;
        the project's name goes on `main` whatever `variant` says.

        Committed into project.json on the variant's branch and published
        before the answer, as a copy of a build of the tip's project with the
        name rewritten, or built where neither the tip's own build nor the
        variant's `latest` holds that tree (`prereceive.commit_name`): 200 with the commit and the revision's
        address, 422 with the build's error. No id changes, as on `/title`.
        The role on the project is checked first, then the body, then whether
        the project and the variant exist.
        """
        if self._require(pid, NEED_WRITE, close=True) is None:
            return None
        body = self._take_body(MAX_TITLE_BODY_BYTES,
                               too_large="names body is too large")
        if body is None:
            return None
        try:
            payload = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            return self._error(422, "body is not valid JSON")
        if not isinstance(payload, dict):
            return self._error(422, "body must be a JSON object")
        kind, item = payload.get("kind"), payload.get("id")
        if kind not in RENAMED_KINDS:
            return self._error(
                422, f"`kind` must be one of {', '.join(RENAMED_KINDS)}")
        if kind in ("view", "document") and not isinstance(item, str):
            return self._error(422, f"`id` must name the {kind}")
        try:
            # Every kind's own rule (`render.project_title`, `variant_label`,
            # `view_name`) is this one, worded for the body's field.
            name = render.name_text(payload.get("name"), "name")
        except ValueError as error:
            return self._error(422, str(error))
        store = self.server.store
        # The project's name goes on the default variant whichever the page
        # shows: the front page's card and the title a rename of `/title`
        # left (`Store.clear_title`) follow that one.
        variant = MAIN_BRANCH if kind == "project" else payload.get("variant")
        if not (store.valid_pid(pid) and store.valid_variant(variant)
                and store.repo_dir(pid).is_dir()):
            return self._error(404, "not found")
        status, answer = prereceive.commit_name(
            store, self.server.jobs, self.server.builds, pid, variant, kind,
            item, name)
        if status != 200:
            return self._error(status, answer)
        self.server.mirror.schedule(pid)
        return self._json(200, answer)

    def do_DELETE(self):
        try:
            return self._handle_delete()
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True
            return None
        except sqlite3.Error:
            return self._database_failed()

    def _handle_delete(self):
        """DELETE /api/v1/projects/<pid> — the whole project, all of it,
        and DELETE /api/v1/proposals/<pid> — the stored proposal alone.

        The only ways anything leaves the volume: there is no retention
        (SPEC 5.3) and no route removes a single build, whose URL is a
        permanent promise. Removing the project removes its builds, pointers,
        comment queue, proposal and stored code. A proposal is a working
        document nobody was given a link to, so it can be removed alone.

        The account is checked first, then the route and the body, then the id
        of the project and the role on it (each route does its own); every
        miss is the same 404. `DELETE /api/v1/accounts/<login>` and the
        members of a project go through here too (SPEC 7.5).
        """
        if self._require(None, NEED_ACCOUNT, close=True) is None:
            return None
        path, _, query = self.path.partition("?")
        segments = self._split(path)

        # Tried in order, as in `_handle_get`. The checks below run only after
        # a match, so an unknown path is a 404, not a complaint about a body.
        for pattern, call in DELETE_ROUTES:
            rest = _route_rest(pattern, segments)
            if rest is None:
                continue
            # An unread body would be parsed as the next request; refused.
            if self.headers.get("Transfer-Encoding") or \
                    (self.headers.get("Content-Length") or "0").strip() \
                    not in ("", "0"):
                return self._error(400, "this endpoint takes no body",
                                   {"Connection": "close"})
            return call(self, rest, query, path.endswith("/"), True)
        return self._error(404, "not found", {"Connection": "close"})

    def _remove_proposal(self, pid: str):
        """DELETE /api/v1/proposals/<pid> — the reader's working document.

        200 either way; the boolean says whether anything was stored.
        """
        if not self.server.store.valid_pid(pid):
            return self._error(404, "not found")
        if not self._require_role(self._login, pid, NEED_WRITE):
            return None
        return self._json(
            200, {"removed": self.server.proposal_store.remove(pid)})

    def _remove_project(self, pid: str):
        """DELETE /api/v1/projects/<pid> — the project and all of it, its
        roles included."""
        if not self.server.store.valid_pid(pid):
            return self._error(404, "not found")
        if not self._require_role(self._login, pid, NEED_WRITE):
            return None
        removed = self.server.store.remove_project(pid)
        if removed is None:
            return self._error(404, "not found")
        self.server.accounts.remove_project(pid)
        # Only for a project that existed: comments anchor to <pid>/<commit>
        # (SPEC 7A.1).
        removed["comments"] = self.server.comment_store.remove_project(pid)
        removed["proposal"] = self.server.proposal_store.remove_project(pid)
        logger.info(f"project {pid} removed: {removed}")
        return self._json(200, removed)

    # -- comment queue, write side ---------------------------------
    def _handle_comment_resolve(self, cid: str):
        """POST /api/v1/comments/<id>/resolve — the agent closing an item.

        The account, then the comment (404 when there is none), then the
        `write` role on the comment's project, then the body.
        """
        login = self._require(None, NEED_ACCOUNT, close=True)
        if login is None:
            return None
        found = self.server.comment_store.get(cid)
        if found is None:
            return self._error(404, "not found", {"Connection": "close"})
        if not self._require_role(login, found["pid"], NEED_WRITE,
                                  close=True):
            return None
        length = self.headers.get("Content-Length")
        note = None
        # The body is optional: no Content-Length means no note, not a 411
        # (`test_resolve_without_a_note_is_fine`). The shared preamble runs
        # only when there is a body, or a framing it must refuse.
        if self.headers.get("Transfer-Encoding") or (
                length and length.isdigit() and int(length) > 0):
            body = self._take_body(MAX_RESOLVE_BODY_BYTES,
                                   too_large="resolve body is too large")
            if body is None:
                return None
            try:
                payload = json.loads(body.decode("utf-8"))
            except (UnicodeDecodeError, ValueError):
                return self._error(422, "body is not valid JSON")
            if not isinstance(payload, dict):
                return self._error(422, "body must be a JSON object")
            note = payload.get("note")
        try:
            record = self.server.comment_store.resolve(cid, note)
        except CommentError as error:
            return self._error(error.status, error.message)
        if record is None:
            return self._error(404, "not found")
        logger.info(f"comment {cid} resolved")
        return self._json(200, record)

    def _handle_comment_post(self, pid: str, commit: str,
                             variant: str = None):
        """POST /api/v1/comments/<pid>/<commit> — `write` on the project (SPEC
        7A.2) — and /api/v1/comments/<pid>/v/<variant>/dev, on another
        variant's draft, with `variant`.

        The role is checked first, before the route and Content-Length, so
        no caller without one makes the hub read and parse a body (SPEC
        8A.1). Then everything refusable without reading, then the read.
        Early refusals close the connection (unread body bytes).
        """
        if self._require(pid, NEED_WRITE, close=True) is None:
            return None

        store = self.server.store
        # Commits and the local slot can be commented on (SPEC 7.6); `latest`
        # cannot, since it will name a different build tomorrow. Another
        # variant has only its slot here: its revisions are revisions.
        if variant is None:
            known = store.valid_build_id(commit) or commit == DEV_LINK
            meta = store.build_meta_path(pid, commit)
        else:
            known = (store.valid_variant(variant) and variant != MAIN_BRANCH
                     and commit == DEV_LINK)
            meta = store.pointer_dir(pid, variant, DEV_LINK) / BUILD_META_FILE
        if not store.valid_pid(pid) or not known:
            return self._error(404, "not found", {"Connection": "close"})
        # The build has to exist at write time; a comment whose build is
        # later removed stays in the queue (SPEC 7A.3).
        if not meta.is_file():
            return self._error(404, "not found", {"Connection": "close"})

        # No rate limit (SPEC 7A.4): the only callers are the project's own
        # people.
        # Everything from here down is about size.
        body = self._take_body(
            self.server.settings.comment_max_body_bytes,
            too_large="body is {length} bytes, limit is {limit}")
        if body is None:
            return None

        try:
            return self._store_comment(pid, commit, body, variant)
        except CommentError as error:
            logger.warning(
                f"comment on {pid}/{commit} refused: {error.message}")
            return self._error(error.status, error.message)
        except (BrokenPipeError, ConnectionResetError):
            raise
        except Exception:
            logger.exception(f"comment on {pid}/{commit} failed")
            return self._error(500, "internal error")

    def _store_comment(self, pid: str, commit: str, body: bytes,
                       variant: str = None):
        """Parse one multipart body and put the comment in the queue."""
        try:
            parts = parse_multipart(body,
                                    self.headers.get("Content-Type", ""))
        except MultipartError as error:
            raise CommentError(422, f"malformed form data: {error}") from error

        field = parts.get("comment")
        if field is None:
            raise CommentError(422, "the `comment` field is required")
        try:
            raw = json.loads(field.data.decode("utf-8"))
        except (UnicodeDecodeError, ValueError) as error:
            raise CommentError(
                422, f"the `comment` field is not valid JSON: {error}"
            ) from error
        payload = validate_payload(
            raw, self.server.settings.comment_max_text_chars)

        # The attachments are taken by FIELD NAME and read as bytes. Their
        # filenames and their declared content types are dropped here and go
        # no further: `comments.sniff_image` decides what they are.
        attachments = {}
        for kind in (PHOTO_KIND, SHOT_KIND):
            part = parts.get(kind)
            if part is not None and part.data:
                attachments[kind] = part.data

        record = self.server.comment_store.add(pid, commit, payload,
                                               attachments, variant=variant)
        # Only the id comes back; the text is never echoed (SPEC 7A.4). The
        # build page renders the queue as text, never markup
        # (`ui/tests/feed.test.js`); `_body_text` refuses control characters.
        return self._json(201, {"id": record["id"]})

    # -- the stored proposal, write side ---------------------------
    def _handle_proposal_post(self, pid: str):
        """POST /api/v1/proposals/<pid> — `write` on the project.

        ONE PROPOSAL PER PROJECT: this replaces whatever was stored rather
        than adding to it, which is what saving a working document means.

        The role is checked first, as in `_handle_comment_post`; early
        refusals close the connection. The project need not exist and is not
        looked up: only the validated id touches the store's root.
        """
        if self._require(pid, NEED_WRITE, close=True) is None:
            return None
        if not self.server.store.valid_pid(pid):
            return self._error(404, "not found", {"Connection": "close"})
        body = self._take_body(
            self.server.settings.proposal_max_body_bytes,
            too_large="body is {length} bytes, limit is {limit}")
        if body is None:
            return None

        try:
            payload = proposals.validate_payload(proposals.parse_body(body))
            record = self.server.proposal_store.put(pid, payload["doc"],
                                                    payload["text"],
                                                    payload["published"],
                                                    payload["view"])
        except proposals.ProposalError as error:
            logger.warning(f"proposal on {pid} refused: {error.message}")
            return self._error(error.status, error.message)
        return self._json(200, record)

    # -- accounts (SPEC 7.5) -----------------------------------------
    def _json_body(self, too_large: str):
        """The JSON object of the body, which every account route reads at
        `MAX_TITLE_BODY_BYTES` at most. None once the refusal is written."""
        body = self._take_body(MAX_TITLE_BODY_BYTES, too_large=too_large)
        if body is None:
            return None
        try:
            payload = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            self._error(422, "body is not valid JSON")
            return None
        if not isinstance(payload, dict):
            self._error(422, "body must be a JSON object")
            return None
        return payload

    def _handle_login(self):
        """POST /api/v1/login `{"login", "password", "new"?}` — the browser's
        sign-in: a session, which is then presented as `TOKEN_HEADER`.

        Open to everybody, so it answers a wrong login and a wrong password
        alike. A one-time password is taken only together with `new`, which
        becomes the password; without it nothing is used up
        (`AccountStore.sign_in`).
        """
        payload = self._json_body("login body is too large")
        if payload is None:
            return None
        login = normalize_login(payload.get("login"))
        password, new = payload.get("password"), payload.get("new")
        if (login is None or not isinstance(password, str)
                or not (new is None or isinstance(new, str))):
            return self._login_refused(login)
        token, why = self.server.accounts.sign_in(login, password, new)
        if token is not None:
            return self._json(200, {"token": token})
        if why == LOGIN_SET_PASSWORD:
            return self._json(403, {"error": "set your own password",
                                    "set_password": True})
        if why == LOGIN_TOO_SHORT:
            return self._error(422, SHORT_PASSWORD_ERROR)
        return self._login_refused(login)

    def _handle_logout(self):
        """POST /api/v1/logout — end the browser sign-in this request came
        with and erase its cookie. A personal token has no sign-in to end; the
        cookie is erased all the same."""
        if self._require(None, NEED_ACCOUNT, close=True) is None:
            return None
        if self._session is not None:
            self.server.accounts.end_session(self._session)
        self._cookie = CLEAR_SESSION_COOKIE
        return self._json(200, {}, CACHE_NONE, {"Connection": "close"})

    def _login_refused(self, login: str | None):
        self._refuse("wrong login or password", login)
        return self._error(403, "wrong login or password")

    # -- signing in with Google (SPEC 7.5, `src/googleauth.py`) -------
    def _google_redirect_uri(self) -> str:
        # The Host the request came with: the hub does not know its own public
        # address (SPEC 7.7), and Google accepts only the registered one.
        return (f"https://{self.headers.get('Host', '')}"
                f"{googleauth.CALLBACK_PATH}")

    def _serve_google_start(self, with_body: bool):
        """GET /auth/google — to Google's consent page, with the `state` and
        `nonce` of this sign-in in a cookie of this browser. 404 on a hub
        without Google."""
        settings = self.server.settings
        if not settings.google_enabled:
            return self._error(404, "not found", with_body=with_body)
        state, nonce = googleauth.new_state_and_nonce()
        return self._redirect(
            googleauth.authorization_url(settings.google_client_id,
                                         self._google_redirect_uri(), state,
                                         nonce),
            with_body, {"Set-Cookie": googleauth.set_cookie(state, nonce)})

    def _google_back(self, with_body: bool, reason: str, **fields):
        """Back to the page with `#signin=<reason>`, the cookie of the sign-in
        erased: every answer of the callback ends it."""
        fragment = urlencode({"signin": reason, **fields}, quote_via=quote)
        return self._redirect(f"/#{fragment}", with_body,
                              {"Set-Cookie": googleauth.clear_cookie()})

    def _serve_google_callback(self, query: str, with_body: bool):
        """GET /auth/google/callback?code=…&state=… — Google's answer: the ID
        token is read, the account found, and the browser sent to
        `/#session=<token>` or to `/#signin=<reason>`.

        Each refusal is a line in the log with no code, token or secret in it.
        """
        settings = self.server.settings
        if not settings.google_enabled:
            return self._error(404, "not found", with_body=with_body)
        asked = {name: values[0] for name, values in parse_qs(query).items()}
        pair = googleauth.cookie_pair(self.headers.get("Cookie", ""))
        if pair is None or not googleauth.same_value(
                pair[0], asked.get("state", "")):
            self._refuse("google sign-in: no cookie of this browser, or "
                         "another state")
            return self._google_back(with_body, googleauth.EXPIRED)
        if "error" in asked:
            self._refuse("google sign-in: cancelled at Google "
                         f"({asked['error']})")
            return self._google_back(with_body, googleauth.CANCELLED)
        try:
            sub, email = googleauth.check_id_token(
                googleauth.exchange_code(
                    asked.get("code", ""), settings.google_client_id,
                    settings.google_client_secret, self._google_redirect_uri()),
                settings.google_client_id, pair[1])
        except googleauth.GoogleUnreachable as error:
            logger.error(f"google token request failed: {error.detail}")
            return self._google_back(with_body, googleauth.UNREACHABLE)
        except googleauth.GoogleRefused as error:
            logger.error(f"google refused the token request: {error.status} "
                         f"{error.error}")
            return self._google_back(with_body, googleauth.GOOGLE_REFUSED,
                                     error=error.error)
        except googleauth.IdTokenRefused as error:
            self._refuse(f"google sign-in: id_token failed {error.check}")
            return self._google_back(with_body, googleauth.REFUSED)
        token, why = self.server.accounts.sign_in_google(sub, email)
        if why == GOOGLE_NO_ACCOUNT:
            self._refuse(f"google sign-in: no account for {email}")
            return self._google_back(with_body, googleauth.NO_ACCOUNT,
                                     email=email)
        if why == GOOGLE_OTHER_ACCOUNT:
            self._refuse("google sign-in: the account is bound to another "
                         "Google account", email)
            return self._google_back(with_body,
                                     googleauth.OTHER_GOOGLE_ACCOUNT)
        return self._redirect(f"/#session={token}", with_body,
                              {"Set-Cookie": googleauth.clear_cookie()})

    def _serve_me(self, with_body: bool):
        """GET /api/v1/me — who this is, the personal token to show, and whether
        there is a password to ask for when it is changed (an account that only
        came in through Google has none)."""
        login = self._require(None, NEED_ACCOUNT, with_body)
        if login is None:
            return None
        return self._json(
            200, {"login": login,
                  "admin": login == self.server.settings.hub_admin,
                  "token": self.server.accounts.token_of(login),
                  "has_password": self.server.accounts.has_password(login)},
            CACHE_NONE, with_body=with_body)

    def _handle_me(self, rest: list[str]):
        """POST /api/v1/me/password and /api/v1/me/token — the asker's own
        password and personal token."""
        close = {"Connection": "close"}
        login = self._require(None, NEED_ACCOUNT, close=True)
        if login is None:
            return None
        if rest == ["token"]:
            return self._json(200, {"token":
                                    self.server.accounts.issue_token(login)},
                              CACHE_NONE, close)
        if rest != ["password"]:
            return self._error(404, "not found", close)
        payload = self._json_body("password body is too large")
        if payload is None:
            return None
        current, new = payload.get("password"), payload.get("new")
        if not isinstance(new, str):
            return self._error(422, "`new` must be the new password")
        why = self.server.accounts.change_password(login, current, new,
                                                   self._session)
        if why == LOGIN_TOO_SHORT:
            return self._error(422, SHORT_PASSWORD_ERROR)
        if why is not None:
            self._refuse("wrong password", login)
            return self._error(403, "wrong password")
        return self._json(200, {})

    def _serve_accounts(self, with_body: bool):
        """GET /api/v1/accounts — every account and its roles; the admin's."""
        if self._require(None, NEED_ADMIN, with_body) is None:
            return None
        return self._json(200, self.server.accounts.listing(), CACHE_NONE,
                          with_body=with_body)

    def _handle_accounts(self, rest: list[str]):
        """POST /api/v1/accounts `{"login"}` — a new account and its one-time
        password, shown once, to the admin who made it — and
        POST /api/v1/accounts/<login>/password, which resets one: a new
        one-time password, every browser sign-in of it gone, its token kept.
        """
        if self._require(None, NEED_ADMIN, close=True) is None:
            return None
        accounts = self.server.accounts
        if not rest:
            payload = self._json_body("account body is too large")
            if payload is None:
                return None
            login = normalize_login(payload.get("login"))
            if login is None:
                return self._error(422, INVALID_LOGIN_ERROR)
            try:
                password = accounts.create_with_one_time_password(login)
            except LoginTaken:
                return self._error(409, "this login is taken")
            logger.info(f"account {login} made")
            return self._json(200, {"login": login, "password": password})
        login = normalize_login(rest[0])
        if len(rest) != 2 or rest[1] != "password" or login is None:
            return self._error(404, "not found", {"Connection": "close"})
        password = accounts.reset_password(login)
        if password is None:
            return self._error(404, NO_SUCH_ACCOUNT_ERROR,
                               {"Connection": "close"})
        logger.info(f"password of {login} reset")
        return self._json(200, {"login": login, "password": password},
                          CACHE_NONE, {"Connection": "close"})

    def _remove_account(self, login: str):
        """DELETE /api/v1/accounts/<login> — with its roles and sign-ins. The
        admin's own account is refused: the next start would make it again."""
        if not self._require_role(self._login, None, NEED_ADMIN):
            return None
        login = normalize_login(login)
        if login == self.server.settings.hub_admin:
            return self._error(422, "the hub's admin account cannot be "
                                    "removed")
        if login is None or not self.server.accounts.delete(login):
            return self._error(404, NO_SUCH_ACCOUNT_ERROR)
        logger.info(f"account {login} removed")
        return self._json(200, {"removed": login})

    def _members_of(self, pid: str, with_body: bool = True,
                    close: bool = False, login: str | None = None) -> bool:
        """`write` on a project that is there: what the routes of a project's
        members and of its guest view need. Answers the refusal itself.
        `login` when the route has already asked for the account."""
        extra = {"Connection": "close"} if close else None
        if login is None:
            login = self._require(None, NEED_ACCOUNT, with_body, close)
            if login is None:
                return False
        store = self.server.store
        if not store.valid_pid(pid):
            self._error(404, "not found", extra, with_body=with_body)
            return False
        if not self._require_role(login, pid, NEED_WRITE, with_body, close):
            return False
        if not store.project_exists(pid):
            self._error(404, "not found", extra, with_body=with_body)
            return False
        return True

    def _serve_members(self, pid: str, with_body: bool):
        """GET /api/v1/projects/<pid>/members — who may do what here, and
        whether guest view is on."""
        if not self._members_of(pid, with_body):
            return None
        return self._json(
            200, {"admin": self.server.settings.hub_admin,
                  "members": self.server.accounts.members(pid),
                  "guest": self.server.accounts.guest_view(pid)},
            CACHE_NONE, with_body=with_body)

    def _handle_guest(self, pid: str):
        """POST /api/v1/projects/<pid>/guest `{"on"}` — switch guest view of
        the project: while on, a page anyone with a link may open without an account."""
        if not self._members_of(pid, close=True):
            return None
        payload = self._json_body("guest body is too large")
        if payload is None:
            return None
        on = payload.get("on")
        if not isinstance(on, bool):
            return self._error(422, "`on` must be true or false")
        self.server.accounts.set_guest_view(pid, on)
        logger.info(f"guest view of {pid} is {'on' if on else 'off'}, "
                    f"by {self._login}")
        return self._json(200, {"guest": on})

    def _handle_member(self, pid: str, login: str):
        """POST /api/v1/projects/<pid>/members/<login> `{"role"}` — give an
        existing account a role, or change it."""
        if not self._members_of(pid, close=True):
            return None
        payload = self._json_body("role body is too large")
        if payload is None:
            return None
        role = payload.get("role")
        if role not in ROLES:
            return self._error(422, f"`role` must be one of {', '.join(ROLES)}")
        login = normalize_login(login)
        if login == self.server.settings.hub_admin:
            return self._error(422, "the hub's admin has access to every "
                                    "project")
        if login is None or not self.server.accounts.set_role(pid, login,
                                                              role):
            return self._error(404, NO_SUCH_ACCOUNT_ERROR)
        logger.info(f"{login} is {role} on {pid}")
        return self._json(200, {"login": login, "role": role})

    def _remove_member(self, pid: str, login: str):
        """DELETE /api/v1/projects/<pid>/members/<login> — take the role
        away."""
        if not self._members_of(pid, login=self._login):
            return None
        login = normalize_login(login)
        if login is None:
            return self._error(404, NO_SUCH_ACCOUNT_ERROR)
        self.server.accounts.remove_role(pid, login)
        logger.info(f"{login} has no role on {pid} any more")
        return self._json(200, {"removed": login})

    def _body_length(self, limit: int | None = None, *,
                     too_large: str = "") -> int | None:
        """The declared length of a body this route will read. Or None.

        None means the request has already been answered. The preamble every
        body-taking route shares; each refusal closes the connection, since
        unread body bytes would be parsed as the next request.

        `limit` and the 413 text `too_large` (formatted with `length` and
        `limit`) are the caller's; the 413 is answered without reading. A
        `limit` of None means the route has no ceiling: a push, whose body goes
        to `git http-backend` as it arrives.

        A chunked body is refused like a missing length: the length is what
        these routes read the body by. The git route alone takes a chunked
        body, and decodes it itself (`githttp.copy_chunked`).
        """
        if self.headers.get("Transfer-Encoding"):
            self._error(411, "Content-Length is required",
                        {"Connection": "close"})
            return None
        try:
            length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            self._error(411, "Content-Length is required",
                        {"Connection": "close"})
            return None
        if length < 0:
            self._error(400, "invalid Content-Length",
                        {"Connection": "close"})
            return None
        if limit is not None and length > limit:
            self._error(413, too_large.format(length=length, limit=limit),
                        {"Connection": "close"})
            return None
        return length

    def _take_body(self, limit: int, *, too_large: str) -> bytes | None:
        """The whole body, or None once the refusal has been written.

        For the routes that read their body into memory.
        """
        length = self._body_length(limit, too_large=too_large)
        if length is None:
            return None
        body, problem = self._read_body(length)
        if problem is not None:
            status, message = problem
            self._error(status, message, {"Connection": "close"})
            return None
        return body

    def _read_body(self, length: int):
        """Read exactly `length` bytes into memory. (bytes, problem or None).

        For bodies of a few megabytes at most, already bounded by the caller.
        """
        chunks = bytearray()
        problem = self._copy_body(length, chunks.extend)
        return bytes(chunks), problem

    def _copy_body(self, length: int, take):
        """Read exactly `length` bytes of the body, handing each piece to
        `take`. -> None, or a problem `(status, message)`: the deadline
        passed, or the body ended early.

        `read1`, not `read`: `BufferedReader.read(n)` loops until it has all n
        bytes, so the deadline would go unchecked; `read1` returns after one
        syscall.
        """
        deadline = time.monotonic() + BODY_DEADLINE_SECONDS
        remaining = length
        while remaining > 0:
            if time.monotonic() > deadline:
                return (408, f"request body did not arrive within "
                             f"{BODY_DEADLINE_SECONDS}s")
            chunk = self.rfile.read1(min(remaining, 256 * 1024))
            if not chunk:
                return 400, "request body ended early"
            take(chunk)
            remaining -= len(chunk)
        return None

def create_server(settings, *, build_runner=None, compare_runner=None,
                  inspect_runner=None, published_runner=None,
                  build_workers=None, build_queue_size=None
                  ) -> ThreadingHTTPServer:
    """Bind the listening socket and return the server, not yet serving.

    Binding here lets a test ask for port 0 and read back the real port.

    `build_runner`, `compare_runner`, `inspect_runner`, `published_runner`,
    `build_workers` and `build_queue_size` are test seams, not configuration:
    they replace `src.buildproc.run_build` / `run_compare` / `run_inspect` /
    `run_published` and the `src.jobs` defaults so a test can drive the
    pipeline without CadQuery or observe a full queue.
    """
    # Before anything is started, so a file that cannot be read leaves no
    # threads and no socket behind: the hub does not start (AccountsUnreadable).
    account_store = AccountStore(Path(settings.data_dir) / ACCOUNTS_FILE)
    one_time = account_store.ensure_admin(settings.hub_admin,
                                          settings.google_enabled)
    if one_time is not None:
        announce_one_time_password(settings.hub_admin, one_time, sys.stderr)
    # What the keys of a build's files are derived from (`files_key`).
    files_secret = hub_secret(settings.data_dir)
    store = Store(data_dir=settings.data_dir)
    # A separate tree: a comment must not inherit a build directory's
    # immutable caching or public reach (SPEC 7A.3).
    comment_store = CommentStore(
        data_dir=settings.data_dir,
        max_text_chars=settings.comment_max_text_chars,
        max_photo_bytes=settings.comment_max_photo_bytes,
    )
    # A third tree, for the same reason (src/proposals.py).
    proposal_store = proposals.ProposalStore(data_dir=settings.data_dir)
    # Constructed eagerly: its constructor fails the jobs a previous run left
    # `queued` or `building`, before the first status poll.
    job_store = JobStore(settings.data_dir)
    extra = {}
    if build_workers is not None:
        extra["workers"] = build_workers
    if build_queue_size is not None:
        extra["queue_size"] = build_queue_size
    builds = BuildQueue(store, job_store, kicad_url=settings.kicad_url,
                        build_env=build_environment(),
                        build_runner=build_runner,
                        compare_runner=compare_runner,
                        inspect_runner=inspect_runner,
                        published_runner=published_runner, **extra)

    # Its thread starts with the first copy, so a bind that fails leaves none.
    mirror = Mirror(parse_credentials(settings.mirror_credentials or ""), store)

    class Server(ThreadingHTTPServer):
        # Threads die with the process: a hung 2 MB download must never keep the
        # container alive after a stop signal.
        daemon_threads = True
        allow_reuse_address = True

        def server_close(self):
            # One call stops the socket and the workers. A worker mid-build is
            # waited for, so a build is never half-published; a copy being
            # sent is killed (`Mirror.close`), outside that wait.
            #
            # The socket closes first so it stops LISTENING: otherwise the
            # kernel keeps completing handshakes into the backlog during the
            # stop, and those clients wait for an answer nobody writes.
            super().server_close()
            builds.shutdown()
            mirror.close()

    server = Server((settings.host, settings.port), HubHandler)
    server.settings = settings
    server.store = store
    server.comment_store = comment_store
    server.proposal_store = proposal_store
    server.jobs = job_store
    server.builds = builds
    server.mirror = mirror
    server.accounts = account_store
    server.files_secret = files_secret
    # What the pre-receive hook presents (`_handle_pre_receive`): 128 bits, made
    # here and handed to git's environment only.
    server.hook_secret = secrets.token_hex(16)
    # Last, so a bind that fails leaves no threads behind to be joined by nobody.
    builds.start()
    # The derived state of every project, off the start path
    # (`Store.catch_up`); a test that needs it done joins this.
    server.catching_up = threading.Thread(target=store.catch_up,
                                          name="hammerola-catch-up",
                                          daemon=True)
    server.catching_up.start()
    return server
