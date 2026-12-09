# Карта репозитория

Что где лежит и почему именно так. Вынесено из `AGENTS.md` 2026-09-09.

## Project structure
- `src/` — application code (`settings.py` is the single config entry point)
- `src/cadbuild/` — the build half, moved in from `cad_publish` (SPEC 8A.2 step
  3): take a model's source, compute the geometry, gate it, export the
  artefacts and the viewer payload. Kept as a subpackage rather than spread
  through `src/` because it is a different job from serving: nothing in it
  touches HTTP, the data volume or a credential. Five things import it, and
  all five are deliberate: `src/buildproc/child.py` does it INSIDE the build
  process (step 4), `src/buildproc/comparechild.py` does it inside the
  COMPARISON process for the same reason (step 8, issue #10 — the OCCT boolean
  that measures a revision diff costs ~270 MB resident, measured, so it goes
  where the build already goes; that is OCP alone, less than the build's ~450 MB
  because nothing on the comparison path imports cadquery itself),
  `src/buildproc/inspectchild.py` does it inside the process that draws a
  published view or measures between two of its parts (`hammerola snapshot`,
  `hammerola measure`; `preview_png.render_scene`, `cadbuild/measure.py`),
  `src/buildproc/publishedchild.py` does it inside the process that calls a
  model's `published(hub)` (`cadbuild/publish.py`), and the root
  `checklib.py` shim re-exports one module of
  it under the name every model.py imports (see the next entry). Nothing on the
  serving side imports it, and step 6 did not change that: the gate now runs on the
  receiving side, but it runs INSIDE the build process, so `src/render.py` still
  transcribes `cadbuild.parts.KINDS` as `PART_KINDS` rather than importing it and
  `tests/cadbuild/test_naming.py` is what holds the two equal
- `src/cadbuild/distcache.py` — distances an earlier build of the same project
  measured, answered again. For the build `install` puts a subclass in place of
  OCP's `BRepExtrema_DistShapeShape`, under both names it is found by (OCP's
  module and `cadquery.occ_impl.shapes`, which imports it at its own import), so
  `Shape.distance`, a model's own call and `checklib.swept_clearance` all go
  through it with no edit to any model. `Perform` looks the value up in
  `data/cache/<pid>/distance.sqlite` under a key made of both shapes'
  `BinTools` bytes, written when the shape is loaded (`LoadS1`/`LoadS2`) and
  never remembered for later, because a shape changes in place (`move`,
  `BRep_Builder.Add`); then the settings and the kernel's version. The solution
  itself (points, supports) is never stored, and asking for it runs the kernel.
  The build process (`src/buildproc/child.py`, `--distance-cache`) and each
  check unit worker install it, and each prints how many distances the cache
  answered.
  A sqlite or OS error is one warning line and the build goes on without the
  cache (SPEC §4, the row on distances measured in a build)
- `src/cadbuild/threemf.py` — the 3MF of a bed of the `print` view, one object
  per part and one build item per reference, and each printable's own
  `<key>.3mf`, written on the standard library: trimesh's 3MF exporter needs
  lxml, which the image does not carry, and cadquery's writer puts every mesh
  under one build item and meshes every face apart, unwelded (SPEC §4, the row
  on the `print` view downloaded as 3MF)
- `src/cadbuild/publish.py` — `Hub`, what a model's `published(hub)` is handed
  once its revision becomes a variant's `latest`: `glb(view, parts)` reads and
  tessellates one view with the build's own code and writes it as a GLB on the
  standard library, `compress(glb, simplify_error=0.001, flatten=True)` runs
  gltf-transform's `optimize` with Draco, simplified within that share of the
  mesh's extent, the view's groups kept as named nodes with `flatten=False`
  (SPEC §4, the row on the model for an outside website). Nothing is kept on
  the hub: both work in a temporary directory and hand back bytes
- `gltf/` — the pinned `@gltf-transform/cli` that `compress` runs, and the one
  place node reaches the runtime image: the Dockerfile's `gltf` stage installs it,
  and the runtime image gets the node binary and its `node_modules` under
  `/opt/gltf`, off PATH. Node's flags in `publish.NODE_FLAGS` are what keep its
  WebAssembly inside a build's RLIMIT_AS; check (k) of `ci/smoke.py` compresses
  through them under the image's own ceilings
- `src/jobs.py` — the asynchronous half of a push (SPEC 8A.2 step 5): `JobStore`
  is the registry (a directory per job under `data/jobs/`, `job.json` and
  `log.txt` beside it, and `snapshot.png` for a snapshot), `BuildTask` is what
  the pre-receive hook hands over (`src/prereceive.py`), `InspectTask` what a
  snapshot and a measurement ask, `PublishedTask` the call of a model's
  `published(hub)` at the end of a push whose branch's `latest` moves, `BuildQueue`
  is the bounded queue and the worker threads that build and then publish. At
  start a record that does not parse, names another directory or carries an
  unknown state is logged and skipped, its directory left where it is; jobs a
  restart stranded in `queued`/`building` are failed and only those are
  rewritten. Records are never deleted — no retention, by decision of
  2026-08-27 (SPEC §5.3). Anything that is a property of the SET of records
  must not be stored per record: a pass writes them one at a time, one write
  can fail, and a half-applied pass leaves a state the hub was never in.
  Creation order used to be stored that way; it is now stored nowhere at all,
  because retention was its only reader
