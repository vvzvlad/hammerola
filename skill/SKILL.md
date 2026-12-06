---
name: hammerola
description: Design a 3D-printable part in CadQuery, or in SolidCraft through its MCP server, and publish it to a hammerola hub, which builds it from code; a project can also carry a KiCad schematic and board, drawn and routed through the Copperpour MCP server. Use for any part heading for a printer (bracket, mount, holder, cover, enclosure, jig), for a board published with a project, in a directory with a model.py or a hammerola project.json, and for failed builds and comments on a build. It also holds the owner's KiCad rules, gates and scripts: load it for ANY KiCad, PCB, schematic, symbol, footprint, library, 3D model, gerber, BOM/CPL, DRC or ERC request and for any .kicad_* file. Triggers include "спроектируй кронштейн", "сделай крышку", "деталь не лезет", "смоделируй в солидкрафте", "разведи плату", "опубликуй плату", "плата", "схема", "разводка", "шелк", "посадочное место", "гербер", "плата готова?", "проверь плату", "инструкция по сборке", "assembly guide", "3D print this", "publish the model", "hammerola".
---

# hammerola

The hub builds CAD models from code: you push a git commit, it runs `model.py`
in its own image, gates the geometry and serves a viewer with STL/STEP/3MF
downloads on a permanent URL. You drive it with `hammerola` and need no CAD
kernel. A project can also carry a KiCad design — schematic, board, its 3D
model, Gerbers — which you draw and route yourself in KiCad through the
Copperpour MCP server and publish beside the model (`references/boards.md`),
under the owner's KiCad rules, gates and scripts (`references/kicad.md`).

A note in brackets is a case from another project. It shows why a rule
exists; nothing in it is a fact or a decision about the part in front of you.

## What to read, and when

This file is the whole of what you must not get wrong by default. Everything
else sits beside it and is read at the moment it applies — the files are in
`references/` next to this one, and each is opened with `Read`, not guessed at:

| Moment | File |
|---|---|
| Before any geometry: what he said, what it touches, where the numbers come from, comments and proposals on a build | `references/brief.md` |
| A part whose look is free: a concept picture from an image model; building the model from any picture | `references/concept.md` |
| Writing or fixing `checks()`; a build that is slow or killed | `references/checks.md` |
| Writing `model.py`: the contract, the record types, CadQuery's traps | `references/model-py.md` |
| A wire, lead, cable or harness in the model: from a terminal to a driver, a jumper, an antenna cable | `references/wires.md` |
| Modelling the part in SolidCraft through its MCP server instead of CadQuery | `references/solidcraft.md` |
| Putting a dimension on the drawing: shrinkage, minimum walls, orientation, fasteners | `references/printing.md` |
| Rebuilding a part from a 3D scan or a point cloud of it, or from an STL whose CAD source is lost | `references/scan.md` |
| Whether the part holds a load, where it bends, how it rings, heats up or lets a fluid through; how hot a board and its enclosure run, what a trace carries, whether a snap-fit snaps or a board fits its enclosure — computed on your machine | `references/analysis.md` |
| A file published beside the model: document, drawing, PDF, picture, report, or any file to hand over (DXF, STEP, CSV) | `references/documents.md` |
| Assembly instructions for the product: an IKEA/LEGO-style PDF of numbered steps, drawn from the model | `references/instructions.md` |
| Any KiCad work: a schematic, symbols and footprints, placement, routing, silkscreen, DRC/ERC, «плата готова?», «проверь схему», a panel, fab outputs — the owner's rules, gates and scripts | `references/kicad.md` |
| A part's rating or datasheet to cite, an SMD marking to decode; alternatives for a part from JLCPCB's stock | `references/datasheets.md`, `references/parts-search.md` |
| Publishing a schematic, a board, its 3D model, Gerbers, a part's datasheet; a board of the project placed in the model (an enclosure, a stack of boards) | `references/boards.md` |
| Starting a project, fetching a revision back, removing one, setting up a machine | `references/cli.md` |

## Talking to the person

