# Documents published beside the model

A file published with the revision it belongs to: a cut list, a shopping
list, a report, a drawing, a PDF, a picture — or any file to hand over, a DXF
for the glass shop, a supplier's STEP. A KiCad design and a Gerber set are
documents too, with rules of their own — `references/boards.md`.

A cut list, a shopping list, a report, a drawing: files to read, published
with the revision they belong to. List them in `project.json`, in the order
the page shows them:

```json
"documents": ["docs/cut-list.md", {"file": "ref/terr-raspil.svg", "title": "Saw plan"},
              {"file": "cut/glass.dxf", "title": "Glass, cut list"}]
```

An entry is a path, or an object with the path as `file` and a `title`: the
caption the page shows for it in place of the path (one line of text, as a
project's title), and optionally `"hidden": true` or `"download": true`. Each
path is a file of the project and is published under the same path; nothing
unlisted is. The one file the hub makes itself is a `.glb` listed beside a board
of the same name (`references/boards.md`). Its EXTENSION decides only how the page shows it: a `.md`, `.pdf`,
`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.html`, `.htm`, `.svg`, `.kicad_sch`,
`.kicad_pcb`, `.glb` or `.zip` is drawn; a `.csv` is drawn as a table, its
first row the header; any other text file — `.txt`, `.tsv`, `.json`, `.xml`,
`.yaml`, `.yml`, `.toml`, `.ini`, `.log` — is shown as its text, as it is, in
monospace; a file of any other extension — a DXF for the glass shop, a
supplier's STEP, a firmware image — keeps its row in the menu and shows its
name, extension and size instead of drawing it. A `.dxf` is such a plain file too, with one addition: the hub
draws a picture of it at publish time and the page shows that picture. The picture is published as `<path>.svg` (`cut/glass.dxf.svg`),
so nothing else may be listed at that path; a DXF the hub cannot read, or one
with nothing drawn in it, refuses the push, naming it, and
`"download": true` on its entry publishes it with no picture. The build page lists them in its view menu, after
the views, one row each: choosing one shows it over the model, choosing a view brings the
model back, and `?d=<id>` in the address (the path with `/` written as `__`)
opens one on arrival. A hidden entry has no row: it is published and opens by its
`?d=<id>` like any other, so a file can sit in the project and be shown without
a menu entry of its own (twenty datasheets are twenty hidden entries, not twenty
rows). With no `model.py` the documents are the whole build,
chosen in the same menu at the bottom of the page. Markdown is drawn with its relative links resolved from its own
directory, web links open in a new tab, and a link to another listed document
(`[glass vendors](glass-vendors.md)`) opens that document on the page — so name a
neighbouring document with a link rather than in backticks. A link may also be a
bare query of the build page's own address: `[the case open](?v=open)` shows the
view `open`, `[the schematic](?d=hw__main.kicad_sch)` the schematic with all its
sheets on one plane, on the same page, and Back returns to the note (`v=` a
view's id, `d=` a document's id — its path with `/` as `__`). Write the bare
query: a full address works the same only on the very page it was copied from,
and on another revision it opens that one in a new tab. A picture markdown shows must be a file of
the build, because an image from another site is not loaded (the page allows
`img-src 'self' data: blob:`). HTML and SVG run as written; every document opens
without a key to whoever may open the build (an account with a role, or anybody while
the project's guest view is on), whatever its extension — that is how a revision is sent to
a workshop as the complete set. Whatever document is open, Download and Copy link
for its file stand at the bottom left of the page.
A path that is not a file, is listed twice or would
overwrite what the model's build wrote refuses the push, naming it.

`"download": true` publishes an entry as a plain file whatever its extension, so a
zip of stand logs is taken rather than read as a board's Gerbers, which share the
one extension the page unpacks. A schematic or a board listed that way brings
neither its sheets nor its `.kicad_pro`: there is nothing to draw them for. A
text file listed that way is still shown as its text: the page knows it by its
extension.