- `src/docsbuild.py` — the documents a project publishes to be read (issue
  #122): the paths its `project.json` lists under `documents`, published under
  the same paths. The extension decides only how the page shows one (markdown,
  PDF, pictures, HTML, SVG, a KiCad schematic, board or 3D model, a zip of
  Gerbers and a text file — `render.DOCUMENT_TYPES`, `render.TEXT_SUFFIXES`,
  issue #133); any other extension publishes as
  `render.FILE_TYPE`, a row that downloads the file (issue #125); a `.dxf`
  among them, unless listed with `download`, also gets a picture, `<path>.svg`, drawn here with ezdxf when the
  list is checked and named by the entry's `preview`, and
  `"download": true` asks for a plain file whatever the extension — how a zip of logs
  is told from a zip of Gerbers. An entry is optionally `hidden` (no row in the
  list, still served and opened by `?d=`). A schematic, a board and a `.glb`
  are each a document with a row of their own (issue #123); for a schematic this
  module finds every sheet it names by `Sheetfile` (`Sheet file` in KiCad 6),
  relative to the schematic that names it, as KiCad resolves it (`_kicad_schematic`),
  and for a schematic or a board the `.kicad_pro` with the same path minus the
  extension (`_kicad_project`); all of them are published, and the document's
  `kicad` in meta.json lists them.
  `BuildQueue._build_and_publish` checks the list before anything runs
  (a wrong entry is a 422 naming it); with a model in the tree the model is
  built as always and the documents are copied in beside it afterwards
  (`add_documents`); with none they are the whole build (`run_documents_build`,
  no process, `"kind": "documents"` in meta.json), answering with the same
  `BuildOutcome` a model's build does, so `publish_built`, `latest`,
  `builds.json` and the card are the ordinary path
- `src/accounts.py` — the accounts (issue #162): `AccountStore` over
  `data/accounts.db` (sqlite, one connection per operation; tables `accounts`,
  `sessions`, `members`, `guests`), the password hash, the personal token, the
  sessions, the roles on projects, which projects have guest view on (issue #165),
  `ensure_admin` for the account `HUB_ADMIN` names, and
  `hub_secret` — `data/hub-secret`, the secret the files' keys are derived from
  (`files_key` in `src/app.py`). A file it cannot read stops the start
  (`AccountsUnreadable`). Tested in `tests/test_accounts.py`; the HTTP side — the
  role matrix, git, login, keys — in `tests/test_access.py`; guest view and the
  `hammerola_session` cookie in `tests/test_guest_view.py`, whose hubs ship with
  guest view off (`closed_hub`), unlike `hub`, where it is on for every project
- `src/googleauth.py` — Sign in with Google (issue #164): the endpoints as constants,
  the sign-in cookie, the code-for-ID-token exchange over `urllib.request`, the
  claim checks. The routes `/auth/google` and `/auth/google/callback` are in
  `src/app.py`, the account lookup is `AccountStore.sign_in_google`. Tested in
  `tests/test_google_signin.py` against a token endpoint of the test's own
- `src/githttp.py` — the git server (issue #127): each project's bare
  repository, `data/repos/<pid>.git`, served under `/git/<pid>.git/` by
  `git http-backend` behind an account's role (`read` for clone and fetch, `write`
  for a push). The hub checks the account and hosts the
  CGI; git answers. Only the three requests of the smart protocol reach the
  backend (`smart_request`), so the dumb protocol's files are a 404. The
  stdlib's `CGIHTTPRequestHandler` does not fit: it neither decodes a chunked
  body, which is how git sends a big push, nor streams the answer. The backend
  gets a CLEAN environment — `PATH` and `HOME` (`store.git_environment`) plus
  the CGI variables, so no token reaches a git process or a hook — and the
  server's git configuration as `GIT_CONFIG_COUNT` variables (`SERVER_CONFIG`),
  so it changes with the image and no repository on the volume needs a
  migration. A client that goes away does not stop the backend: the rest of
  its answer is read and dropped, so a push the hub has started finishes.
  The backend and its hook also get the way back to the hub: the loopback
  addresses of `/internal/pre-receive` and `/internal/post-receive` and the
  secret the process made at start (`hook_environment`). `end_of_request` runs after the backend exits and
  before the connection closes: after a push it moves `latest`, `builds.json`
  and the index after the branch git has just written (`Store.recompute`), for
  every branch: each is a variant, its `latest`, draft slot and `builds.json`
  in `data/project/<pid>/.variants/<branch>/` (`main`'s where they always were)
  and the list of them in `variants.json` (`Store._derive`). The
  repository itself is the store's: created empty by `ensure_repo` on the first
  git request, under a lock of its own; swept of ref locks, push quarantine and
  unrenamed staging at startup with no age threshold (`_sweep_repos`); removed
  with the project
- `src/mirror.py` — the backup copy of each project's code in a third-party
  git forge: `Mirror`, one background thread that sends the queued projects
  one by one with a `git push` of every branch, without `--force`, from the
  project's bare repository to the address in `project.json` on `main`
  (`mirror` key). `schedule` is called at the end of a push that moved a
  branch (`githttp.end_of_request`, the flag raised by the pre-receive answer,
  `Store.queue_mirror`) and after a name committed from the page. The forge's
  token (`MIRROR_CREDENTIALS`, `parse_credentials`) goes only into the
  environment of that one `git push`, as an `extraHeader` for the address's
  host; the process runs in a group of its own so a deadline kills git's https
  helper with it. A failure is kept in memory and printed first by the project's
  next push (`prereceive.run`)
- `src/prereceive.py` — what the hub answers its own pre-receive hook (and,
  in `run_after`, its post-receive hook: the call of `published()` for each
  branch whose `latest` the push moves) (issue
  #128): the ref updates of one push, checked in two passes. The first refuses
  without building — a deleted `main` or draft (any other deleted branch is
  queued for `Store.remove_variant`, run once git has deleted it,
  `githttp.end_of_request`), a branch or draft whose name is no variant
  (`SAFE_ID`), a forced push, no `project.json` with the project's id, a
  symlink or a submodule; the second builds the newest commit of each branch
  that touched the project's directory, and each draft (`refs/drafts/<branch>`),
  in the ordinary queue, into that branch's variant (issue #129), and streams
  the log back to the hook. A branch's commit whose tree its variant's draft
  slot already holds is not built: the slot's build is published under its sha
  (`Store.promote_dev`). The build publishes before git moves the ref, so a
  build that fails refuses the push and a push that loses a race leaves its
  revision published, to join the branch by the next merge. A name changed on
  the page (`POST /api/v1/projects/<pid>/names`, ui/src/rename.jsx) goes the
  same way (`commit_name`): a hub commit to project.json on the branch's tip,
  published as a copy of a build of the tip's project with the name rewritten
  (`Store.publish_copy`; built only when neither the tip's own build nor the
  variant's `latest` holds that project tree),
  then the branch moved onto it unless a push moved it first.
  Files changed on the page (`POST /api/v1/source/<pid>/commit`, issue #159)
  are one hub commit too (`commit_changes`), but it is answered with a job and
  built like a push, and the branch moves from the worker once the build has
  published (`BuildTask.after_publish`, `_after_page_commit`), which then also
  schedules `published()` without waiting
- `src/pagecommit.py` — the half of that commit that needs no git: the checks of
  the request (paths, repeats, `blob`, `from`, `over`), the conflict and skip
  decision of a set of changes laid against the files of the build the window
  showed and of the branch's tip (`decide`), and the records for `git
  update-index --index-info` with the path collisions refused before git can
  swallow them (`index_records`)
- `hammerola/` — the OTHER side of the wire: the `hammerola` command an author runs
  in a model's directory (issue #26). A version is published by git itself
  (`git push hammerola-<pid> <branch>`, a branch being a variant); `connect`
  sets a repository up for it and `build` pushes the working copy as the draft
  of the branch checked out (`hammerola/repo.py`; the branch is read by
  `hammerola/variant.py`, which `status`, `log`, `artifacts`, `snapshot` and
  `measure` read too); around
  them sit `login`, `create`, `status`, `artifacts`, `diff`, `snapshot`,
  `measure`, `log`, `comments`, `proposal`, `rename`, `rm`, `skill` and
  `update`. The verb table with what each one may and may not do is the
  docstring of `hammerola/cli.py`, next to the parser that defines them — read it
  there rather than here.
  IT IS IN THIS REPOSITORY ON PURPOSE: the client and the hub share one contract —
  the routes, the ceilings, the codes, the job states —
  and publication once broke precisely because the two halves lived in two
  repositories where no test could see both. `tests/client/` drives the real hub
  over a real socket, and `tests/client/test_limits.py` compares the client's
  copies of the hub's rules (`hammerola/limits.py`) against `src/store.py`,
  `src/render.py` and the other modules that enforce them.
  STDLIB ONLY, every module of it: the tool runs under whatever python3 a laptop
  has, so it imports nothing from `requirements.txt` and talks HTTP with
  `urllib.request`. `tests/client/test_stdlib_only.py` enforces it, since the test
  environment has every dependency installed and would never notice on its own.
  THE REVISION IS A COMMIT (SPEC §7.7): the hub names it by the sha of the
  commit it built, and the client never stages or commits in the author's
  history — the draft is a commit made through an index of its own.
  One thing is worth knowing before reaching for it: "the last build job"
  cannot be shown at all, because a job is addressable only by its id and job order
  is stored nowhere (see `src/jobs.py`); `hammerola log dev` is answered all the
  same — the slot's `meta.json` carries a `job` field naming the build that
  filled it (issue #79)
- `hammerola/buildnames.py` — what a build file may be CALLED, and the ONE place
  that decides it. Three sides ask: the file server (`app._safe_build_path` for a
  build's files, every segment of the path; `app._safe_name` for `/_v/`), the
  declaration of every name a push names in `meta.json`
  (`render._check_declared_file`), and the client, before it writes a name the hub
  handed back (`hammerola/artifacts.py`). Before this module each of the three had
  its own rule and no two agreed — a name the declaration took and the server
  refused published with a 201 into an immutable directory and 404'd on every GET
  (issue #53). `first_nonprintable` is shared wider than that rule:
  `render._plain_text` and `hammerola/project.py::_clean_title` hold displayed text
  to it too, and `src/records.py` answers 422 with it at the comment and proposal
  write doors. STDLIB ONLY, and it lives in the client package for that reason — see
  the module's own docstring for why it could live in none of the three callers,
  and `tests/test_buildnames.py` plus `tests/client/test_stdlib_only.py` for what
  holds both rules. `limits.SAFE_COMPONENT` is deliberately NOT here: that is the
  alphabet of a path component in an archive the client reads, this is the name
  of a file the hub serves
- `hammerola/metricsdiff.py` — reading `metrics.json`: what a build measured, and what
  moved between two of them. It is NOT a copy of anything and that is the point:
  the document has one writer (the build) and two readers — `cadbuild.metrics`,
  printing what moved since `dev`, and `hammerola diff`, printing what moved
  between two revisions — and the client cannot import the build half. Rather
  than duplicate the comparison (which is exactly the shape of
  `cad_publish/hubspec.py`, the copy that broke publication), the pure half was
  MOVED here and both sides import it; `src/cadbuild/metrics.py` re-exports every
  name it used to define. `tests/test_metricsdiff.py` asserts the two sides hold
  the same objects (`is`, not `==`) and that this module imports only the
  standard library, which is what lets the client have it at all
- `hammerola/projectslug.py` — what a project is CALLED, as against what it is
  identified by: the slug alphabet, the brackets at the end of a title, and the
  two ways of arriving at one. TWO READERS ON TWO MACHINES, which is the whole
  reason it is here rather than in either of them. `hammerola create` asks on the
  AUTHOR's machine, where the directory is the answer, and writes it into
  project.json as the `project` key; `src/cadbuild/project_title.py` re-exports
  it inside the hub's build process, which is rooted at the directory a push was
  unpacked into and therefore must never ask that question — `slug_from_directory`
  is the one name it deliberately does NOT import, because the answer there is
  `.src-<uuid4 hex>` and that is the incident (a front-page card reading
  `.src-89fb7abdeb1d48b5985bcb519850b284`). It is NOT a copy: the shape of a copy
  is `cad_publish/hubspec.py`, which held the same rule in a repository that
  could not see the original and broke publication, so the rule was MOVED here
  and both sides import it, exactly as `hammerola/metricsdiff.py` did. STDLIB ONLY,
  and enforced the same two ways as `hammerola/buildnames.py` above:
  `tests/test_projectslug.py` names this file and allows nothing but the standard
  library, and `tests/client/test_stdlib_only.py` reaches it through
  `onboarding.client_members()`. THE ZIPAPP DOES NOT CATCH IT either — same
  reason, `_import_closure` walks only `hammerola` imports — so a dependency added here
  is served with a 200 and breaks the laptop that downloaded it. The same suite
  asserts the two sides hold the same objects (`is`, not `==`), which is what
  makes the re-export a shared rule rather than a second one that agrees today
- `src/onboarding.py` — what the hub hands somebody who has just found it, and
  the only place the `/start` routes are named: the agent skill, the client as
  ONE executable file (a zipapp built at request time out of `hammerola/` —
  which works only because the tool is stdlib-only, so a client that grew a
  compiled dependency breaks here rather than on a laptop), the starter
  template, and a manifest naming all three. ALL FOUR ARE PUBLIC on purpose:
  they are the software rather than a statement about what is published here,
  they are byte-identical on every deployment, and the manifest exists to be
  read by somebody who does not have the token yet. The manifest carries ONE
  fact about the deployment — `empty` — and that is the single thing on this
  service answered without authentication. It is deliberately a boolean and must
  never become a count, a name or a date: a count leaks the size of the fleet to
  anyone who polls, and a name is the prefix of every permanent URL that project
  will ever have, which is exactly what `/index.json` sits behind the token to
  withhold. "Empty" means no project directory on the volume WITH ANYTHING IN
  IT (`Store.empty`) — not "no cards on the front page" (a project whose only
  build is in the `dev` slot has no card and is not an empty hub), and not "no
  project directory" either: `build_staging` creates one before the build runs
  and nothing removes it when the build fails the gate, so counting bare
  directories made a hub permanently non-empty the moment its first push failed
  — landing on exactly the reader the answer is for. ALL FIVE MANIFEST FIELDS
  HAVE A READER: `hammerola create` follows `template`; `hammerola skill update`
  follows `skill` to the archive it unpacks, and `hammerola skill` compares the
  copy installed on a laptop against `skill_digest`, which is a constant of the
  IMAGE and not a second statement about this deployment — `empty` is still the
  only one of those; and the SIGN-IN PAGE reads `empty` — the gate on everything
  below — and then follows `client` when it says this hub has nothing on it
  (issue #48). That block — five lines a person copies and hands to their
  agent — is what the route was built for and what collects on the argument for
  answering a question about the deployment anonymously. It is on the DOOR and
  not on the list, because the list is behind the very token somebody opening an
  empty hub does not have. Its addresses are BUILT, never written down: the
  origin off the browser (`hubOrigin` in `ui/src/hub.js`) and the paths out of
  the manifest. The page asks LAZILY — a
  reader who already has a token goes to the list and never touches this route —
  and every failure of that fetch is silence: a hint must not be able to take a
  sign-in form down (`loadStart` in `ui/src/hub.js`)
- **The client has TWO doors.** Out of
  a checkout it
  is `python3 -m hammerola`, STARTED IN THE CHECKOUT ROOT because that is where
  `hammerola` is importable — so the model directory is an argument and not the
  shell's cwd: `python3 -m hammerola -C <model dir> status`, or
  `PYTHONPATH=<checkout> python3 -m hammerola status` from inside the model.
  Plain `python3 -m hammerola` run in a model directory fails with
  `No module named 'hammerola'`, which is the mistake this bullet exists to head
  off. No venv, nothing to build, because the package
  imports the standard library and nothing else; everywhere else it is the
  one-file zipapp the hub serves at `/start/hammerola`. There is no
  `bin/hammerola` and no `make client` any more, and that is a correction rather
  than an omission: the target symlinked that file into `~/.local/bin`, which is
  the very name the hub's bootstrap writes with `curl -o`, and a write through a
  symlink lands in the link's TARGET — so the download quietly overwrote the
  repository's own copy while the command went on working, with `git status` as
  the only symptom. The client is the top-level package `hammerola/` rather
  than a part of `src/`, and carries the three shared stdlib-only modules with
  it, so the zipapp holds no `src` at all. `hammerola update` (issue #77,
  `hammerola/update.py`) replaces the zipapp in place; a checkout is not a
  single file and is updated with git
- `checklib.py` — at the ROOT, and not a stray file: `import checklib` is part
  of the contract with every model.py in the fleet, exactly like `parts()` and
  `views()`. It re-exports `src/cadbuild/checklib.py` under that name, and
  it has to sit at the root because a model is imported with its own directory
  FIRST on `sys.path` (so a project may deliberately shadow it) and the name
  then has to resolve on the path behind it — `/app` in the image. Smoke check
  (g) is what proves it reached the image
- `kicadboard.py` — at the ROOT for the same reason as `checklib.py`: `import
  kicadboard` places a KiCad board of the project in a model. It re-exports
  `src/cadbuild/kicadboard.py`, which asks the KiCad service for two exports of
  the board (a GLB with parts and copper, a board-only STEP for the laminate)
  and turns them into catalogue records and footprint coordinates in KiCad's
  STEP frame
- `src/cadbuild/kicadsolder.py` — the solder `kicadboard.load(…, solder=True)` draws on a board
  (`Board.solder`, the `<prefix>_solder` record): a fillet on each pasted SMD pad
  of a fitted part, up to where the part's metal stands on the pad, and a ring
  round each through-hole pin, the solder covering the exposed copper of each
  soldered pad and stopping at the mask. Evgeny Boger's `pcbviz/solder.py`
  (github.com/wirenboard/pcb-visualizer) in the board frame, on whole arrays of
  shapely geometry: his per-point loops took nine minutes on Wiren Board 8's main
  board, which a hub build cannot spend
- `kicadsvc/` — the KiCad service, an image of its own (`kicad/kicad:10.0.6-full`
  plus `server.py`, standard library only), so the hub's image carries no KiCad.
  One endpoint, `POST /export`: a tar of the board's files in, a tar of the
  export and kicad-cli's output back. The hub reaches it at `KICAD_URL`, which is
  optional (without it a build that needs KiCad fails and nothing else changes),
  through `src/kicadcli.py`, from the build process (`kicadboard`) and from the
  hub process (`docsbuild`, the `.glb` of a board's 3D view). image-check-publish.yml
  builds, checks and pushes it as `projects/hammerola-kicad`; the hub's tests
  answer for it with `tests/kicadstub.py` and the exports the real service made
  of `tests/fixtures/kicad/board.kicad_pcb`
- `githooks/` — the hooks git runs for a push to a project's repository on the
  hub, found through `core.hooksPath`, which `src/githttp.py` derives from its
  own location (`/app/githooks` in the image, `/src/githooks` in CI's test
  container). Two: `pre-receive`, which decides nothing — it posts the
  ref updates to the hub over loopback (`HAMMEROLA_HOOK_URL`, with the
  process's secret), prints the answer as it comes and exits on its last line,
  the verdict (`src/prereceive.py`) — and `post-receive`, which runs once git
  has written the refs, posts them to `HAMMEROLA_POST_HOOK_URL` (the call of
  the project's `published()`, `prereceive.run_after`), prints the answer and
  always exits 0. THE EXECUTABLE BIT IS LOAD-BEARING:
  a hook git cannot run, or cannot find, is skipped, and the push is then
  ACCEPTED without a word. So the files are committed executable, the
  Dockerfile copies the directory with `COPY --chmod=0755`, and smoke check (j)
  fails the gate when either hook is missing from the image or not executable
  by `app` — which the suite cannot see, since it takes the hooks from the
  checkout
- `tests/` — pytest. `tests/cadbuild/` is the moved suite and has a `conftest.py`
  of its own: its `isolated_project` fixture is autouse and would otherwise
  chdir every hub test into a scratch project. `tests/client/` has one too, and
  it takes two things AWAY from every test in it: the `HUB_ADMIN` that
  `tests/conftest.py` puts in the environment for `src.settings` (the client
  reads the same name and would push with the wrong secret), and the developer's
  real `~/.config/hammerola/env` (a suite that read it could pass only on a
  configured machine — or push at a live hub)
- `data/` — runtime state: builds, pointers, comments and build JOBS as a
  directory tree with JSON alongside, no database (gitignored, mounted as a
  docker volume). Note what that last one means: `data/jobs/` is on a volume
  every build can write anywhere in, so nothing there is evidence about who
  wrote it — see the docstring of `src/jobs.py` and SPEC §7.4.
  `data/compare/<pid>/<a>/<b>/<view>/` is the one subtree that is neither a
  build nor a job: the cached scene of a revision comparison (step 8, issue
  #10). It sits OUTSIDE the build directories deliberately — a build directory
  opens its JSON and pictures to anybody with the link while the project's
  guest view is on, and to an account with a role otherwise (the STEP, STL and
  3MF to the token or a key in the link) and carries a year-long `immutable`,
  while a comparison is served behind the token and only earns that year when
  both ends of the pair are commits. The path is nested rather than one
  joined name because `SAFE_ID` allows `_`: `<a>__<b>` would let the pair
  `x` + `y__z` and the pair `x__y` + `z` collide, and a collision here serves
  one comparison the other's geometry.
  `data/cache/<pid>/` holds the project's caches, one directory for all of
  them: written by its build processes, read by nothing on the serving side,
  never served. Today it is one file, `distance.sqlite`, the distance cache
  (`src/cadbuild/distcache.py`). It goes when the project is removed, the
  directory whole, because sqlite keeps its `-wal` and `-shm` beside the file
- `templates/` — page templates that ship inside the image: `index.html`,
  `build.html`, `pointer.html`, one per URL the hub serves
- `static/` — the viewer payload that ships inside the image (`static/_v/`):
  `three-cad-viewer.esm.js` and its stylesheet, `three.module.js` /
  `three.core.js` (three itself, outside the bundle since the fork — see
  `viewer/` and `PROVENANCE.md` beside them), the scripts for the pointer page,
  `tokens.css` (THE
  PALETTE — every colour the site paints with, named once per theme, linked by
  all three templates; issue #35), the resolver's `site.css` and `favicon.svg`,
  and the KiCad viewer: `ecad-viewer.js` with the `parser.worker.js` it starts
  from beside itself, built by `make ecad` out of `ecad-viewer/` (where from, the
  commits, the hashes, the edits and what the hub's CSP cuts out of it —
  `PROVENANCE.md`; its licence — `ecad-viewer-LICENSE.md`).
  A separate tree with its own `COPY` line in the Dockerfile and its own smoke
  check (g), which names `tokens.css` because its absence looks like nothing —
  every page still answers 200 and every `var(--…)` in it resolves to nothing.
  FIVE OF THESE FILES ARE READ BY `ui/tests/chrome.test.js`, so all five are
  named on the JS tar line of both workflows: `tokens.css` and `site.css` (the
  resolver's copy of the header) at module scope, `favicon.svg` through a walk
  of this directory for `.svg`, and `pointer.js` / `pointer_pref.js` through the
  walk that sweeps for a second copy of the mark. `favicon.svg` is held to two
  document-level checks and nothing about geometry — the icon is a related
  drawing, not the mark (see `brand/`). It is found by WALKING this directory
  for `*.svg` rather than by being named, but that walk only ever sees what CI
  put on the runner, and the JS tar names files here ONE AT A TIME (the viewer
  and three together are 3.6 MB, which is why). So a new `.svg` dropped in
  here is checked on a workstation and INVISIBLE to both workflows until the two
  tar lines name it as well — the asymmetry is deliberate and worth knowing:
  `brand/` travels whole, so a new drawing there is checked everywhere at once.
  NOT EVERYTHING IN `static/_v/` IS COMMITTED: files matching `hammerola*` are
  the browser bundle, produced by `make ui` or by the image's `ui` stage, and
  they are in `.gitignore` and `.dockerignore` both. Never commit one, and do
  not expect one in a fresh checkout — an asset that belongs in the repository
  has to be a name outside that prefix
- `brand/` — the mark as the designer drew it, and the SOURCE the two inline
  copies of it are transcribed from: `Mark` in `ui/src/style.jsx` and the
  `<svg>` in `templates/pointer.html`, neither of which can import a file (one
  would make the bundle emit another output, the other is on the page whose
  whole job is to leave quickly). `ui/tests/chrome.test.js` compares all three
  element for element, so these are derived copies rather than similar ones —
  every attribute as the union of both sides, the `<svg>` ROOT included, with a
  named exception list that itself has to keep excusing something. Two of its
  checks are about a file being a VALID drawing rather than the same one, and
  both close a way of rendering wrong while comparing equal: every attribute
  name has to be spelled the way SVG spells it (`strokewidth` draws the ribbon
  as a hairline, `CX` slides a hole off it to the left edge), and nothing may
  sit inside the `<svg>` but shapes (a `<style>` block — which is what an editor
  exports by default, and what the old favicon had — repaints the drawing past
  every comparison there is). Those two apply to `static/_v/favicon.svg` as
  well, which is otherwise held to nothing here: the icon is a RELATED drawing,
  not this one, so comparing its geometry would be wrong — but it is the SVG
  that ships in the image and is served to browsers, and it is where the
  `<style>` block came from. Every one of those per-document lists is itself
  checked by name against a single naming of the four files, because a list
  entry deleted is a check that vanishes with the suite still green — the same
  failure `ci/smoke.py` counts its verdicts to avoid.
  Nothing here is served or copied into the image: it is a source asset, named
  in `.dockerignore` so that stays true the day somebody widens a `COPY`, and
  the site icon it shares a design with is a served one, so that lives at
  `static/_v/favicon.svg` and is deliberately NOT duplicated here.
  **THE TWO FILES ARE NAMED AFTER THE BACKGROUND, NOT THE INK** —
  `mark-on-light.svg` is the DARK ink, for a light page. They arrived named the
  other way (`-dark` for dark ink) and that reading is a coin toss whose losing
  side is an invisible logo, so the test asserts the naming: each file's ribbon
  has to be on the opposite side of mid-grey from the background its name
  promises. `mark-on-dark.svg` is the reference for the dark palette: the dark
  theme's tokens in `static/_v/tokens.css` are taken from its inks, and
  `ui/tests/chrome.test.js` checks them against this file.
  A hub can show its own name and logo instead (`HUB_NAME`, `HUB_LOGO`, SPEC 4):
  the server writes them into each page as it serves it (`render.brand_page` —
  the tab's title and icon, two meta tags, the resolver's header) and hands out
  the logo file at `/logo`; the bundle reads the meta tags through
  `ui/src/brand.js`, which `Mark` and the wordmarks ask. The templates and these
  files stay as they are, so the comparisons above still hold
- `model_template/` — the starter project `hammerola create` unpacks, served at
  `/start/template.tar.gz`: a `model.py` that BUILDS AS IT STANDS, a
  `.gitignore`, a `ref/measurements.md` for the numbers the model claims to
  have measured, and an `AGENTS.md` with a `CLAUDE.md` pointing at it — the
  template lands in a repository an agent opens cold, and those two say what
  the file is for before it is edited into something it is not. Everything
  under the directory ships: the tarball is an `rglob`, so a file added here
  reaches every project ever made from it. It is files rather than a section of
  documentation for one reason, and that reason is the only thing keeping it
  honest:
  `tests/test_template.py` runs it through `run_build` — the same entry point a
  push takes — so a template that stopped satisfying the gate fails here instead
  of being handed to somebody who cannot tell whose fault it is. That test runs in
  CI, whose test image installs the kernel's libraries (issue #27), and skips
  only where the kernel does not import; the shape checks beside it
  do not, and they are what catch the edit that actually happens (a file added
  under a name the path alphabet refuses, which takes down the whole push of
  every project made from it). It carries NO `project.json`: `create` mints the
  id, and an id shared by every project made from a template is the one thing an
  id may never be. The NAME is not `template/`, deliberately: that is one letter
  from `templates/` next to it, both are copied to the root of the image by
  adjacent COPY lines, and two names that differ by a letter are how a COPY or an
  ignore rule ends up on the wrong one while each still resolves
- `skill/` — instructions for an agent working in a MODEL's repository, not in
  this one: a short `SKILL.md` and the `references/*.md` it sends its reader to.
  THE DIRECTORY is what is served, as one deterministic archive at
  `/start/skill.tar.gz` (`onboarding.skill_bytes`, built like the template's),
  and `hammerola skill update` — and `hammerola login`, once the password is
  accepted — unpacks it into `~/.claude/skills/hammerola/` and
  REMOVES from the directories the archive writes into (the root and
  `references/`) whatever the archive does not have — a reference withdrawn in
  a later version would otherwise be found by `ls` and read as a rule that
  still stands. Because it removes, it WRITES ONLY into a directory that does
  not exist, is empty, or holds this skill's own entry document
  (`skill.why_not_here`), and refuses anything else before the network: a
  mistyped `--path` written into once would read as our installation to the
  next run, which would then sweep somebody else's files. WHETHER A LAPTOP'S
  COPY IS CURRENT IS DECIDED BY A DIGEST OF ITS FILES, never by a number
  somebody raises: `hammerola/skill.tree_digest`, which the hub imports for the
  manifest's `skill_digest` (`onboarding.skill_digest`), so any change to any
  file of the skill changes it. Hidden files and `__pycache__` are left out on
  both sides — the hub refuses to serve a hidden file, Finder drops `.DS_Store`
  into the installed directory, and Python writes bytecode there beside a module
  of the skill imported from it, which the image never carries. `manifest()` reads every file of the skill for it, so an unreadable
  one takes the whole `/start` document down to a 404; `ci/smoke.py` holds
  `/start` out of `START_ROUTES` because the archive route opens the same
  files, leans on check (g), which requires `/app/skill/SKILL.md` and one of
  the references by name, and opens the archive it serves to find the entry
  document in it. What the skill exists to say, and what nothing else
  says anywhere: `build` fills the draft slot and leaves the project off the
  front page, `git push` of a commit is what makes a version exist, and finished
  work is pushed. The rest is the model contract (pointing at `model_template/`
  as the example rather than restating it) and the four rules whose breach
  breaks a push — only what is committed is published, a `checklib.py` of one's
  own, dependencies, and the fact that `model.py` is executed by the hub. It carries no hub address —
  the reader substitutes their own hub; the one address in it is the outside
  image model `references/concept.md` calls
- `ui/` — the React sources for the browser UI, and one of the four places node
  is used here (`viewer/`, `ecad-viewer/` below and `gltf/` above are the others). Built
  twice, by two toolchains that must not disagree: `make ui` for a workstation and the Dockerfile's `ui`
  stage for the image. Nothing under
  `src/` imports or executes anything in it, which is why `make run` and
  `make test` work on a machine with no node at all. The output path is written
  in five files that never import each other, and `tests/test_ui_bundle.py` is
  what keeps them in step; `ui/README.md` has the layout and the pins
- `ui/hubproxy.mjs` — `make proxy`: a hub's projects on 127.0.0.1 (or on
  `PROXY_HOST`, the laptop's address for a phone on the same network) with this
  checkout's `static/_v/`, every other request passed to the hub at `HUB_URL`,
  to see a change to the page on real projects before it is deployed
- `ui/src/address.js` — the page's address and the browser's history, the one
  place history is written or followed: `parse` reads the address on screen whole
  (the build or comparison of its path, `v=`, `d=`, `c=`, `files=`, the
  front page's `folder=`, the second view's `split=`, the hash and the entry's state), `respell` and `fresh` make the address a write
  names (the order v, d, c, files, folder, split, `c=` unescaped, `split=` with
  its `?` and `=` kept, a parameter the write
  does not name left where it stands; `fresh` carries the address on screen's
  `split=` unless told otherwise, as the Share link is) and `format` joins it into text,
  `navigate` is the only caller of `pushState` and `replaceState`, and its own
  listener the only one on `popstate`, handing the address to the components
  that `subscribe`, as `follow` hands them an address a link on the page
  pushes; in the second view's frame (`PANE_NAME`) both also post the frame's
  address to the page around it, whose window (`paneHost`) is also the one
  whose width says whether the frame's page is narrow (`isNarrow`, and
  `watchNarrow`, which in the frame listens to the frame's own `resize` so
  that nothing of the frame hangs on the parent); `tests/test_ui_source.py` holds the rest of `ui/src` to
  that, and `ui/tests/addressguard.js` holds a test to leaving no subscriber.
  What an address names stays each page's choice: `HammerolaViewer`
  (`screenParams`, `pushChoice`, `writeView`, `writeDoc`, `writeSheet`), the
  Share window's link (`chromeview.js`), `DocShell.pick`, a markdown link
  to another document or to the page's own address (`docLinks` in
  `DocumentView.jsx`) and the front page's open folder
  (`HammerolaProjects.folderLink`, `onPop` in `HammerolaEntry.jsx`)
- `ui/src/BuildPage.jsx` — the build page's root, which `ui/src/main.jsx`
  mounts at `hmr_root` with the build's meta.json: the header (`Header.jsx`)
  and under it the page the build has, `HammerolaViewer.jsx` or, for
  `"kind": "documents"`, `DocShell.jsx`. It holds what belongs to neither: the
  build on screen (the model's page reports its load and a swap in place,
  `onBuild`), the token, the theme, the variant's `builds.json` read under
  the token, the rename window and the Files window (`files.jsx`); the token,
  the theme and the list go down to both as props. The bar's Split (`split`,
  `onSplit`, handed to both pages) puts a second view beside the page: the
  same build's page in an `<iframe>` (`pane`) drawn without the header, with
  its own bar, whose address the outer page keeps in `split=` and whose open or
  shut state follows Back and Forward; the frame follows a build swapped in
  place (`location.replace`, no history entry), hears the theme and the token,
  and its own Split asks the outer page to shut it (`hmrUnsplit`); the bar
  between the halves is dragged to share the width (`onDividerDown`), never to
  within 420px of either edge
- `ui/src/Header.jsx` — the header over both pages: the mark, the title, the
  variants, the revision picker, the build's status, Files (opens the Files
  window, `onFiles`), the token's Save and Remove, Comments and the
  theme, folded into one menu on a narrow window. What it says of
  the page it reads from the page's `headerParts()`; the two shut each other's
  menus (`shutHeader`, `shutPage`). `headerView` is its values, pure
- `ui/src/files.jsx` — the Files window BuildPage draws over either page
  (issues #160, #161): the files as a tree, the chosen one in the pane beside
  it — text in the editor, an image, a PDF in a frame with Open and Download,
  anything else or anything over `LARGE_FILE` as its size and Download; on a
  narrow window the pane replaces the tree. On the newest revision of its
  variant it edits: changes, uploads (Upload and drop), deletes, a new file or
  folder, rename or move, Changes (N) with Revert and Revert all, a
  Revert and the file's mark in its head, and Commit, which uploads
  the bytes, commits the set (`POST /api/v1/source/<pid>/commit`, SPEC §7.8)
  and follows the build's job to the new revision or to the refusal
  (`commitSet`). The set itself lives in BuildPage's state, so closing the
  window keeps it, and while it is not empty the window shows the set's
  `base`, whatever revision the page shows. `filesview.js` is its pure half
  for viewing: the address the list and every file's bytes come from
  (`sourceUrl`, `baseUrl`, `sourceFileUrl`), the rows with empty folders and
  marks, a file's kind, decoding and language
- `ui/src/access.js` — what the account's role on a project lets a page do:
  `accessOf` turns the token, the `role` of `builds.json` and a 404 of it into
  the token the page is drawn with and `readOnly`; `READ_ONLY` is the words on a
  control a `read` account may not use; `AccessContext` hands `readOnly` to the
  rename pencil. `accesswindow.jsx` is the Access window of a project (the
  header's `Access`: the members, their roles, Add), `accountswindow.jsx` the
  admin's Accounts window on the front page (the account menu's `Accounts`:
  New account with its one-time link, Reset password, Delete); `copytext.js` is
  the clipboard helper the front page's blocks and that window share;
  `dialog.js` is what the Access and Accounts windows share (the Escape key, the
  line for a hub that did not answer)
- `ui/src/changeset.js` — the Files window's change set, pure: one record per
  file however many actions touched it (the fold table of issue #161), the
  tree it leaves (`overlay`), name checks in the hub's words (`pathProblem`),
  the default message and the commit's `changes` (`payload`)
- `ui/src/editor/` — CodeMirror 6 for the Files window, built as the separate
  chunk `static/_v/hammerola-editor.js` that `files.jsx` imports the first
  time it opens a text file: `mount(element, {text, language, readOnly,
  onChange, theme})` → `{getText, setReadOnly, destroy}`, highlighted through
  `classHighlighter` with the `--code-*` colours of `tokens.css`. It imports
  only `@codemirror/*`, `@lezer/*` and its own folder (`tests/test_ui_editor.py`)
- `ui/src/variants.jsx` — the switcher of the project's variants beside the
  title, in the header over both pages (issue #129): `variantChoices` turns `variants.json`
  (`loadVariants` in `ui/src/hub.js`, no token) into rows that link to each
  variant's `latest`, none for a project of one variant. Which variant a page
  is of is `pageVariant` in `hub.js`: the address on `latest` and `dev`
  (`/project/<pid>/v/<branch>/…`, `pageFrom`), the revision's `variant` in
  meta.json elsewhere; the picker, Share's `latest` and a comment on a
  variant's draft (`commentTarget` in `comments.jsx`) follow it
- `ui/src/revisions.jsx` — the revision picker after the variants, in the
  header over both pages: `revisionHead` gives the values of its button (the slot of the
  address, when the build was built), of its row in the header's menu and of
  its card; `revisionPicker` and `revisionRow` draw them. The card lists the
  variant's `builds.json` (behind the token; without one the button is a
  label), its rows `revisionView` in `ui/src/revisionview.js`: on the model's
  page a row swaps the build in place and carries the compare tick and Share,
  on `DocShell.jsx` a row is a link to the revision's address keeping `d=`, a
  page load, with neither
- `ui/src/headmenu.jsx` — the header's menu on a narrow window: a button at
  the right end of the row and a card under it whose rows are the header's
  controls (`headMenu`, `headRow`); `Header.jsx` says which rows, and a page
  adds its own (`menuRows` of `headerParts`: Parts on the model's page)
- `ui/src/DocShell.jsx` — the page of a build with no model
  (`"kind": "documents"`): `BuildPage.jsx` mounts it under the header instead
  of `HammerolaViewer.jsx`. The document, and the model page's bar
  (`toolBar` in `ui/src/viewlist.jsx`) floating at the bottom with the documents
  in its list; `?d=<id>` picks the document, and a row rewrites it, and the
  sheet a schematic reports (`onSheet`) is written into the address here, both
  through `address.js`. It holds which document is open, what the open view
  can do with Fit and Frame (`docBar`, `onTools`), whether the window is
  narrow, and the build's comments as the model page holds them over a
  document (`ui/src/comments.jsx`)
- `ui/src/comments.jsx` — the comments both pages share: loading the
  project's queue, the draft on a document, Send and resolve, the header's
  button with the open count, the composer and the rail; what a rail row says
  and opens is `ui/src/feedview.js`
- `ui/src/viewlist.jsx` — the bar at the bottom of both pages and the list of
  views in it: `toolBar` (the views, then Measure, Comment, Add primitive, Fit,
  on the model's page in a browser with AR Quick Look or WebXR AR (Chrome on
  Android) `AR` (`arBtn`, see `ui/src/ar.js`), Frame, Split (a second view
  beside the page, at every width with Fit, AR and Settings), Settings, a tool
  that does not apply drawn out of service, Settings among them where no model
  is on screen; the Settings card, `settingsView` and `settingsCard`; with a
  document open, `DocFile` on the strip to the bar's left: Download and Copy
  link of its file, in words where they fit beside the centred bar and as icons
  where not), the button
  and the card it opens upwards with the views and then the documents
  (`documentRows`: a row each but for a hidden one), the styles of the bar,
  the card and the document's layer, and `savePng` (Frame's file). The views
  are a strip of pills while they fit (`VIEW_TABS_MAX`) and nothing else needs
  a row; with documents they are the card.
  `chromeview.js` builds the model page's values and `DocShell.docBar` its own
- `ui/src/DocumentView.jsx` — one document, as both pages draw it: markdown
  drawn by `ui/src/docmd.js` (markdown-it with HTML off, its tokens turned into
  React elements, relative links resolved from the document's directory, a link
  to another listed document or to the page's own address (`?v=open`) opening
  it on the page through `docLinks`, short
  table cells kept on one line), PDF, HTML and SVG in an `<iframe>`, a picture
  as `<img>`, a KiCad design by `ui/src/KicadView.jsx`, a text file
  (`shownAsText`: `TEXT_TYPE`, or a `FILE_TYPE` of a text extension) fetched like markdown and shown as it is in a `<pre>`, a CSV among them as a
  table (rows read by `ui/src/csv.js`, cells styled as markdown's), and anything the page
  draws nothing of (`FILE_TYPE`) as a panel with the file's name, its extension
  and size, under the picture of a DXF when the entry carries `preview`; every
  document is downloaded from the strip at the bottom (`DocFile`). Both pages
  draw their document layer through `DocumentLayers`, which keeps every KiCad
  design opened on the page of this build mounted and hidden while another
  document or the model is on screen. DocShell draws it under its list; the
  model page draws it over the
  3D area when a document is chosen in the view list (the rows are built in
  `chromeview.js`, `?d=` is read on arrival in `HammerolaViewer.load`)
- `ui/src/KicadView.jsx` — a KiCad DESIGN: the listed schematic, board and 3D
  model with one path minus the extension (`designKey`), one view per listed
  member — a `<ecad-viewer source-mode="host">` for the schematic and for the
  board, `BoardView3D` for the `.glb` — all mounted, the one on screen the open
  document the page hands down (`doc`; the rows that choose it are the page's
  list), the others hidden by `visibility` and the viewers told
  `setActive(false)`. It fetches the files out of the build and hands each
  element its own (`designSources`), and it is where the views are LINKED: a
  single click selecting a part in one view selects it in the others
  (`ecad-viewer:selection`), a click on nothing or Escape clears it in all of
  them, and a click — right on every view, left too on a net of the
  schematic — opens one menu (`menuFor`): a row per member for a part, its
  datasheet, a row per place of a net on every sheet (read by `kicadnets.js`;
  a `#PWR` power symbol is its net) and the board's, opened on the row of what
  was clicked and stepped through with ‹ ›. A step to another member asks the
  page to open it (`onOpen`) and, once it is on screen, calls
  `requestCrossProbe` on its element with the designator, the net, or the
  place's sheet and occurrence; a step on the view on screen asks its element
  straight away, and the menu stays open. The schematic is one plane of all
  its sheets, and the address names none of them. What is under a right click is the element's own answer
  (`selectAt`), and the menu is built from the selection it reports. The two
  elements are each other's inset peer (`linkInsets`): in inset mode — the
  bar's Insets on the schematic and on the board, or `I` — a pin of the
  schematic opens a window of the board around its pad and a pad of the board
  one of the schematic around its pin, and a click pins it instead of selecting
  or opening the menu; the elements say the mode in `ecad-viewer:inset-mode`,
  which lights the tool, and Escape goes to the datasheet's window first, then
  to the menu, then to the insets of the view on screen (`escapeInsets`); the
  page takes Escape for both elements (`enableInsets({ hostEscape: true })`). A
  PCB inset turns to the 3D board on `T`: the 3D view is the board element's 3D
  scene (`setInset3D`). One net is lit at a time, on the board and in 3D alike:
  the board's panel reports what the board lit, a click on copper in 3D lights
  it on the board (`setHighlightedNets`), and a part selected anywhere or a click
  on nothing puts it out. With the page split (`BuildPage.jsx`), the design in
  the other half follows the reader too (`say`, `fromPeer`, over `splitlink.js`):
  a part picked in any view, a net — the board's name of it, from a schematic
  net, copper or the 3D view — and everything put out; the other half lights it
  in every view it draws, the one on screen included, its camera gliding to the
  part or the net at the zoom it has (`glide` on `requestCrossProbe`, the fork's
  `base/camera-glide.ts`; in 3D `glidePart`), and sends nothing of what it
  applied back. The
  viewer is `static/_v/ecad-viewer.js`, built from `ecad-viewer/` and imported
  by URL on first use (`loadEcadViewer`); the insets are its own code, and so
  are the wheel over it and over an inset, the look of a selected footprint, the
  pins of a symbol the file gives no pin records and that hit test, edited by
  us (`static/_v/PROVENANCE.md`, "Our edits")
- `ui/src/BoardView3D.jsx`, `ui/src/board3d.js`, `ui/src/board3dcopper.js` — the
  3D view of a board: three
  and `GLTFLoader.js` imported by URL from `static/_v/` (three's own add-ons,
  `static/_v/PROVENANCE.md`) and the camera turned by the model's own trackball,
  `CADTrackballControls` out of `static/_v/three-cad-viewer.esm.js` at the
  model's speeds, all on first use; the `.glb` of
  `kicad-cli pcb export glb` drawn on demand and only while on screen, or drawn
  into a PCB inset of the board element (`scene3d`, the fork's `InsetScene3D`),
  which loads it off screen too. The copper is not the `.glb`'s: once the board
  element has its files, the view draws the copper the element hands
  (`getBoardCopper`, "Our edits" 18) as a mesh per layer and hides the `.glb`'s,
  which carries no net. A click on copper lights its net; the panel at the top
  left, in `PcbPanel`'s look, names the lit net and holds Isolate and the
  stackup separation. `board3d.js` and `board3dcopper.js` are the parts that need
  no WebGL: which nodes are parts (a child of the scene root named by its
  designator), merging a part's meshes, lighting one part on copies of its
  materials, framing it, gliding the camera to it at its distance (`glidePose`,
  `glideFrame`); which of the `.glb`'s board layers are copper, mask and
  silkscreen, our copper's meshes and shader, the drills cut out of it, the
  separation's offsets and fades, the camera of a 3D inset
- `ui/src/ar.js` — View in AR: the model view on screen as a USDZ file that
  iOS opens in AR Quick Look at 1:1. `arSupported` asks the browser
  (`relList.supports('ar')`); `arScene` copies the faces the viewer draws of
  each shown part, scaled from millimetres to USDZ's metres and turned to its
  Y up, the model standing on y = 0; `usdzOf` hands that to three's `USDZExporter.js`,
  imported by URL from `static/_v/` (`USDZ_EXPORTER_URL`, with `fflate.module.js`
  beside it, `static/_v/PROVENANCE.md`) on first use; `openQuickLook` clicks a
  hidden `<a rel="ar">` with an `<img>` inside. The file is made on the reader's
  tap on the bar's `AR` beside Fit, not before (`openAr` in
  `HammerolaViewer.jsx`, `usdz()` of the viewport), and the address carries
  `AR_FRAGMENT`, which turns off the pinch that rescales. A browser with no
  Quick Look whose WebXR answers `xrSupported` (Chrome on an ARCore Android
  phone, asked once at mount) gets the same button for the same scene on the
  page itself: the tap asks for an `immersive-ar` session at once
  (`requestXr`, its DOM overlay one × that ends it), and `showXr` draws the
  scene on a renderer of its own, at 1:1, in the `local` space ahead of where
  the phone was at the start (`arPlacement`), with no floor looked for
  (`openXr` in `HammerolaViewer.jsx`, `webxr()` of the viewport). Over a
  document the button stays, out of service, and so it is while the file is
  made or the session runs (`arBtn` in `chromeview.js`)
- `ui/src/GerberView.jsx`, `ui/src/gerber.js` — a zip of Gerbers (document type
  `gerbers`): `gerber.js` reads the zip in the browser (central directory,
  `DecompressionStream('deflate-raw')`), tells each file's layer by its
  `%TF.FileFunction` and orders and colours the layers, and loads the vendored
  `wasm-gerber-renderer` (`static/_v/wasm_gerber_processor.js` and its `.wasm`,
  `static/_v/PROVENANCE.md`) by URL on first use; `GerberView.jsx` draws the layers
  on a canvas through its `GerberProcessor`, with pan, zoom, a layer panel at
  the top left (Top/Bottom, an eye per layer); the zip is downloaded from the
  strip at the bottom, as every document is
- `ui/src/loadbar.jsx` — what the document views (the 3D board, a KiCad
  design's 2D views, the Gerbers, markdown) show while their file comes in:
  `fetchBody` reads the answer chunk by chunk and counts each one on a `meter`,
  which reaches the screen at most once per frame, and `loadBar` is the label
  (`Loading… 2.1 / 40.7 MB`, then `Preparing…`) and the bar, filled against the
  document's `bytes` in meta.json. The model page draws the same bar over the
  model while the viewport reads a view file, from the viewport's
  `hmr:progress` counted against the view's `bytes`
- `ui/src/PcbPanel.jsx` — the board view's own panel over the top left of its
  canvas, where the model's parts tree stands (the viewer's panels are hidden by
  `hide-chrome`): layer presets, a row per layer with an eye and an
  active-layer click, the zone fill opacity (dimmed to
  `ZONE_OPACITY` on open), and the net of the last click, lit whole through the
  viewer's own highlight and told to the page (`onNet`), which lights it in 3D.
  The viewer owns the state; the panel re-reads it
- `ui/src/kicadbom.js` — a KiCad design's BOM, a document the hub does not
  publish: `withBoms` lists one after every schematic as meta.json comes in
  (`loadMeta` in `hub.js`), under the schematic's file, so `KicadView` draws it
  as a member of that design; the rows are what the viewer computes from the
  schematic it has loaded (`getBomItems`, `static/_v/PROVENANCE.md`, "Our
  edits"), put in KiCad's order of designators by `bomRows`; and the table's
  pure half: the rows split into a part per designator, its type and package,
  a value's magnitude, the number a `Price` field says (`priceOf`), each
  column's filter entries (`bomFilters`), the search and the filters, the
  grouping and the sort (`bomTable`), and the total under the table (`bomTotal`);
  for the assembly view, how each part is lit (`partLooks`), the size of a
  picture with the board's proportions in the room it has (`pictureSize`) and
  which part a click on a picture of the board is on (`boardPoint`,
  `insideOutline`)
- `ui/src/BomView.jsx` — the BOM on screen, a member `KicadView` draws and keeps
  mounted: a search field and a grouping switch over a table whose every head
  sorts it by a click on its name and filters it from its funnel, a list of the
  column's values with checkboxes drawn after Grist's filter, all its own
  state; a
  designator selects the part and opens the board (`onPart`), a datasheet
  opens the build's document in `KicadView`'s window (`onDatasheet`, from
  `kicadsheets.js`) or a web address in a new tab; the Price and Sum columns and
  the total under the table. Its `Assembly` button, over a design with a board,
  adds the assembly view: the board's top and bottom, each that side alone
  drawn by the board's element (`renderBoardPicture`, "Our edits" 19) at the
  board's proportions (`getBoardPictureSize`), in a band held over the
  scrolling table, a canvas over each lighting the parts of the row selected or
  under the pointer and the placed ones in their boxes, pads included
  (`getFootprintBoxes`), a click on a part selecting its row, and the Sourced
  and Placed checkboxes, kept in this browser by project and design
  (`readAssembly` in `store.js`)
- `ui/src/kicadsheets.js` — which file a part's `Datasheet` field names:
  reference → value from the placed symbols of the schematics and the
  footprints of the board, the value read as KiCad reads `${KIPRJMOD}` and
  matched to a listed document (`KicadView` offers it as an item of the part's menu and shows it in a window over the view);
  and each part's `Price` field for the BOM (`partPrices`)
- `ui/src/kicadnets.js` — where the sheets of a schematic name a net: each
  sheet's global, local and hierarchical labels, power symbols (`#PWR`, the
  net their `Value`) and the sheet pins of its sheet symbols, by sheet and by
  uuid, each with the name the board gives
  its net (`/amp/OUT_C` for a local label on the sheet `amp`; hierarchical labels
  of one name share the one the board has; the bare name where the board has
  that and not the name with a path), which `KicadView` asks the board for
  and lists as a row per place of the net on every sheet in its menu
- `ui/src/splitlink.js` — the other half of a split page (`BuildPage.jsx`) as a
  window: the frame's parent in the frame, the frame's window on the outer page
  (`peerWindow`); `tellPeer` posts a link of `KicadView`'s to it, `listenPeer`
  hears only it
- `ui/src/sexpr.js` — the reader of KiCad's s-expressions that `kicadnets.js`
  and `kicadsheets.js` read a design's texts with
- `ui/src/viewport/joints.js` — the joints and poses a view document declares
  (issue #143), as pure arithmetic with no three.js: which nodes each joint
  moves (`jointNodes`) and where a node stands at a value (`jointPose`,
  `M(v) ∘ loc`). `parts.js` writes it onto the groups composed after the Move
  tool's offset (`stand`, `applyJoints`), the element takes the values from the
  page (`setJoints`), and the page's motion row in the parts tree holds a slider
  per joint, the poses and Reset (`motionFor` in `HammerolaViewer.jsx`). It also
  holds the arithmetic of dragging a jointed part in the scene (`jointAbove`,
  `rayAngle`, `slidBy`), whose press `tools.js` takes while the motion row's
  switch is on (`jointDrag`, off at load) and whose values go up as
  `hmr:joints` to the slider's own path
- `ui/src/overlaps/` — where the parts of an assembled view intersect, computed in
  the reader's browser the way Boger's pcb-visualizer shows it
  (github.com/wirenboard/pcb-visualizer): each KiCad board (laminate plus its
  `_parts_*` meshes welded into connected pieces) against every non-`mock` part
  outside the boards and against the other boards, exactly with `manifold-3d`
  (WebAssembly), above the gate's 1e-3 mm³, grouped into zones within 2 mm.
  `boards.js` holds kicadboard's record names (a test keeps them in step with
  `src/cadbuild/kicadboard.py`), `engine.js` the pure computation, `worker.js` the
  Web Worker that fetches the view file at the revision's own address and runs it,
  `index.js` the page's `findOverlaps`. The worker and the `.wasm` are two more
  outputs of `make ui` (`hammerola-overlaps-worker.js`, `hammerola-overlaps.wasm`).
  The build is not involved: the gate refuses solid overlaps at push, this shows
  every overlap, the boards' meshes included, in the viewer
- `ui/src/overlapsview.js`, `ui/src/viewport/zones.js` — the «intersections» row
  above the parts tree of an assembled view with a board (hidden while a joint or
  the proposal moves a part), the panel it opens in place of the tree like the
  comparison's, and the zones in the scene: red volumes drawn after the
  translucent pass, orange boxes over everything, the camera framed on the
  selected zone and given back on «Back to assembly»
- `viewer/` — the viewer LIBRARY's own source: `three-cad-viewer` forked into
  this tree (MIT, issue #14; the tag and commit it sits on are recorded in
  `static/_v/PROVENANCE.md` and nowhere else, so an upgrade moves one file),
  because what we need from it are two edits to
  its BUILD — `external: three`, so three ships once beside the bundle instead
  of inside it, and an index that re-exports three's namespace. A fork kept as
  SOURCE is what makes those two rebasable onto the next tag; a patched artefact
  would not be. `make viewer` builds it into `static/_v/` and copies three's two
  files in beside the bundle. The outputs are committed and the inputs are not:
  `viewer/node_modules/` and `viewer/dist/` are gitignored, and the directory as
  a whole is in `.dockerignore` — the image serves the built files and has no
  use for a node toolchain. `static/_v/PROVENANCE.md` has the commit it was
  taken at, the two edits, and how to upgrade
- `ecad-viewer/` — the KiCad viewer's own source: `krishna-swaroop/ecad-viewer`
  forked into this tree (MIT; the commit it sits on is recorded in
  `static/_v/PROVENANCE.md` and nowhere else), at the fork's own paths and cut
  down to what builds the two files the hub serves, because what we need from it
  are edits to its CODE — how a selection and a highlighted net look on the
  board, the wheel, a symbol's pins without pin records, a hit test the page can
  ask (`selectAt`), a board's outline and arcs, a board KiCad 5 wrote, the
  board's copper for the 3D view (`src/ecad-viewer/board-copper.ts`), a side of
  the board for the BOM's assembly view (`src/ecad-viewer/board-picture.ts`). The
  windows of the other document a pin or a pad opens (`src/ecad-viewer/insets/`
  of `packages/ecad-viewer-app/`) are the fork's. A fork kept as SOURCE is what makes those rebasable onto the
  next commit; string replacements in the minified bundle would not be. `make
  ecad` builds it with the fork's own script into `static/_v/`. The outputs are
  committed and the inputs are not: `ecad-viewer/node_modules/` and
  `ecad-viewer/packages/ecad-viewer-app/build/` are gitignored, and the directory
  as a whole is in `.dockerignore`. `static/_v/PROVENANCE.md` has the commit it
  was taken at, what was left out, the edits, the hashes that prove it builds
  Prism's two files byte for byte without them, and how to upgrade
- `ci/Dockerfile.test` — the container the Python suite runs in, in both workflows.
  Not the artefact: the shipped image is the Dockerfile at the root, which installs
  requirements.lock with `--require-hashes` and no test dependency at all. This one
  is python:3.11-slim plus git, the CAD kernel's system libraries and
  requirements-dev.txt, all of which the test step would otherwise install on every
  single run. Its tag is a hash of this file and the two requirements files — the
  same three that make up its build context — which is what makes reuse on the
  runner's persistent daemon safe: a stale image cannot answer to a current name.
  `tests/test_ci_kernel_libs.py` holds its library list to the Dockerfile's
- `ci/smoke.py` — the gate between build and publish: ten checks (a)–(j) the
  test suite structurally cannot make, because it runs against a checkout and
  never looks at the artefact. (b) proves the startup guard fires and NAMES the
  missing variable. It used to prove more — that the guard names EVERY missing
  variable, not just the first — and it could, because there were two
  credentials; with one (`HUB_ADMIN`) that property moved to
  `tests/test_config_errors.py`, which can hand the guard a settings class with
  several required fields. Read `REQUIRED_VARIABLES` there before assuming the
  gate still covers it.
  (h) and (j) are the checks here that make a REQUEST. (j) asks the git route
  with the token and without and looks for the push hook; (h) asks the running
  container for the three `/start` files, two of which are assembled when the
  request arrives and so cannot be checked by naming a path at all. It is a
  witness for the whole client only because the assembly REFUSES when a module
  reachable from `hammerola/cli.py` did not reach the image
  (`onboarding._refuse_unimportable`); the glob that collects those modules
  cannot see a file that is not there, so without that refusal a stripped image
  served a 200 and an archive that died on the laptop that downloaded it
- `docs/SPEC.md` — requirements, verified facts and the work plan (section 8A)
- `docs/ui-brief.md` — what the interface is FOR, and the vocabulary its panels
  use; `docs/viewer-api.md` — which of the vendored viewer is a public API and
  what `ui/src/viewport/` reaches into at its own risk. Listed here because the
  only way in used to be a comment inside the code that needed them (#100)
- `main.py` — thin entry point over `src/`

