# Projects, revisions, and setting up a machine

Starting a project, fetching a revision's artifacts and code back, removing
things, and the one-time setup of a machine.

## Starting a project

```sh
mkdir t13-ceiling-mount && cd t13-ceiling-mount
hammerola create --title "Ceiling mount for a T13 sensor (t13-ceiling-mount)"
```

In an empty directory `create` writes `project.json` (a fresh twelve-character
`id`) and unpacks the starter template, a `model.py` that builds as it stands;
it overwrites nothing. `--no-template` skips the template for a directory that
has a model, and needs no hub.

**The title is what it is and what for, then the directory's slug in
brackets**: a copied project forgets its title, and a mismatched slug shows it.
A title without one gets a `warning:`.

`create` also writes the slug as `project`, the name the hub publishes under,
taken from the directory — so **name the directory first**. One the hub cannot
publish (spaces, Cyrillic, a leading dot, over 200 characters) falls back to
the title's slug; with neither, the project publishes under its bare id.

**Commit `project.json`, and never edit its `id`**: every permanent URL is
built from it, so a new id is a new project orphaning the old.
`hammerola rename "..."` changes the title only. `project` has no command —
edit the line, and only later builds carry it. A name changed on the hub's
page arrives as the hub's commit to `project.json` (`SKILL.md`, variants).

`mirror` is the optional address of a backup copy of the project's code: the
https address of a repository the owner made empty beforehand in any git forge,
a different one for every project, and read from `project.json` on `main`
(`"mirror": "https://forge.example/owner/repo.git"`). The hub pushes every
branch there on its own, in the background, after a push or a rename; nothing
for you to run. A line `copy: … failed …` at the top of a push's output is about
that copy, not about the publication: the revision is published all the same.

Then, once per project, in its git repository:

```sh
git init -b main && git add -A && git commit -m "..."   # unless it is in one already
hammerola connect
```

`connect` adds the remote `hammerola-<pid>`, includes the hub's token for
git from `~/.config/hammerola/gitconfig` in the repository's own config,
fetches, and — for a project published before git — joins the hub's history
into the local `main` with one merge commit that changes no file, whichever
branch is checked out. It refuses without a local `main` then: create one, or
rename yours (`git branch -m <branch> main`). The project is the directory
holding `project.json` with its id; one repository may hold several projects,
each with its own remote, and a commit that touches only one of them builds
only that one.

`connect` prints the push for the branch checked out: a branch is a variant
(`SKILL.md`). `status`, `log [latest|dev]`, `artifacts latest|dev` and
`latest` in `diff` are of that branch's variant too, and `status` lists the variants. On a
branch whose name the hub refuses (`feat/x`) they read `main` and say so in one
line, and neither `connect` nor `status` advises a push.

## Fetching things back

```sh
hammerola artifacts <revision>  # its STL/STEP/3MF and pictures, into .hammerola/
hammerola diff <old> <new>      # what moved: geometry numbers, and the source
```

A revision's code is its commit: `git show <revision>:<file>`, after `git fetch
hammerola-<pid>`. A build published before git is the commit with the trailer
`Hammerola-Import: <pid>/<revision>`, its tree the project's directory. `diff`
reads the code from the local repository the same way, and says to fetch when a
revision is missing.

Artefacts take the secret or a link that includes them. `.hammerola/` ignores
itself in git, so no commit picks up what you fetched; `-o DIR` (`--output`)
lands it elsewhere, where git may not ignore it. `diff --json` prints a
document for code; `--material` adds material gained and lost per part, costing
about a build; not both.

## Removing things

`hammerola rm` deletes a project from the hub, asks for its id to be typed, and
cannot be undone. One build cannot be removed: that would break a permanent URL.
Never run it to "clean up"; ask the owner.

One variant is removed with git: `git push --delete hammerola-<pid> <branch>`
takes the branch, its draft and every revision no other variant has; their
links stop resolving, and it cannot be undone either. `main` cannot be removed
this way. Never delete a project to get rid of one variant.

## Set up, once per machine

`<hub>` is the address you were given. It has no default: never guess one, or
write one into a repository.

```sh
mkdir -p ~/.local/bin
curl -fsSL <hub>/start/hammerola -o ~/.local/bin/hammerola && chmod +x ~/.local/bin/hammerola
hammerola login <hub>         # also writes this skill into ~/.claude/skills/hammerola/
```

Behind a password proxy, add `-u <login>` to the `curl` line (curl asks the
password); `hammerola login` notices the proxy and asks its login and password.

The client installs the skill — `login` does, once the token is accepted —
and updates it: `hammerola skill` compares a digest of the installed files with
the hub's, `hammerola skill update` writes the hub's copy over the whole
directory — the file you are reading and every file beside it — and removes
what the new version no longer ships. A stale
skill teaches commands that no longer exist; the client says so only from
`hammerola update`, from the refusal of a client older than the hub, and from
a verb that is gone, so ask `hammerola skill` when you start on a project.
Installed somewhere else? Pass `--path DIR`, or both verbs act on a directory
nobody reads. `hammerola update` replaces the client, which `build` refuses
when older than the hub, and says when the skill in
`~/.claude/skills/hammerola/` is stale.

`login` asks for the personal token at the terminal and stores it 0600 in
`~/.config/hammerola/env`, and for git, as the header it sends to the hub, 0600
in `~/.config/hammerola/gitconfig`. **The token is the account's: the owner finds it
on the hub's page, account menu, Personal token** (an account is made by the hub's
admin). It carries the account's roles — `write` on a project publishes, reads the
source and deletes it: never put it in a repository, a CI variable or a command line.
Issuing a new token in the menu kills the old one; run `hammerola login` again.

Somebody a project was shared with clones it with plain git, the token as the
password: `git clone <hub>/git/<pid>.git`. `could not read Username for
'<hub>'` means git has no token for the hub: run `hammerola login`, then
`hammerola connect` in the repository. A `read` role clones and fetches; a push
needs `write`, and the hub says `read-only access to this project`.

`hammerola` is one stdlib-only file: **python 3.9 or newer** (stock on macOS
and Debian 11). Not on PATH means `~/.local/bin` is not: run it by path.