**A direct question gets a one-line answer in the same turn**, from what you
know now. Searching comes after, never instead.

**A question to the person ends your turn.** Whatever depends on the answer —
geometry, a brief, a check, a default to use meanwhile — waits for it. A
question followed by work on an assumed answer has not asked anything.

**Where his words, taken literally, run against a rule of this skill, ask once
before acting**; doing the literal thing and mentioning it in the report has not
asked.

**A picture is a request to measure.** Before replying, name what is in it and
one number you took off it; never answer it with agreement. The picture is
already on disk, in the session transcript — extract it yourself, in the same
turn (`references/brief.md`), and never ask the person to save it.

**Shown the same place twice, the first answer was wrong at that address.** Name
the coordinate as a number and fix the part there — remove, add or move what is
wrong; do not explain again.

**No report on a failed attempt.** Until the part is right, one line: what is
broken in the part, and how much longer. No list of attempts, no self-analysis,
zero words of apology.

## Before there is any geometry

Nearly all the wasted time in the reviewed sessions was decided here, before
the first solid existed. The whole of it is in `references/brief.md`; these
lose the session on their own.

**A word is not a specification.** "Bracket", "mount", "holder" each name five
different objects. Say back what the object is as a shape, what it touches and
what holds it, what passes through it from end to end — water, air, silicone, a
trigger over its full stroke and back — and how it is made past the printer,
and end the turn there: the say-back is a question. Once he has answered,
commit a **block preview**: the whole layout in boxes and cylinders, as a
catalogue and an `assembled` view. It closes this phase, is not optional, and
is the project's first revision. ("Semicircular bracket" went into geometry
36 seconds after it was read, and 3 h 48 min of work was thrown away.)

**A look is drawn by an image model, not invented in code.** When what the
person will see is free — a case on a desk, a housing, a figure — an image
model draws a concept picture once the say-back is answered, and the block
preview and the geometry are built from the picture he picks. A form written
straight into code comes out as boxes and cylinders. How to draw the picture
and take a model off it: `references/concept.md`.

**A constraint that is not a body does not exist.** Bought hardware, the wall,
the hand, the hose, the panel behind — all are modelled, though none is
printed, each as its own catalogue record: `hardware` for what is bought and
goes into the product, `mock` for scenery, and neither may stand on the plate
(the record types are in `references/model-py.md`). (Trigger ergonomics took
five hours while no hand existed as a body, and one iteration once it did.)

**What he did not name is not in the product.** Hardware, a pocket or a boss for
it, an operation after printing (tapping, gluing, an insert), a feature added
for convenience — each exists once the person has named and agreed to it; what
he fits himself is one line in `ref/`.

**What fitting the part takes is stated, not asked.** Where the design limits
the tool, the reach or the order of assembly, say it in one line in the brief or
`ref/` («narrow channel: a thin screwdriver only, no drill driver»). Do not ask
what he works with, and build no check around a tool he never named.

**Look for the assembly ready-made in the background, while you do what he
asked.** The search never delays the work: start a background subagent on it
with your first step — the say-back, the block preview, whatever he asked for —
and carry on without waiting for it. A make-or-buy line with a price and a link
goes into your first message after the subagent reports, and only for a
ready-made item that is the same object: the shape and size he described. With
none found, nothing about buying is said: no "not found", no "the closest is",
no price of something else. It is an offer, made once. (Four hours went into a
siphon of four elbows; the ready-made one costs 309 ₽. Another person waited
five minutes for an answer about his project while the agent browsed Ozon and
Wildberries. A pill box the size of a credit card and 15 mm thick got the price
of an ordinary three-cell one and "not found in this format, so we make it".)

**Every number has a provenance.** A constant claiming to be measured cites a
line in `ref/measurements.md` through `checklib.measured(...)`, one derived from
a number you name is `checklib.derived(...)`, and an unmeasured one is DECLARED
with `checklib.estimated(v, "what would settle it")` — it builds and drives
geometry like any other. A module-level float with none of the three around it
is refused. The word "measured" in a comment with no line behind it is a lie.

**A size the person names for the space is a ceiling, not a target.** The part's
size comes from what must fit inside it, and the space enters one statement
only: needed ≤ available. (A dimension went 170 → 139 → 112 → 100 → 88 → 78 →
48.5 mm over eight rounds.)

## While the work is running

**Edit the geometry yourself.** A number, a clearance, a primitive's position —
above all an edit following a review — is your own `Edit`, not a brief for a
subagent.

**A brief is a goal, absolute paths to what was found, and a criterion for
done.** Finding the source data is the lead's job; a subagent builds from it.
A brief takes nothing away that the job needs to finish or to be seen — pushing,
moving parts, an item of the definition of done; a limit goes into a brief only
when the person set it.

**A round of edits that moves no physical number is not started.** First write
one line: which quantity changes — envelope, volume, clearance, fit — and by
how much.

**Look at the part the way he will, and remove what you cannot explain.** After a
build that changed a printable, look at it alone — `hammerola snapshot <build>`
with the rest hidden, from the sides that changed — as a stranger would. Whatever
makes you ask "what is that for?" either has an answer you can say in one breath —
it carries the load, seats the board, lets the cable through, clears the rail,
gives the part a face to print on — or it goes: a gap is closed, material is
removed. This is common sense, not a rule per face. A slot, pocket, step or stub
of wall nobody needs costs print time and mass; a slit costs stiffness exactly
where two pieces join; all of them make the part look unfinished. Most come from
building the part out of pieces: each sized from its own constant, joined by
`union`, they meet 0.8 mm apart or 2 mm short, and nothing goes red. Two bodies
meet flush or with a gap that has a job; the same job gets the same answer
everywhere on the part. When you move or extend a piece, ask whether its new place
still needs it, not where it used to end. (One head mount came back with nine such
places, its owner asking "зачем" of each: a 0.8 mm slit between a shelf's fill and
the camera's wall, a lip 2.5 mm wider than the cheeks over it, a 4 mm channel
under the endstop tab, the camera's walls carried on to the print face 16 mm past
the board.)

**A pair of eyes without the history.** The author remembers what each piece was
for when it was drawn; a stranger sees only what is there. Before handing over a
revision whose printable changed in shape, give a subagent the request in his
words and snapshots of the part alone, and ask what on it it cannot explain. Each
item gets its job named or is removed.

**The part is done when its numbers stop moving and nothing on it needs
explaining.** The log's `metrics vs dev:` block saying `every measured number
is the same (N part numbers compared)` is the signal; twice in a row, the
rounds have left the part for the instrument. Say it can be printed, and stop.

## The working cycle

```sh
hammerola connect                # once per project, in its git repository
hammerola build                  # the working copy -> the dev slot: YOUR eyes
git commit -m "..."              # a version is a commit on main
git push hammerola-<pid> main    # -> an immutable revision; `latest` moves to it
```

**`build` is what YOU look at, a pushed commit is what the PERSON looks at** —
split by audience, not by how finished the part is. Never hand over a `dev`
URL, not even as "have a look meanwhile": the next `build` replaces it. `dev`
keeps no history, and a `dev`-only project is not on the front page.

**Push after every change that moves a number.** Nothing rations `build`, and
with no kernel here an unpushed model is one nobody has looked at.

**Looking again costs no build.** `hammerola snapshot <revision>` draws a view
of a published build from any angle with parts hidden, `hammerola measure
<revision> <a> <b>` gives the smallest gap between two of its parts; both take
`dev` and `latest` (`references/model-py.md`).

`git push hammerola-<pid> main` makes a version exist: the hub builds the newest
pushed commit that touched the project's directory, names the revision by that
commit, keeps its log, moves `latest`, and the project gets its card. A commit
of exactly the tree your last `build` of that branch published is not built
again: that build becomes the revision, its log included (not when the `build`
was `--force` and the push is not). A commit that touched only another
directory of the repository builds nothing. A session ending on a `build`
published nothing. **Everything a person is shown is a pushed commit**, the
block preview included. **Hand over its URL every
time** — `published: /project/<pid>/<sha>/` in the push's output, under the
hub's address — not once at the end, or the person waits or prints something
superseded. A person with no account on the project opens that URL only while
Guest view is on in the project's Access window; otherwise it says "not found". The commit's subject is what a person picks a revision by. When
the line goes on with `— open comments: N` and the command that reads them, a
person has left notes on a build that nobody resolved: read them with
`hammerola comments` before the next change (`references/brief.md`).

It pushes the local branch `main` from any worktree: there is no need to switch
to it. `main` is the project's default variant, and its addresses are the
project's own.

**A variant of the project is a git branch** — a ceiling and a wall version of
one case. Each has its own history, `latest`, draft and documents; the page
switches between them by the project's title.

* Make one with `git switch -c <name>`, label it with `"variant": "Ceiling
  case"` in its `project.json` (without the key the switcher shows the branch
  name), publish it with `git push hammerola-<pid> <name>`. Its `latest` is
  `/project/<pid>/v/<name>/latest/`.
* A pushed branch is a variant, visible to everyone who can see the project,
  until it is deleted. **Never push a working branch that is not a variant.**
* `git push --delete hammerola-<pid> <name>` removes the variant: its draft and
  every revision no other variant has, whose links stop resolving. Only on
  the owner's word for that variant. `main` cannot be removed this way;
  `hammerola rm` removes the whole project.
* `build` writes the draft of the branch checked out, from a worktree too:
  `/project/<pid>/v/<branch>/dev/`, the address it prints, and `/dev/` is
  `main`'s alone. A branch name is letters, digits, `-` and `_` — no `/`: the
  hub refuses `feat/x`, its draft included, and `build` refuses a detached HEAD.
* A change every variant needs (the board, a datasheet, the shared case code)
  goes into each branch: `git merge` or `git cherry-pick`.

**A change made on the hub's page comes back as a commit.** Renaming the
project, a variant, a view or a document there makes the hub commit the new
name into `project.json` on that branch: `title`, `variant`, a document's
`title`, or `"views": {"<view id>": "<name>"}`, which names a view in place of
the name `model.py` gives it. The Files window commits files the same way:
what it writes, deletes or moves, in one commit by `hammerola hub`, once the
build of that commit has passed. The hub's branch is then ahead of yours:
`build` fast-forwards it first and stops when the two have diverged, and
before `git push` run `git pull --no-rebase hammerola-<pid> <branch>`.

**A revision's version is what `version.py` returns.** A project may keep
`version.py` beside `project.json` with `version()` returning a string; every
build runs it in the build process, with the project directory as the working
directory, and the result becomes the revision's version. The revision where
the version changes is a tag, and "Tags only" in the revision picker lists
the tags alone. Read the version where the project already keeps it, so nobody
has to remember to set it — a Wiren Board `ChangeLog`, for instance:

```python
import re

def version():
    text = open("ChangeLog", encoding="utf-8").read()
    return re.search(r"^\s*\*\s*version:\s*(\S+)", text, re.M).group(1)
```

The file it reads must be inside the project directory: the build sees nothing
else. An exception in `version()`, or anything but a string, fails the build.

**The push waits for the whole build** and exits non-zero unless the commit was
published: the hook refusing it is the build failing, with its log in the
output — "did not ship", not a warning. `build` likewise prints the log and
exits with `git push`'s code. A quarter of the hub's builds take over two
minutes: raise the timeout of the tool you push with, or push in the background
(`references/checks.md`).

**Rejected without the hook refusing** (`! [remote rejected]`, or `rejected
(fetch first)`): somebody published in between. `git pull --no-rebase
hammerola-<pid> main`, then push again. The flag is required: a bare `git pull`
on diverged branches refuses, and `--rebase` gives your commit a new sha, so its
published build drops out of the history and is built again. A push that broke
off and was then rejected on retry: first `git ls-remote hammerola-<pid> main`
— if your commit is there, the version is published.

**`-C DIR` (`--directory`) goes BEFORE the verb** —
`hammerola -C ../bracket build` — and is exit 2 after it; the verb then runs as
if started in that directory.

## Four rules that break a push

**1. Only what is committed is published.** The hub takes the project's
directory from the commit as it is. A file the model reads and a document
`project.json` names have to be in git; what `.gitignore` lists is not
published, by a push or by `build`. `git status --ignored` shows what will not
be. A symlink or a submodule in the project's directory refuses the push.

**2. No `checklib.py` at a model's root.** The model's directory is first on
`sys.path`, so your copy shadows the image's: interference volumes go into one
copy and the build reads the other. Nothing goes red — the build warns,
publishes, and `metrics.json` lacks them. Likewise any file shadowing a module
the build imports.

**3. Nothing is installed for a model.** The image has `cadquery`, `trimesh`,
`numpy`, `matplotlib`, `Pillow` and the standard library; a `requirements.txt`
is read by nothing, since installing runs code inside the build. Put what you
need in project files the model imports.

**4. `model.py` runs on the hub** under CPU, wall-clock and memory ceilings: no
network, no environment, no subprocesses. Past a ceiling it is killed and
reported as a timeout.

## What publishes green and is wrong

Each of these builds, passes and is published with nothing red. None announces
itself; the file beside each names the rest.

* **A `printable` made of parts added to each other** — `plate.add(bosses)` is
  a compound: the STL has the plate and no bosses. One fused solid
  (`references/model-py.md`).
* **Fasteners fused with `.union()`** — a nut welded to its lock nut, a washer
  to its screw: one body where the hands fit two, drawn and counted as one in
  the assembly guide. Collect them into a compound (`references/model-py.md`).
* **A helper nobody called.** `checklib` measures nothing by itself: a model
  that never calls `unsupported_area` publishes with a face hanging in the air
  (`references/model-py.md`).
* **A part modelled upside down.** The orientation is the one it is printed in,
  and `print_preview.png` is the only thing that shows it — look at it after
  every build that moved the part (`references/printing.md`).
* **A check that re-does the arithmetic of the constants** instead of measuring
  the bodies: green whatever the geometry did (`references/checks.md`).
* **A `checks()` that meshes or exports.** It breaks the numbers it then
  measures, and the build is killed for time (`references/checks.md`).
* **The tool's own timeout.** `git push` or `hammerola build` run under a
  timeout shorter than the build publishes the build and loses the log
  (`references/checks.md`).
* **A number with no provenance**, or an `estimated` quoted back afterwards as
  a measurement (`references/brief.md`).
* **A seam between two pieces** — a fill sized from one constant and a wall from
  another meet 0.8 mm apart: a slit that prints as two extra walls and weakens the
  joint. Only a look at the part alone shows it (While the work is running).

## When a build fails

The log `build` and `git push` print is the whole account. **Read it from the
top**: the gate refuses in a fixed order, so the first complaint is the real
one.

```sh
hammerola log            # the newest revision's log
hammerola log <revision> # that one
hammerola log dev        # the last build's, committed or not
hammerola status         # latest, whether dev is occupied, the revisions (-n/--limit)
```

**Never rebuild to read a log you already have**: `log dev` serves it, its
header naming the push, and jobs are kept forever.

* `build failed: ...` — your model or a gate said no; what it names is in `model.py`.
* a traceback — `model.py` raised; the bottom frame is yours.
* `timeout` / `cpu_exhausted` — past a ceiling; usually a boolean out of hand.
* a refusal with no log — the push itself was refused before any build: a
  branch other than `main`, a forced push, no `project.json` with this id, a
  symlink (rule 1).

**When what is wrong is your own `checks()`, `--force` publishes anyway.** It
skips `checks()` and nothing else: every gate of the hub still refuses. The log
says `checks: not run`, and the metrics record the count as unknown, not zero.
Use it for a check that is wrong, slow or asserting a known falsehood — never
to get past a right one.
