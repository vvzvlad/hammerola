// One KiCad design, as the documents of a build it is made of: its schematic
// and its board, each in an `<ecad-viewer>` of its own, the board's 3D model
// in BoardView3D.jsx, and the schematic's BOM, a table of ours. DocumentView.jsx
// draws a document of type `schematic`, `bom`, `board` or `board3d` with this.
//
// A DESIGN is the listed schematic, board and 3D model with one path minus the
// extension (`designKey`): `hw/board.kicad_sch`, `hw/board.kicad_pcb` and
// `hw/board.glb` are one, and so is the BOM the page lists after the
// schematic, under the schematic's file (kicadbom.js). Each is its own
// document and its own row of the page's list of views (viewlist.jsx); WHICH
// ONE IS ON SCREEN IS THE PAGE'S, the document it hands down as `doc`. The
// page keys this component by the design (`docViewKey` in DocumentView.jsx),
// so moving between two members of one design keeps this instance and all its
// views. A member with no listed
// sibling is a design of one.
//
// THE PAGE KEEPS THE DESIGN while another document or the model is on screen
// (`DocumentLayers` in DocumentView.jsx), handing it `shown` false. Hidden, it
// draws nothing, its elements inactive, its menu and datasheet's window shut,
// its page-wide listeners deaf, and it calls none of the page's doors —
// `onTools`, `onReady`, `onOpen`, the comments' — a fetch landing
// meanwhile included. Shown again, it tells the bar what it can do and tells
// `onReady` where that is owed.
//
// The viewer is the vendored `ecad-viewer.js` (static/_v/PROVENANCE.md),
// fetched by URL only when a design is opened: nothing of it is in this bundle.
// In `source-mode="host"` it reads nothing by itself; this component fetches the
// members' files from the build (meta.json names them, `kicad`) and hands them
// over as `{filename, content}`, under their paths in the tree, so a sheet's
// `Sheetfile` resolves against them as KiCad resolves it.
//
// WHAT IS ON SCREEN DOWNLOADS FIRST. Opened on the 3D view, the design fetches
// the schematic's and the board's files only once the board's `.glb` has come
// in or failed to (`onFetched3D`), or the reader has moved to one of them, so
// the two do not share the line; the page is told the view on screen has its
// file(s) through `onReady` (DocumentView.jsx). While those files come in, the
// 2D views show the bar of loadbar.jsx, filled to the schematic's and the
// board's `bytes`, and a part selected in the 3D view, or stepped to in the
// menu, is selected in them once they are drawn.
//
// EVERY MEMBER'S VIEW STAYS MOUNTED. The ones not on screen — all of them
// while the design is hidden — are hidden with `visibility`, not `display`, so
// each keeps its size, its camera and its selection, and is told it is inactive
// (`setActive`, `active`), which stops its drawing until it is back. So is a 2D
// view on screen until its files are drawn: before that the viewer shows only
// its own spinner, where the load bar stands, and it is fitted to the size it
// keeps hidden.
//
// THE SCHEMATIC IS ONE PLANE: its element draws every sheet of the design at
// once, in a grid, the root first and the rest by their KiCad page numbers,
// under one camera, and opens fitted to all of them. The address names the
// schematic (`d=`) and no sheet of it: a double click on a sheet symbol, a
// link to a sheet and a place of a net stepped to in the menu only move the
// camera, and nothing here follows where it is.
//
// `hide-chrome` leaves each element its canvas alone. It drops the viewer's own
// panels (layers, objects, nets, properties), which `show-header="false"`
// already keeps off screen, and its corner mark: Prism's logo, a single node the
// viewer shares between all its elements on a page, so one element showed it
// and the other an empty circle. The board gets a panel of ours instead
// (PcbPanel.jsx), drawn over it once its files are loaded.
//
// THE VIEWS ARE LINKED HERE, not in the viewer, three ways:
//   * a click that selects a part in one view selects it in the others too,
//     hidden as they are, and changes nothing on screen: an element reports it
//     as `ecad-viewer:selection`, the 3D view through `onSelect`; a click on
//     anything that is not a part (a wire, a track) puts the part out in the
//     others. A click on nothing at all, and Escape, put out what is lit in
//     EVERY view, the clicked one included: the viewer itself leaves a part lit
//     through a click on the bare board. ONE NET is lit for the board and its 3D
//     model (`net`): a click on copper in either lights it in both — the
//     board's panel reports what the board lit (PcbPanel.jsx, `onNet`), the 3D
//     view what it lit, which the board is handed (`setHighlightedNets`) — and
//     a part selected anywhere puts it out, as the board's own cross-probe of a
//     part does (`highlight_fp`). Within one half nets are not carried to the schematic;
//   * WITH THE PAGE SPLIT (BuildPage.jsx), the other half's design follows what
//     the reader does in this one, and the other way round, over a message
//     between the two windows (splitlink.js), one link a click: a part picked in
//     any view (by its designator, a pad's included, from the BOM and the 3D
//     view too), else a net — the board's name of it, from a click on a
//     schematic net, on copper or in the 3D view — and everything put out (a
//     click on nothing, Escape). The other half lights it as a pick of its own
//     would, the schematic and the board each asked, the one on screen too, so
//     that its camera glides to it at its own zoom; a net on the schematic at a
//     place of it, as the menu asks. A link names its design (`designKey`) and
//     another design ignores it. Only the reader's own acts are sent: not what
//     the board's panel reads off the board after a click, and nothing of a
//     link applied from the other half, of which the viewer reports no
//     selection.
//   * THE MENU (`menuFor`), one for every view, opened at the pointer by the
//     RIGHT BUTTON on a part or on what has a net — on the board a track, a
//     via, a zone, on the schematic a label, a power symbol, a sheet pin, a
//     wire joined to one of them — and on the schematic by the LEFT BUTTON on
//     what has a net too, at the press, once the time for a second click has
//     passed (`DOUBLE_CLICK_MS`): a double-click opens no menu, and on a
//     label, a sheet pin or a power symbol it draws or takes off the net's
//     chain across the plane's sheets (a local label's on its sheet alone).
//     A pad of the board is a part and a
//     net. The rows stand in groups, each under its heading: a part's under
//     `PART <ref>`, a row for every listed member, the one clicked in
//     included, named by the member; a net's under `NET <net>`, a row for
//     every place of it on every sheet, named by its sheet — `<sheet>:<name>`
//     for a place of another net of a wire run — and the board's, named by
//     the board. A power symbol (`#PWR`) is no part, being on the schematic
//     only, but the net its `Value` names; a power flag (`#FLG`) is neither.
//     The element's own list on a click on a label or a sheet pin, which goes
//     by the label's name alone, is off (`show-selection-panel="false"`).
//
// THE MENU STEPS. Its head is one line, the active row's name between ‹ and
// ›; the rows are under it, the active one lit. It opens on the row of what
// was clicked: the part's row of the view clicked in, the place clicked, the
// board's row for a net clicked on the board. ‹ and › make the place before or
// after it the active row, round the ends of the list and past a datasheet's
// row (`step`), and so does a click on a place's row; each step shows what its
// row names (`go`), and the menu stays open over whatever member the step puts
// on screen. With fewer than two rows it does not open.
//
// WHAT IS ONE NET is read from the sheets' texts and the board's (kicadnets.js):
// the occurrences of one name on the board, `board` — global labels and power
// symbols of one name, which KiCad joins across the whole design, and
// hierarchical labels of one name with the sheet pins of that name, through
// which the sheet that draws a sheet symbol wires them together, so that net's
// places include that sheet. A local label's net is on its own sheet alone. A
// wire run joins the nets of what stands on it, so the menu for a wire, and for
// each thing on the run, has the places of all of them (`boards`).
//
// A ROW OF THE VIEW ON SCREEN asks its element at once and the page for
// nothing (`show`): the selection made stays; the 3D model on screen is
// handed the part. A ROW OF ANOTHER MEMBER asks the page to open it
// (`onOpen` with its id, which moves the lit row of its list too) and, once
// the page has handed it down, asks its element to select the same thing — a
// part by its designator, a net by its name, a place on its sheet at that
// occurrence (`requestCrossProbe`); the 3D view is handed the part as
// `selected`. A net no sheet names has from the board one row of the
// schematic, and the viewer looks the net up. The board is asked for a net a
// sheet names by the board's name of it (`/amp/OUT_C` for a local label
// `OUT_C` on the sheet `amp`); the net's heading shows the name clicked, a
// label's own or the one the board reported.
//
// WHAT IS UNDER THE POINTER at a right click is the element's own hit test,
// `selectAt`: it selects there what a left click there selects, and the
// selection it reports is what the menu is for. The thing is selected too, as
// a right click in KiCad selects it. A right press the viewer panned with (it
// pans from `PAN_SLOP` on) is no click. The 3D view picks with its own
// raycast.
//
// THE MENU is one at a time, inside the view area and over the datasheet's
// window, drawn as the page's own menu card is, the list of views in the
// bottom bar (`CARD_LOOK`, `menuRow` and `GROUP_HEAD` in panelstyle.js). It
// goes on Escape (after that window, before the insets), a press anywhere else, a resize, and
// when the design is hidden; the wheel moves the drawing under it and leaves
// it open.
//
// THE WHEEL ON THE SCHEMATIC AND THE BOARD, and HOW A SELECTION LOOKS there,
// are the viewer's own doing: both are edits of ours to its source in
// ecad-viewer/ (static/_v/PROVENANCE.md, "Our edits"), so nothing on this side
// takes the event or paints anything. A two-finger swipe of a touchpad moves the
// drawing, a pinch — a wheel event with Control held — and Control and the
// wheel zoom about the pointer, by the Gerbers' arithmetic (`wheelMove` in
// gerber.js); a selected footprint is outlined, not filled over, and the
// board's copper pours stay on screen while it is selected; a highlighted
// net dims the board and not the page around it.
//
// INSETS are the viewer's own (its `insets/`, static/_v/PROVENANCE.md): in
// inset mode a pin hovered on the schematic opens a window of the board around
// its pad, joined to the pin by a dashed leader, a pad on the board one of the
// schematic around its pin, and a pin or pad inside an inset one of the other
// document again, a chain of one colour. A click on the pin or pad pins its
// inset, and that click selects nothing and opens no menu: the viewer takes it
// before its own selection, so no `SELECTION_EVENT` comes of it. The two
// elements are made each other's peer once the module is loaded
// (`linkInsets`), for a design that draws both; the mode is one for the two,
// flipped by the viewer's `I` and by the bar's Insets (`toggleInsets`, handed
// to the page as `insets` of what the bar can do), and reported by both
// elements (`INSET_EVENT`), which lights the button. The wheel over an inset is
// the touchpad's, as over the view, and Shift with it turns the inset; its
// keys (R, M, L, Home, P, X) act on the inset under the pointer. Escape closes
// the datasheet's window first, then the menu, then the insets (`key`); the
// page takes the insets' Escape for both elements, and the viewer listens for
// none of it (`hostEscape`).
//
// MEASURE on the board is the viewer's own measure mode (its
// `viewers/board/measure-tool.ts`): a click places a point, the second the
// other end, and the distance stands on the board; a point snaps to a pad, a
// via, a track's end, a corner or the board's edge, and Shift places one where
// the pointer is. The mode is the board element's, flipped by the bar's Measure
// (`toggleMeasure`, handed to the page as `measure` of what the bar can do) and
// by the viewer's Cmd/Ctrl+Shift+M, and reported by the element
// (`MEASURE_EVENT`), which lights the button. One click mode at a time: the
// viewer ends measuring when the insets come on, and the Comment tool armed on
// the board ends it too (`armComment`); the pages put Comment down when the
// bar's Measure brings it on (the viewer's own key does not). Escape takes the
// points first, then the mode (`key`). The 3D model measures between two
// points too, with its own tool (BoardView3D.jsx), handed to the bar in its
// tools, and takes Escape in the same place (`escapeMeasure`). The schematic
// has no measure mode.
//
// FIT AND FRAME of the page's bar (`onTools` in DocumentView.jsx) act on the
// view on screen. The element has no fit of its own, and its `exportImage`
// draws no schematic; so a drawn view is driven through the viewer's own
// drawing inside the element's open shadow tree (`drawingOf`): Fit is the
// viewer's own reset (`zoom_fit_top_item`, what its toolbar's reset button
// calls, and on the schematic every sheet whole, as it opens), Frame draws a
// frame and reads the canvas in the same task. The 3D view says its own
// (BoardView3D.jsx).
//
// THE BOM is the schematic's bill of materials as the viewer computes it from
// the files the schematic's element is handed (`getBomItems`, an edit of ours:
// static/_v/PROVENANCE.md, "Our edits"), read once the viewers have them, put
// in KiCad's order (`bomRows` in kicadbom.js) and drawn by BomView.jsx: a
// table in the page's colours, searched, filtered, grouped and sorted as the
// reader asks, a datasheet of the build opening in the datasheet's window
// below as its menu opens it, a web address in a new tab. Until then it shows
// the load bar, as the 2D views do. Once read it stays mounted, hidden off
// screen as every member's view is, so Back
// from the board finds the table where it was scrolled to; it has nothing for
// Fit and Frame, nor takes a comment (`COMMENTABLE` in DocumentView.jsx). A
// designator selects its part in every view, as a click on the part in one
// does, and then does what the part's board row of the menu does
// (`showPart`): the page opens the board with the part selected there. A
// design that lists no board has its designators as plain text. One that
// lists a board has the BOM's assembly view too (BomView.jsx), drawn by the
// board's element, hidden as it is, which the BOM is handed (`board`): a side
// of the board into a canvas, its size and every part's box (our edit 19),
// its ticks kept by the project (`PAGE.pid`) and the design (`designKey`).
//
// A PART'S DATASHEET is a row of its menu after the part's members,
// `Datasheet · <name>`, when the part's KiCad `Datasheet` field names a
// document of the build, listed or hidden (kicadsheets.js); a part with a
// datasheet and no other member has a menu of its own row and that one.
// The arrows pass it over (the owner: no datasheet by the arrows); a click on
// it opens the document in a window over the view area, drawn as the page
// draws a document (DocumentView.jsx), and asks the page for nothing: the
// design under it keeps its view, its selection and its camera, the menu its
// active row, and a step to a place, or closing the window, is the way back.
// One window at a time; it goes on its `×`, a click beside it and Escape —
// which then closes the window only — and when its view leaves the screen.
//
// THE 3D MODEL DRAWS THE BOARD'S COPPER ITSELF once the board's element has
// its files (`readCopper`: `getBoardCopper`, our edit 18, with each layer's
// colour on the board's panel), and it is the 3D view of the board's insets:
// it is registered on the board's element as its `InsetScene3D` (`link3D`), so
// T in an inset of the board draws the model.
//
// COMMENTS (`comment`, handed by both pages: comments.jsx). With the page's
// Comment tool armed (`on`) the drawn view on screen is in the viewer's
// comment mode, where a drag draws a rubber band; the area drawn goes
// to the page (`onArea`) as the place of a comment — its sheet's file on the
// schematic, `[x, y, w, h]` in the document's millimetres, and what is inside
// it as the element reads it on that sheet (`itemsInArea`). The open comments
// of each drawn member and the draft (`marks`) stand on it as the viewer's
// markers, each with its area dashed, on the schematic those of every sheet
// at once, the element putting each on every instance of its sheet's file
// (`commentMarks`); a click on one names its comment to the page
// (`onMarker`). A place the page asks to be shown (`focus`, a comment's row in
// its rail) is put on screen once the member it is on is: the view is moved
// to the area's centre (`zoomToLocation`), on the schematic on the first
// instance of its sheet's file, no smaller than that sheet whole; the page is
// then told (`onFocused`). The 3D model takes the same, its own
// way (`comment3D`, BoardView3D.jsx): a click on a part is the place, the
// marks are arrows on parts, the focus frames a part, and the ids of comments
// on parts the model does not have go back to the page (`onLost`).

import React from 'react';

import BoardView3D, { MEASURE_HINT } from './BoardView3D.jsx';
import BomView from './BomView.jsx';
import DocumentView from './DocumentView.jsx';
import { PAGE } from './hub.js';
import { BOM_TYPE, bomRows } from './kicadbom.js';
import { netIndex } from './kicadnets.js';
import { sheetName } from './kicadpages.js';
import { datasheetBase, datasheetDocument, partDatasheets, partPrices, partWebDatasheets } from './kicadsheets.js';
import { fetchBody, loadBar, meter, painted } from './loadbar.jsx';
import {
  CARD_BORDER, CARD_LOOK, CARD_PAD, ELLIPSIS, GROUP_HEAD, GROUP_LINE, GROUP_PAD, menuRow, POP_SHADOW_HIGH, ROW_LINE, ROW_PAD,
} from './panelstyle.js';
import PcbPanel from './PcbPanel.jsx';
import { listenPeer, tellPeer } from './splitlink.js';
import { css, MONO, SANS } from './style.jsx';
import { typingTarget } from './viewport/holdkey.js';

/** Where the hub serves the viewer; `parser.worker.js` is fetched beside it. */
export const ECAD_VIEWER_URL = '/_v/ecad-viewer.js';

/** How far a press may move before the viewer pans with it (`drag_threshold`
 *  in ecad-viewer/packages/ecad-viewer-app/src/base/dom/move-and-zoom.ts): a
 *  right press released nearer than this is a click. */
export const PAN_SLOP = 3;

/** How long a left click on a net of the schematic waits for a second click
 *  before it opens the menu (ms); a second press within it, or the
 *  double-click it makes, opens none. The system's double-click interval
 *  (0.5 s by default on macOS): a shorter wait opens the menu under the
 *  second press of a slow double-click, which then lands in the menu. */
export const DOUBLE_CLICK_MS = 500;

/** The event an element reports a click's selection with
 *  (`EcadSemanticSelectionEvent`): a symbol, a pin, a footprint or a pad carries
 *  its part's `reference`, anything else none, an empty click `itemType: ''`. */
export const SELECTION_EVENT = 'ecad-viewer:selection';

/** The events of the viewer's comment mode and markers: an area drawn
 *  (`{ context, bounds, page }`, on the schematic `page` the file of the
 *  sheet it is on and `bounds` in that sheet's millimetres) and a marker
 *  clicked (`{ commentId }`). */
export const AREA_EVENT = 'ecad-viewer:comment-area';
export const MARKER_EVENT = 'ecad-viewer:comment-overlay-click';

/** The event an element reports a change of its inset mode with
 *  (`{ on }`): its own, from `I` or `setInsetMode`, and its peer's. */
export const INSET_EVENT = 'ecad-viewer:inset-mode';

/** The event the board's element reports a change of its measure mode with
 *  (`{ on }`): from the bar's Measure, its own Cmd/Ctrl+Shift+M, and the
 *  insets coming on. */
export const MEASURE_EVENT = 'ecad-viewer:measure-mode';

/** What the toast says when Measure comes on over the board (`hint` of the
 *  bar's `measure`, both pages): the 3D view's, which measures alike. */
export { MEASURE_HINT };

/** The id the draft's marker stands under among `marks`. */
export const DRAFT_MARK = 'draft';

/**
 * The markers of `marks` (`{ id, doc, sheet, area }`) on the document `file`,
 * as the element's `setCommentOverlays` takes them: one at the centre of each
 * area, the area dashed around it, a schematic's under the file of its sheet
 * (`page`), which the element puts on every instance of that file.
 */
export function commentMarks(marks, file) {
  return (marks || []).filter((one) => one.doc === file && Array.isArray(one.area))
    .map(({ id, sheet: page, area: [x, y, w, h] }) => ({
      id,
      anchor: { kind: 'world', x: x + w / 2, y: y + h / 2, ...(page ? { page } : {}) },
      areaBounds: [x, y, w, h],
    }));
}

/** The views of a design: the two by the names the viewer gives them
 *  (`targetContext`), the 3D model of the board, and the schematic's BOM. */
export const SCH = 'SCH';
export const PCB = 'PCB';
export const BOARD3D = '3D';
export const BOM = 'BOM';

/** The view each document type of a design is, by meta.json's `type`
 *  (`render.DOCUMENT_TYPES` on the hub), and the BOM's, which the page adds
 *  itself (kicadbom.js). */
export const DESIGN_VIEWS = { schematic: SCH, board: PCB, board3d: BOARD3D, [BOM_TYPE]: BOM };

/** The views the viewer draws, each in an element of its own. */
const DRAWN = [SCH, PCB];

/** The view `doc` is of its design, or undefined for any other document. */
export const viewOf = (doc) => (Object.prototype.hasOwnProperty.call(DESIGN_VIEWS, doc.type)
  ? DESIGN_VIEWS[doc.type] : undefined);

/** The design `doc` is a member of: its path without the extension, or null
 *  for a document that is not a schematic, its BOM, a board or a board's 3D
 *  model. */
export function designKey(doc) {
  if (!viewOf(doc)) return null;
  const cut = doc.file.lastIndexOf('.');
  return cut < 0 ? doc.file : doc.file.slice(0, cut);
}

/** The members of `doc`'s design among `documents`, by view: one each, the
 *  first listed, and `doc` itself always. */
export function designMembers(documents, doc) {
  const key = designKey(doc);
  const members = { [viewOf(doc)]: doc };
  for (const one of documents || []) {
    const view = viewOf(one);
    if (view && !members[view] && designKey(one) === key) members[view] = one;
  }
  return members;
}

let pending = null;

/**
 * The viewer's module, fetched once per page. A rejected import is dropped so
 * that opening the design again tries again (see `loadViewerLibrary`).
 */
export function loadEcadViewer() {
  if (!pending) {
    pending = import(/* @vite-ignore */ ECAD_VIEWER_URL).catch((error) => {
      pending = null;
      throw error;
    });
  }
  return pending;
}

/** The views of a design the viewer draws, in the order they are mounted. */
export const drawnViews = (members) => DRAWN.filter((view) => members[view]);

/** Where a file of the build is served from. */
export const fileUrl = (base, file) => `${base}${file.split('/').map(encodeURIComponent).join('/')}`;

const project = (doc) => (doc.kicad.project ? [doc.kicad.project] : []);

/** What each drawn view is handed, as paths: the project first when there is one. */
function viewFiles(members) {
  const files = {};
  if (members[SCH]) files[SCH] = [...project(members[SCH]), ...members[SCH].kicad.schematics];
  if (members[PCB]) files[PCB] = [...project(members[PCB]), members[PCB].file];
  return files;
}

/** Every file the design's drawn views read, each once. */
export const designFiles = (members) => [...new Set(Object.values(viewFiles(members)).flat())];

/** What each element is handed, from the files' texts by path. */
export function designSources(members, texts) {
  const source = (filename) => ({ filename, content: texts[filename] });
  return Object.fromEntries(Object.entries(viewFiles(members)).map(([view, files]) => [view, files.map(source)]));
}

/** A design whose sheets name no net (kicadnets.js): one whose files are not in yet. */
const NO_NETS = netIndex({});

/**
 * What another view is asked to select for what a view reported selected, as
 * `{ part, net }`, each a request or null: a part by its designator (a symbol,
 * a pin, a footprint, a pad), a net by its name (a label, a track, a via, a
 * zone, and a pad, which has both). A designator KiCad starts with `#` is no
 * part: a power symbol or a power flag is drawn on the schematic only, never
 * placed on the board. A power symbol is a net instead, the one `nets`
 * (kicadnets.js) holds for its uuid, and so is a wire; a power flag names none.
 */
export function crossProbeRequest(detail, targetContext, nets = NO_NETS) {
  const { reference, net, uuid } = detail || {};
  const own = nets.byUuid.get(uuid);
  const name = net || (own && (own.kind === 'power' || own.kind === 'wire') ? own.name : '');
  return {
    part: reference && !reference.startsWith('#') ? { targetContext, kind: 'designator', value: reference } : null,
    net: name ? { targetContext, kind: 'net', value: name } : null,
  };
}

/** The views that can show a part, in the order the menu lists them. */
const SHOWS = { designator: [SCH, PCB, BOARD3D] };

/**
 * The menu for what view `from` reported selected (`detail`; the 3D view's
 * part as `{ reference }`), with the sheets' nets `nets`: `rows`, each
 * `{ group, title, label, view, id, request }`, the request its view is
 * asked, or a datasheet's `{ group, title, label, id, doc }`; and `active`,
 * the row of what was clicked. `group` is the heading the row stands under,
 * `title` what the head shows while the row is active. The part
 * (`crossProbeRequest`), under `PART <ref>`, has a row per member that shows
 * parts, `from` included, named by the member, then the document its
 * datasheet names (`sheet`, or null). The net, under `NET <name>`, has a row
 * per place of it on the sheets — from the schematic, of every net of a wire
 * run (`boards`) — named by its sheet, and `<sheet>:<name>` where the place
 * is of another net than the heading's (`head`, the board's name of it); or
 * from the board, where no sheet names it, one row the viewer looks it up
 * for, named by the schematic; then the board's, named by the board, which
 * asks for the net by the board's name of it. Null under two rows: nowhere
 * to step.
 */
export function menuFor(from, detail, members, sheet = null, nets = NO_NETS) {
  const { part, net } = crossProbeRequest(detail, null, nets);
  const rows = [];
  let active = 0;
  const add = (group, view, title, label, request) => rows.push({ group, title, label, view, id: members[view].id,
    request: { ...request, targetContext: view } });
  if (part) {
    const group = `PART ${part.value}`;
    for (const view of SHOWS.designator.filter((one) => members[one])) {
      if (view === from) active = rows.length;
      add(group, view, part.value, members[view].name, part);
    }
    if (sheet) rows.push({ group, title: part.value, label: `Datasheet · ${sheet.name}`, id: sheet.id, doc: sheet });
  }
  if (net) {
    const group = `NET ${net.value}`;
    const own = from === SCH ? nets.byUuid.get(detail.uuid) : undefined;
    const head = own ? own.board : net.value;
    const boards = (own && own.boards) || [head];
    const places = nets.occurrences.filter((one) => boards.includes(one.board));
    // The place clicked; for a wire, which is no place, the one its run's net
    // is named after, whose sheet, name and board its entry carries.
    const clicked = places.findIndex((one) => one.uuid === detail.uuid);
    const naming = own ? places.findIndex((one) => one.sheet === own.sheet && one.name === own.name
      && one.board === own.board) : -1;
    if (from === SCH && !part) active = rows.length + Math.max(0, clicked >= 0 ? clicked : naming);
    if (members[SCH] && places.length) {
      for (const one of places) {
        const label = one.board === head ? sheetName(one.sheet) : `${sheetName(one.sheet)}:${one.name}`;
        add(group, SCH, one.name, label, { kind: 'net', value: one.name, sheet: one.sheet, uuid: one.uuid });
      }
    } else if (members[SCH] && from !== SCH) {
      add(group, SCH, net.value, members[SCH].name, { kind: 'net', value: net.value });
    }
    if (members[PCB]) {
      if (from === PCB && !part) active = rows.length;
      add(group, PCB, net.value, members[PCB].name, { kind: 'net', value: head });
    }
  }
  return rows.length >= 2 ? { rows, active } : null;
}

/** The menu's box, known before it is drawn, so that where it fits is too. It
 *  is the page's menu card (`CARD_LOOK` in panelstyle.js), `CARD_EDGE` its
 *  border and padding above and below. In the head an arrow `BUTTON_PAD`
 *  inside a 1px border either side of the name, `HEAD_GAP` from it,
 *  `HEAD_PAD` round them (top, sides, bottom) and a 1px rule under them; then
 *  the list, scrolling past `LIST_MAX`: the rows, a group's heading over the
 *  first of each group (`opensGroup`). A row is `menuRow`'s, `MENU_ROW` high,
 *  and a heading `GROUP_HEAD`'s, `MENU_GROUP` high, counted from the numbers
 *  those styles are drawn with (panelstyle.js); the head's lines are a row's
 *  line high. `LIST_MAX` keeps the whole card inside the lowest view area
 *  (`AREA_MIN`) with `MENU_MARGIN` to spare. At least `MENU_WIDTH` wide, wider
 *  where what it holds needs it (`menuWidth`). */
const LINE = ROW_LINE;
const CARD_EDGE = CARD_BORDER + CARD_PAD;
const BUTTON_PAD = [2, 8];
const HEAD_PAD = [2, 8, 8];
const HEAD_GAP = 8;
const MENU_WIDTH = 200;
const MENU_HEAD = HEAD_PAD[0] + (LINE + 2 * BUTTON_PAD[0] + 2) + HEAD_PAD[2] + 1;
const MENU_ROW = 2 * ROW_PAD + ROW_LINE;
const MENU_GROUP = GROUP_PAD[0] + GROUP_LINE + GROUP_PAD[1];
/** How far the menu keeps from the view area's edges. */
const MENU_MARGIN = 8;
/** The view area's least height (`SHELL`). */
const AREA_MIN = 320;
const LIST_MAX = AREA_MIN - 2 * MENU_MARGIN - 2 * CARD_EDGE - MENU_HEAD;
/** The room left for the list's scroll bar where the system keeps one on
 *  screen rather than over the rows. */
const SCROLL_BAR = 16;
/** Does row `index` of `rows` start a group, and so stand under its heading? */
const opensGroup = (rows, index) => index === 0 || rows[index].group !== rows[index - 1].group;
const listHeight = (rows) => Math.min(LIST_MAX, rows.length * MENU_ROW
  + rows.filter((row, index) => opensGroup(rows, index)).length * MENU_GROUP);
/** The menu's height for its `rows` (`menuFor`). */
export const menuHeight = (rows) => 2 * CARD_EDGE + MENU_HEAD + listHeight(rows);

/** How wide the menu of `rows` has to be for nothing in it to be cut: the
 *  card's border round the widest of its rows, its group headings, and its
 *  head with the longest name between the arrows. Each is laid out in its own
 *  style in a hidden line inside `host`, the view area, where the page's font
 *  variables are set (they are not on `body`); 0 where nothing is laid out. A
 *  net's name may be long and its place's sheet ends a row, both what a cut
 *  would hide. */
function menuWidth(rows, host) {
  const line = document.createElement('div');
  host.appendChild(line);
  const widest = (style, texts) => texts.reduce((most, text) => {
    line.style.cssText = `${style};position:absolute;visibility:hidden;width:max-content;white-space:nowrap`;
    line.textContent = text;
    return Math.max(most, line.getBoundingClientRect().width);
  }, 0);
  const arrow = widest(menuArrow(false), ['‹', '›']);
  const head = 2 * HEAD_PAD[1] + 2 * (arrow + HEAD_GAP) + widest(MENU_NAME, rows.map((row) => row.title));
  const width = 2 * CARD_BORDER + Math.max(head, widest(menuRow(false), rows.map((row) => row.label)),
    widest(GROUP_HEAD, rows.map((row) => row.group)));
  line.remove();
  return width;
}

/**
 * Where a menu of `rows` (`menuFor`) opened at `x`,`y` of an area `area` wide
 * and high goes: right of and below the pointer where that fits, else left of
 * or above it, and never past the area's edges; as wide as what it holds
 * needs (`need`, in px, `menuWidth`) and narrower where the area is. Rows that
 * scroll leave room for the list's scroll bar, which a system that keeps
 * scroll bars on screen draws inside that width.
 */
export function menuPlace(x, y, rows, area, need = 0) {
  const bar = listHeight(rows) === LIST_MAX ? SCROLL_BAR : 0;
  const width = Math.max(0, Math.min(Math.max(MENU_WIDTH, Math.ceil(need) + bar),
    area.width - 2 * MENU_MARGIN));
  const height = menuHeight(rows);
  const fit = (at, size, room) => Math.max(MENU_MARGIN,
    Math.min(at + size + MENU_MARGIN <= room ? at : at - size, room - size - MENU_MARGIN));
  return { left: fit(x, width, area.width), top: fit(y, height, area.height), width };
}

/** The viewer's own drawings, by tag: each holds its viewer (`viewer`) and its
 *  canvas (`canvas`). */
const DRAWINGS = new Set(['kc-schematic-viewer', 'kc-board-viewer']);

/** The drawing inside `element`'s shadow trees, all of them open, or null. */
export function drawingOf(element) {
  const roots = element && element.shadowRoot ? [element.shadowRoot] : [];
  while (roots.length) {
    for (const node of roots.shift().querySelectorAll('*')) {
      if (DRAWINGS.has(node.localName)) return node;
      if (node.shadowRoot) roots.push(node.shadowRoot);
    }
  }
  return null;
}

/** The document the datasheet of part `designator` names (kicadsheets.js), or
 *  null. `datasheets` is designator → `Datasheet` value. */
export function selectedDatasheet(designator, datasheets, members, documents) {
  const value = designator && datasheets.get(designator);
  return value ? datasheetDocument(value, datasheetBase(Object.values(members)), documents) : null;
}

const SHELL = `position:relative;height:100%;min-height:${AREA_MIN}px`;
const VIEWER = 'position:absolute;top:0;left:0;width:100%;height:100%;display:block';
const NOTE = `position:absolute;top:0;left:0;padding:24px 28px;font:400 12.5px ${MONO};color:var(--text-muted)`;
// The menu as the page's menu card (`menuHeight`), in a box of a known size
// (`menuPlace`), over the datasheet's window: the head ‹, the active row's
// name and › on one line over a rule, then the list, positioned so that a
// row's `offsetTop` is measured in it (`componentDidUpdate`). An arrow under
// the pointer takes the accent's ink and edge, a row the soft accent fill,
// the active row keeping its own. A row, a heading or the head's name is cut
// only where the view area is narrower than the card needs (`menuWidth`).
const menuBox = ({ left, top, width }) => `position:absolute;left:${left}px;top:${top}px;width:${width}px;`
  + `z-index:3;box-sizing:border-box;${CARD_LOOK}`;
const MENU_TOP = `display:flex;align-items:center;gap:${HEAD_GAP}px;`
  + `padding:${HEAD_PAD[0]}px ${HEAD_PAD[1]}px ${HEAD_PAD[2]}px;border-bottom:1px solid var(--line-soft)`;
const MENU_NAME = `flex:1;min-width:0;text-align:center;font:600 12px/${LINE}px ${SANS};color:var(--text);${ELLIPSIS}`;
const menuArrow = (hover) => `font:400 12px/${LINE}px ${SANS};margin:0;`
  + `padding:${BUTTON_PAD[0]}px ${BUTTON_PAD[1]}px;border:1px solid ${hover ? 'var(--accent-line)' : 'var(--line)'};`
  + `border-radius:3px;background:transparent;color:${hover ? 'var(--accent-text)' : 'var(--text-soft)'};`
  + 'cursor:pointer';
const MENU_LIST = `position:relative;max-height:${LIST_MAX}px;overflow-y:auto`;
const MENU_GROUP_HEAD = `${GROUP_HEAD};${ELLIPSIS}`;
const menuItem = (hover, active) => `${menuRow(active)};display:block;${ELLIPSIS};user-select:none`
  + (hover && !active ? ';background:var(--accent-bg-soft)' : '');
// The datasheet's window, in the page's colours: a veil over the whole view
// area, which a click on closes, and the window 12px in from its edges, no
// wider than a page of a datasheet needs.
const SHEET_VEIL = 'position:absolute;inset:0;z-index:2;display:flex;justify-content:center;'
  + 'padding:12px;box-sizing:border-box;background:var(--shadow)';
const SHEET_WINDOW = 'display:flex;flex-direction:column;width:100%;max-width:1000px;height:100%;'
  + 'box-sizing:border-box;overflow:hidden;background:var(--card-bg);border:1px solid var(--line);'
  + `border-radius:9px;box-shadow:${POP_SHADOW_HIGH}`;
const SHEET_HEAD = 'display:flex;align-items:center;gap:8px;height:38px;flex:none;box-sizing:border-box;'
  + 'padding:0 5px 0 14px;border-bottom:1px solid var(--line-soft)';
const SHEET_NAME = `flex:1;min-width:0;${ELLIPSIS};font:600 12px ${SANS};color:var(--text)`;
const SHEET_CLOSE = 'width:28px;height:28px;flex:none;display:flex;align-items:center;justify-content:center;'
  + `border-radius:6px;font:400 19px/1 ${SANS};color:var(--text-muted);cursor:pointer;user-select:none`;
const SHEET_BODY = 'position:relative;flex:1;min-height:0;overflow:auto';
// The BOM (BomView.jsx) over the whole view area, scrolling down inside it and
// never sideways: a table wider than the area scrolls in its own box. The view
// area already stops above the page's bar (`DOC_LAYER` in viewlist.jsx), so
// the bar covers no row of it. Its top padding is the block's own (`BLOCK` in
// BomView.jsx), so the assembly view's band holds at the box's very top edge.
const BOM_PAGE = 'position:absolute;inset:0;overflow-x:hidden;overflow-y:auto;padding:0 28px 24px;box-sizing:border-box';

/** One design: a view per member, the one on screen, and the links between
 *  them. */
export default class KicadView extends React.Component {
  constructor(props) {
    super(props);
    // `selected`: the designator of the part selected in the design, which the
    // 3D view is handed; the elements are told directly. `glide`: whether
    // `selected` came from the other half, so the 3D view glides to it rather
    // than framing it. `datasheets`: each part's `Datasheet` value, and `nets`
    // the nets the schematic's sheets name (kicadnets.js), once the files are
    // in. `menu`: the menu open (`menuFor`, with the view it was opened on and
    // its box), `hover` the index of the row under the pointer, or the arrow
    // (`previous`, `next`). `sheet`: the datasheet's window open,
    // `{ doc, from }` with the view it was opened over. `tools3d`: what the 3D
    // view told the bar it can do, or null. `received`: the bytes of the 2D
    // views' files in so far; `got`: all of them, the viewers being handed
    // them. `bom`: the schematic's BOM in its order (`bomRows`), once it has
    // its files. `insets`: the design's inset mode, on or off, as its elements
    // report it; `measure`: the board's measure mode, as its element reports
    // it.
    // `net`: the name of the net lit on the board and in the 3D view, or null.
    this.state = {
      ready: false, error: '', selected: null, glide: false, datasheets: new Map(), nets: NO_NETS, menu: null, hover: -1, sheet: null,
      tools3d: null, received: 0, got: false, bom: [], insets: false, measure: false, net: null,
      // Each part's `Datasheet` value that is a web address, and its `Price`
      // value, for the BOM.
      webDatasheets: new Map(), prices: new Map(),
    };
    // What the bar can do with a drawn view on screen (`toolsFor`), one object
    // per state of its Insets and Measure, so that the page is told when one
    // changes, and the last thing the page was told (`report`).
    this.toolSets = new Map();
    this.reported = undefined;
    this.onTools3D = (tools) => this.setState({ tools3d: tools });
    // A selection waiting for the page to hand down the member it is on:
    // `{ to, request }`, or null.
    this.probe = null;
    // A right press on a drawn view until it is released, `{ context, x, y }`;
    // while the viewer is asked what is under it, the point its menu opens
    // at, `{ from, x, y }`; and the last press of any button on a drawn view,
    // `{ x, y }`, where the menu for a net the left button clicked on the
    // schematic opens (`picked`), and the timer that opens it.
    this.pressed = null;
    this.pointing = null;
    this.down = null;
    this.netMenu = null;
    // Comments: what each element was last told — its comment mode and its
    // markers, by view — and the page's `focus` last put on screen.
    this.commenting = {};
    this.overlaid = {};
    this.focused = null;
    this.elements = {};
    this.shell = null;
    this.menuNode = null;
    // The menu's list of rows, and the menu whose active row it last scrolled
    // to its middle (`componentDidUpdate`).
    this.listNode = null;
    this.centred = null;
    // One ref callback per view, made once, so React does not detach and
    // reattach the listeners on every render.
    this.refCallbacks = { [SCH]: this.attach(SCH), [PCB]: this.attach(PCB) };
    this.setShell = (node) => {
      this.shell = node;
    };
    this.setMenu = (node) => {
      this.menuNode = node;
    };
    this.setList = (node) => {
      this.listNode = node;
    };
    // Set while the design's files wait for the board's model: opened on the
    // 3D view, the `.glb` in or failed tells the page and lets them go, unless
    // the reader moved to the schematic or the board first (`componentDidUpdate`).
    this.after3D = false;
    // Set where the page was not told `onReady` because the design was hidden.
    this.owed = false;
    this.onFetched3D = () => {
      if (!this.after3D) return;
      this.after3D = false;
      this.tellReady();
      this.fetchDesign(false);
    };
    this.unlisten = null;
    // The board's panel, read back once a link is applied (`fromPeer`).
    this.panel = null;
    this.setPanel = (panel) => {
      this.panel = panel;
    };
    this.onSelect3D = (designator) => {
      this.select(BOARD3D, designator);
      this.say('part', designator);
    };
    this.onMenu3D = (designator, x, y) => this.openMenu(BOARD3D, { reference: designator }, x, y);
    // The lit net, as the board's panel read it off the board, and as the 3D
    // view lit it, which the board is handed. Set through an updater: the
    // panel reports inside the same click that may have put it out.
    this.onNetBoard = (net) => this.setNet(net);
    this.onNet3D = (net) => {
      this.say('net', net);
      this.setNet(net);
      const board = this.elements[PCB];
      if (board && typeof board.setHighlightedNets === 'function') board.setHighlightedNets(net ? [{ name: net }] : []);
    };
    // The board's copper for the 3D view, with each layer's colour on the
    // board's panel, read once the board's element has its files.
    this.readCopper = () => {
      const board = this.elements[PCB];
      if (!board || typeof board.getBoardCopper !== 'function') return null;
      const copper = board.getBoardCopper();
      const view = board.getPcbViewState();
      return copper && { ...copper, colours: Object.fromEntries((view ? view.layers : []).map((one) => [one.name, one.color])) };
    };
    this.view3D = null;
    this.setView3D = (view) => {
      this.view3D = view;
      this.link3D();
    };
    this.closeMenu = () => {
      if (this.state.menu) this.setState({ menu: null, hover: -1 });
    };
    this.closeSheet = () => {
      if (this.state.sheet) this.setState({ sheet: null });
    };
    // A click on the veil itself, not one that bubbled up from the window.
    this.onVeil = (event) => {
      if (event.target === event.currentTarget) this.closeSheet();
    };
    // A press anywhere but on the menu closes it: a press on a view too, which
    // a right press must, so that a menu is open one at a time.
    this.onPress = (event) => {
      if (this.state.menu && !(this.menuNode && event.composedPath().includes(this.menuNode))) this.closeMenu();
    };
    this.onKey = (event) => this.key(event);
  }

  /** The ref callback of one view's element: holds it and listens to it. */
  attach(context) {
    const listeners = {
      [SELECTION_EVENT]: (event) => this.picked(context, event.detail),
      pointerdown: (event) => {
        this.waitNoMore();
        this.pressed = event.button === 2 ? { context, x: event.clientX, y: event.clientY } : null;
        this.down = { x: event.clientX, y: event.clientY };
      },
      pointerup: (event) => this.release(context, event),
      dblclick: () => this.waitNoMore(),
      [AREA_EVENT]: (event) => this.area(context, event.detail),
      [MARKER_EVENT]: (event) => this.marker(event.detail),
      [INSET_EVENT]: (event) => {
        if (event.detail.on !== this.state.insets) this.setState({ insets: event.detail.on });
      },
      ...(context === PCB ? {
        [MEASURE_EVENT]: (event) => {
          if (event.detail.on !== this.state.measure) this.setState({ measure: event.detail.on });
        },
      } : {}),
    };
    return (element) => {
      const old = this.elements[context];
      for (const [type, listener] of Object.entries(listeners)) {
        if (old) old.removeEventListener(type, listener);
        if (element) element.addEventListener(type, listener);
      }
      this.elements[context] = element || undefined;
    };
  }

  /** The bar's Fit on the drawn view on screen: the viewer's own reset. */
  fitDrawn() {
    drawingOf(this.elements[this.side()]).viewer.zoom_fit_top_item();
  }

  /** The bar's Frame on the drawn view on screen: a frame drawn now and the
   *  canvas read in the same task, before the board's WebGL context, which
   *  keeps no drawing buffer, has handed it to the screen. */
  frameDrawn() {
    const drawing = drawingOf(this.elements[this.side()]);
    drawing.viewer.draw_now();
    return new Promise((resolve) => drawing.canvas.toBlob(resolve, 'image/png'));
  }

  /** What the bar can do with the view on screen: a drawn one once its files
   *  are in, with Insets where the design draws both members (`insets`: the
   *  mode on or off, and `toggle`) and Measure on the board (`measure`,
   *  likewise, and the `hint` the page toasts when it comes on), the 3D model
   *  once it is loaded, the BOM nothing. */
  toolsOnScreen() {
    const side = this.side();
    if (side === BOARD3D) return this.state.tools3d;
    if (!DRAWN.includes(side) || !this.state.ready || this.state.error) return null;
    const insets = drawnViews(this.members()).length < DRAWN.length ? null : this.state.insets;
    return this.toolsFor(insets, side === PCB ? this.state.measure : null);
  }

  /** Fit and Frame, with Insets and Measure in the state given, null leaving
   *  one out: the same object for the same states, made on first ask. */
  toolsFor(insets, measure) {
    const key = `${insets}/${measure}`;
    if (!this.toolSets.has(key)) {
      this.toolSets.set(key, {
        fit: () => this.fitDrawn(),
        frame: () => this.frameDrawn(),
        ...(insets === null ? {} : { insets: { on: insets, toggle: () => this.toggleInsets() } }),
        ...(measure === null ? {} : { measure: { on: measure, toggle: () => this.toggleMeasure(), hint: MEASURE_HINT } }),
      });
    }
    return this.toolSets.get(key);
  }

  /** The bar's Insets: the inset mode of the drawn view on screen flipped,
   *  which its element passes on to the other member's and both report
   *  (`INSET_EVENT`). */
  toggleInsets() {
    this.elements[this.side()].setInsetMode(!this.state.insets);
  }

  /** The bar's Measure: the board's measure mode flipped, which its element
   *  reports (`MEASURE_EVENT`). */
  toggleMeasure() {
    this.elements[PCB].setMeasureMode(!this.state.measure);
  }

  /** The schematic and the board made each other's inset peer, as Prism's
   *  `EcadViewerPair` links them: a pin hovered on one, in inset mode, opens
   *  an inset of the other around its pad or pin. A design of one drawn
   *  member has no insets. Called once the viewer's module is loaded. The
   *  page takes Escape for both (`hostEscape`, `key`): the viewer's own
   *  listener would close the pinned insets of a member off screen. */
  linkInsets() {
    const sch = this.elements[SCH];
    const pcb = this.elements[PCB];
    if (!sch || !pcb) return;
    sch.enableInsets({ hostEscape: true });
    pcb.enableInsets({ hostEscape: true });
    sch.setInsetPeer(pcb);
    pcb.setInsetPeer(sch);
  }

  /** The 3D model registered as the 3D view of the board's insets, or none
   *  once it is gone. The board's element must be the viewer's by then. */
  link3D() {
    const board = this.elements[PCB];
    if (board && typeof board.setInset3D === 'function') board.setInset3D(this.view3D ? this.view3D.scene3d : null);
  }

  /** What the reader did, `kind` (`part`, `net`, `clear`) with `value`, told to
   *  the other half of a split page. */
  say(kind, value = null) {
    tellPeer({ design: designKey(this.props.doc), kind, value });
  }

  /** What the reader did in the other half, done here: the part or the net
   *  lit, or everything put out, in the views this half draws. Another design's
   *  link is none of ours. Nothing here is told back: the viewer reports no
   *  selection for what it is asked (`requestCrossProbe`, `clearSelection`). */
  fromPeer(link) {
    if (link.design !== designKey(this.props.doc)) return;
    const board = this.elements[PCB];
    const schematic = this.elements[SCH];
    if (link.kind === 'part') {
      this.select(null, link.value, true);
    } else if (link.kind === 'clear') {
      this.clear();
    } else if (link.kind === 'net' && link.value) {
      // A lit net puts out the selected part, in a view that does not know
      // the net too.
      this.select(null, null);
      if (board && typeof board.requestCrossProbe === 'function') {
        board.requestCrossProbe({ targetContext: PCB, kind: 'net', value: link.value, glide: true });
      }
      if (schematic && typeof schematic.requestCrossProbe === 'function') {
        // Asked for a place of the net, as the menu asks: the viewer finds a
        // label by its text alone, and of a local net named alike on several
        // sheets it would show the first sheet's.
        const place = this.state.nets.occurrences.find((one) => one.board === link.value);
        schematic.requestCrossProbe(place
          ? { targetContext: SCH, kind: 'net', value: place.name, sheet: place.sheet, uuid: place.uuid, glide: true }
          : { targetContext: SCH, kind: 'net', value: link.value, glide: true });
      }
      this.setNet(link.value);
    } else if (link.kind === 'net') {
      if (board && typeof board.setHighlightedNets === 'function') board.setHighlightedNets([]);
      this.setNet(null);
    }
    // The board may be on screen beside the other half, its net put out by a
    // part's highlight (`highlight_fp`) with no event its panel hears: the
    // panel reads the board back, or its header goes on naming that net.
    if (this.panel) this.panel.readBack();
  }

  /** The lit net (`net`), told only of a change. */
  setNet(net) {
    this.setState((state) => (state.net === net ? null : { net }));
  }

  /** The page told what the bar can do (`onTools`), when that has changed;
   *  nothing while the design is hidden. */
  report() {
    if (!this.onScreen()) return;
    const tools = this.toolsOnScreen();
    if (tools === this.reported) return;
    this.reported = tools;
    this.props.onTools(tools);
  }

  /** Is the design on screen? Unless the page says it keeps it hidden. */
  onScreen() {
    return this.props.shown !== false;
  }

  /** The page told the view on screen has its file(s) (`onReady`), or, while
   *  the design is hidden, owed that until it is shown. */
  tellReady() {
    if (this.onScreen()) this.props.onReady();
    else this.owed = true;
  }

  /** The page-wide listeners, on or off: Escape and what closes the menu
   *  from outside the view area. */
  listen(on) {
    const method = on ? 'addEventListener' : 'removeEventListener';
    window[method]('keydown', this.onKey);
    window[method]('resize', this.closeMenu);
    document[method]('pointerdown', this.onPress, true);
  }

  /** The schematic's BOM, as its element computes it, or none. */
  bomItems() {
    const element = this.elements[SCH];
    return (element && typeof element.getBomItems === 'function' && element.getBomItems()) || [];
  }

  /** The design's listed members, by view. */
  members() {
    return designMembers(this.props.documents, this.props.doc);
  }

  /** The view on screen: the one of the document the page hands down. */
  side() {
    return viewOf(this.props.doc);
  }

  /** What a click in the drawn view `from` selected, as its element reports
   *  it. A click on nothing at all (an empty `itemType`) puts out what is lit
   *  in every view (`clear`), else the other views follow (`select`). A right
   *  click being answered (`release`) opens the menu on what it selected, at
   *  the pointer, at once; a net of the schematic opens it by the left button
   *  too, at the press, after `DOUBLE_CLICK_MS` — unless a press or a
   *  double-click on the element comes first (`waitNoMore`): the second click
   *  of a double-click opens none. */
  picked(from, detail) {
    if (detail && detail.itemType === '') {
      this.clear();
      this.say('clear');
    } else {
      this.select(from, (detail && detail.reference) || null);
      this.sayPicked(from, detail);
    }
    const at = this.pointing;
    if (at && at.from === from) {
      this.pointing = null;
      this.openMenu(from, detail, at.x, at.y);
    } else if (from === SCH && crossProbeRequest(detail, SCH, this.state.nets).net) {
      const { x, y } = this.down;
      this.waitNoMore();
      this.netMenu = setTimeout(() => {
        this.netMenu = null;
        this.openMenu(from, detail, x, y);
      }, DOUBLE_CLICK_MS);
    }
  }

  /** What a click in `from` selected, told to the other half once: its part (a
   *  pad's too), else its net by the board's name of it (the board is asked
   *  for that; the schematic's own name may differ), else no part. What the
   *  board's panel lights after the same click is not told again. */
  sayPicked(from, detail) {
    const { part, net } = crossProbeRequest(detail, from, this.state.nets);
    if (part) {
      this.say('part', part.value);
    } else if (net) {
      const own = from === SCH ? this.state.nets.byUuid.get(detail.uuid) : undefined;
      this.say('net', own ? own.board : net.value);
    } else {
      this.say('part');
    }
  }

  /** The menu a left click on a net is waiting to open opens none. */
  waitNoMore() {
    clearTimeout(this.netMenu);
    this.netMenu = null;
  }

  /** A click in `from` selected the part `designator`, or something that is
   *  no part (null): the other views follow, none of them brought on screen.
   *  A view without that part (a power symbol has no footprint, a fiducial no
   *  symbol) answers false and drops what it had selected, as for no part.
   *  With `glide`, a pick from the other half, the views keep their zoom and
   *  glide to the part (`glide` of the cross-probe request, and of the 3D
   *  view). The methods are checked because an element is a plain one when
   *  the viewer's module failed to load. */
  select(from, designator, glide = false) {
    for (const context of drawnViews(this.members())) {
      const element = this.elements[context];
      if (context === from || !element) continue;
      const found = Boolean(designator) && typeof element.requestCrossProbe === 'function'
        && element.requestCrossProbe({ targetContext: context, kind: 'designator', value: designator, ...(glide && { glide }) }) !== false;
      if (!found && typeof element.clearSelection === 'function') element.clearSelection();
    }
    if (designator !== this.state.selected) this.setState({ selected: designator, glide });
    if (designator) this.setNet(null);
  }

  /** Nothing selected anywhere: every view puts out what it has lit, the one
   *  on screen included — the viewer keeps a part it was asked to light from
   *  another view lit through a click on the bare board. */
  clear() {
    for (const context of drawnViews(this.members())) {
      const element = this.elements[context];
      if (element && typeof element.clearSelection === 'function') element.clearSelection();
    }
    if (this.state.selected !== null) this.setState({ selected: null });
    this.setNet(null);
  }

  /** Escape closes the passing things the page opened over the view before
   *  the insets the reader pinned: the datasheet's window, then the menu,
   *  then the measure of the board or of the 3D model (`escapeMeasure` of
   *  the board's element or of the 3D view: the points, else the mode),
   *  then the insets of the view on screen (its element's
   *  `escapeInsets`: the preview, else every inset), or else puts out what is
   *  lit everywhere — one thing of the page's per Escape, and one that closed
   *  the window, the measure or insets is taken, as the page takes one that
   *  closed something of its own. The viewer takes none of the insets' Escape
   *  (`hostEscape`, `linkInsets`).
   *  Not while typing: the page may have a field open over the design, nor
   *  while the design is hidden. */
  key(event) {
    if (!this.onScreen() || event.key !== 'Escape' || event.defaultPrevented || typingTarget()) return;
    const element = this.elements[this.side()];
    if (this.state.sheet) {
      event.preventDefault();
      this.closeSheet();
    } else if (this.state.menu) {
      this.closeMenu();
    } else if (this.side() === BOARD3D && this.view3D && this.view3D.escapeMeasure()) {
      event.preventDefault();
    } else if (element && typeof element.escapeMeasure === 'function' && element.escapeMeasure()) {
      event.preventDefault();
    } else if (element && typeof element.escapeInsets === 'function' && element.escapeInsets()) {
      event.preventDefault();
    } else {
      this.clear();
      this.say('clear');
    }
  }

  /** A right press released on a drawn view's canvas. Released where it was
   *  pressed it is a click on what is under the pointer, which the element is
   *  asked for (`selectAt`), and the selection it reports opens the menu
   *  (`picked`). Released anywhere else, the viewer panned with it. */
  release(context, event) {
    const { pressed } = this;
    this.pressed = null;
    if (event.button !== 2 || !pressed || pressed.context !== context
      || Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) >= PAN_SLOP) return;
    const [canvas] = event.composedPath();
    if (!canvas || canvas.localName !== 'canvas') return;
    this.pointing = { from: context, x: event.clientX, y: event.clientY };
    try {
      this.elements[context].selectAt(event.clientX, event.clientY);
    } finally {
      this.pointing = null;
    }
  }

  /** The menu for what `from` selected, at the page point `x`,`y`, in place of
   *  any other: none when there is nothing to offer. */
  openMenu(from, detail, x, y) {
    const members = this.members();
    const sheet = selectedDatasheet(detail && detail.reference, this.state.datasheets, members, this.props.documents);
    const menu = menuFor(from, detail, members, sheet, this.state.nets);
    if (!menu) {
      this.closeMenu();
      return;
    }
    const area = this.shell ? this.shell.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
    const box = menuPlace(x - area.left, y - area.top, menu.rows, area, this.shell ? menuWidth(menu.rows, this.shell) : 0);
    this.setState({ menu: { ...menu, from, ...box }, hover: -1 });
  }

  /** The menu's row `index`, clicked or stepped to (`step`). A datasheet
   *  opens in the window over the view area, the page asked for nothing, and
   *  the active row stays where it was: a datasheet is no place to step to.
   *  Any other row is made the active one, closes that window and shows what
   *  it names (`show`). The menu stays open. */
  go(index) {
    const { menu } = this.state;
    const row = menu.rows[index];
    if (row.doc) {
      this.setState({ sheet: { doc: row.doc, from: this.side() } });
      return;
    }
    this.setState({ menu: { ...menu, active: index } });
    this.closeSheet();
    this.show(row);
  }

  /** ‹ (`delta` -1) or › (+1): the place before or after the active row,
   *  counted round the ends of the list as the viewer's list counts
   *  (`#select_index`), a datasheet's row passed over. */
  step(delta) {
    const { rows, active } = this.state.menu;
    let index = active;
    do {
      index = (((index + delta) % rows.length) + rows.length) % rows.length;
    } while (rows[index].doc);
    this.go(index);
  }

  /** A row `{ view, id, request }` stepped to in the menu, or a designator of
   *  the BOM (`showPart`). Of the drawn view on screen, once it has its
   *  files, its element is asked at once and the page for nothing, as the
   *  reader's own step: the selection stays. The 3D model on screen is handed
   *  the part. Of another member, the page is asked to open it, and it
   *  selects the same thing once the page has handed it down
   *  (`componentDidUpdate`); the 3D view is handed the part. */
  show(item) {
    if (item.view === BOARD3D) {
      if (item.request.value !== this.state.selected) this.setState({ selected: item.request.value, glide: false });
      if (this.side() === BOARD3D) return;
    } else {
      const element = this.elements[item.view];
      if (!element) return;
      if (item.view === this.side() && this.state.ready) {
        element.requestCrossProbe(item.request);
        return;
      }
      this.probe = { to: item.view, request: item.request };
    }
    if (this.props.onOpen) this.props.onOpen(item.id);
  }

  /** A designator of the BOM clicked: the part selected in every view, as a
   *  click on it in one is (`select`), and then what its board row of the
   *  menu does (`show`), the board opened with the part selected. */
  showPart(designator) {
    const board = this.members()[PCB];
    this.select(BOM, designator);
    this.say('part', designator);
    this.show({ view: PCB, id: board.id, request: { targetContext: PCB, kind: 'designator', value: designator } });
  }

  /** The viewer's comment mode on the drawn view on screen while the page's
   *  tool is armed, off on the others and on all of a hidden design, each told
   *  only of a change. Armed on the board it ends measuring there: the viewer
   *  gives a click in comment mode to the comment, so a measure left on would
   *  take none. */
  armComment() {
    const on = this.onScreen() && Boolean(this.props.comment && this.props.comment.on) && this.state.ready
      && !this.state.error;
    for (const context of drawnViews(this.members())) {
      const element = this.elements[context];
      const want = on && context === this.side();
      if (!element || typeof element.setCommentMode !== 'function' || this.commenting[context] === want) continue;
      this.commenting[context] = want;
      element.setCommentMode(want);
      if (want && typeof element.setMeasureMode === 'function') element.setMeasureMode(false);
    }
  }

  /** Each drawn member's markers (`commentMarks`), each element told only of
   *  a change. Not before the viewers have drawn: a viewer without its layers
   *  drops the markers it is handed. */
  overlay() {
    if (!this.state.ready || this.state.error) return;
    const marks = (this.props.comment && this.props.comment.marks) || [];
    const members = this.members();
    for (const context of drawnViews(members)) {
      const element = this.elements[context];
      if (!element || typeof element.setCommentOverlays !== 'function') continue;
      const comments = commentMarks(marks, members[context].file);
      const key = JSON.stringify(comments);
      if (this.overlaid[context] === key) continue;
      this.overlaid[context] = key;
      element.setCommentOverlays({ context, comments });
    }
  }

  /** An area drawn on view `context` in comment mode, handed to the page with
   *  what is inside it, on the schematic on the sheet it was drawn on. */
  area(context, detail) {
    const { comment } = this.props;
    const doc = this.members()[context];
    if (!comment || !this.onScreen() || !doc || !detail || !Array.isArray(detail.bounds)) return;
    const element = this.elements[context];
    comment.onArea(doc, {
      frame: context === SCH ? 'sheet' : 'board',
      sheet: context === SCH ? detail.page || null : null,
      area: detail.bounds,
      items: typeof element.itemsInArea === 'function' ? element.itemsInArea(context, detail.bounds, detail.page) : [],
    });
  }

  /** A marker clicked: its comment named to the page; the draft's is no
   *  comment yet. */
  marker(detail) {
    const { comment } = this.props;
    if (comment && this.onScreen() && detail && detail.commentId && detail.commentId !== DRAFT_MARK) {
      comment.onMarker(detail.commentId);
    }
  }

  /** What the 3D model needs for comments (BoardView3D.jsx): the tool armed
   *  while it is on screen, the marks and the focus on its file, and the
   *  doors back, the draft's arrow naming nothing (`marker`) and never lost.
   *  None while the design is hidden. */
  comment3D() {
    const { comment } = this.props;
    const model = this.members()[BOARD3D];
    if (!comment || !model || !this.onScreen()) return null;
    return {
      on: Boolean(comment.on) && this.side() === BOARD3D,
      marks: (comment.marks || []).filter((one) => one.doc === model.file && one.part),
      focus: comment.focus && comment.focus.doc === model.file ? comment.focus : null,
      onPoint: (place) => comment.onArea(model, { frame: 'part', ...place }),
      onMarker: (id) => this.marker({ commentId: id }),
      onFocused: comment.onFocused,
      onLost: (ids) => comment.onLost(model.file, ids.filter((id) => id !== DRAFT_MARK)),
    };
  }

  /** The area the page asks to be shown (`focus`), once the drawn member it
   *  is on is on screen and drawn: its centre put in the middle of the view,
   *  on the schematic on the first instance of the sheet's file it is on. */
  followFocus() {
    const { comment } = this.props;
    const focus = comment && comment.focus;
    const side = this.side();
    const member = this.members()[side];
    if (!focus || focus === this.focused || !this.onScreen() || !this.state.ready || !member
      || member.file !== focus.doc || !Array.isArray(focus.area)) return;
    this.focused = focus;
    const [x, y, w, h] = focus.area;
    const element = this.elements[side];
    if (element && typeof element.zoomToLocation === 'function') {
      const sheet = side === SCH && focus.sheet ? [focus.sheet] : [];
      element.zoomToLocation(x + w / 2, y + h / 2, ...sheet);
    }
    comment.onFocused();
  }

  componentDidMount() {
    this.listen(true);
    this.unlisten = listenPeer((link) => this.fromPeer(link));
    this.report();
    if (!drawnViews(this.members()).length) this.setState({ ready: true });
    if (this.side() === BOARD3D) this.after3D = true;
    else this.fetchDesign(true);
  }

  /** The 2D views' files fetched and handed to their elements; the page told
   *  once they are in or one failed when `tell` is set — when they are what
   *  is on screen — or owed that while the design is hidden (`tellReady`). */
  fetchDesign(tell) {
    const { base } = this.props;
    const members = this.members();
    const views = drawnViews(members);
    if (!views.length) return;
    const files = designFiles(members);
    const count = meter((received) => {
      if (!this._gone) this.setState({ received });
    });
    const arrived = Promise.all(files.map((file) => fetchBody(fileUrl(base, file), count, true)
      .catch((error) => {
        throw new Error(`${file} did not load: ${error.message}`);
      })));
    arrived.then(() => {
      if (this._gone) return;
      this.setState({ got: true });
      if (tell) this.tellReady();
    }, () => {
      if (!this._gone && tell) this.tellReady();
    });
    // The full bar is painted before the files are read and handed over.
    Promise.all([loadEcadViewer(), arrived])
      .then(([, texts]) => painted().then(() => texts))
      .then((texts) => {
        if (this._gone) return undefined;
        const byPath = Object.fromEntries(files.map((file, i) => [file, texts[i]]));
        const sources = designSources(members, byPath);
        const revisionKey = `${base}${designKey(this.props.doc)}`;
        this.linkInsets();
        this.link3D();
        const loaded = Promise.all(views.map((context) => this.elements[context]
          && this.elements[context].replaceSources({ revisionKey, sources: sources[context] })));
        // Read once the viewers have their files, so that they need not wait for
        // it. The root schematic is the schematic member's own file, the first
        // of its `schematics`.
        const root = members[SCH] && members[SCH].kicad.schematics[0];
        this.setState({ datasheets: partDatasheets(byPath), webDatasheets: partWebDatasheets(byPath),
          prices: partPrices(byPath), nets: netIndex(byPath, root) });
        return loaded;
      })
      .then(() => {
        // A part selected in the 3D view while the files came in is selected
        // in the viewers now: they had nothing to select it in then. A place
        // the page asked to show comes after it. The BOM is the schematic's
        // element's, computed as it loaded its files.
        if (!this._gone) {
          this.setState({ ready: true, bom: bomRows(this.bomItems()) }, () => {
            this.select(BOARD3D, this.state.selected);
            this.followFocus();
          });
        }
      }, (error) => {
        if (!this._gone) this.setState({ error: error.message || String(error) });
      });
  }

  componentDidUpdate(before) {
    const visible = this.onScreen();
    // Shown again after the page kept it hidden: the bar told afresh, and the
    // page `onReady` where that is owed.
    const back = visible && Boolean(before) && before.shown === false;
    if (back) this.reported = undefined;
    this.activate();
    this.report();
    this.armComment();
    this.overlay();
    if (back && this.owed) {
      this.owed = false;
      this.props.onReady();
    }
    // The menu goes with the design, and stays over every member a step puts
    // on screen; the datasheet's window goes with its view off the screen, and
    // with the design. The menu's active row is brought to the middle of its
    // list on open and on every step, each a menu of its own, where it is
    // drawn: the groups' headings stand between the rows.
    if (this.state.menu && !visible) this.closeMenu();
    if (this.state.sheet && (!visible || this.state.sheet.from !== this.side())) this.closeSheet();
    const { menu } = this.state;
    if (menu && this.listNode && menu !== this.centred) {
      this.centred = menu;
      const row = this.listNode.querySelectorAll('[data-show]')[menu.active];
      this.listNode.scrollTop = row.offsetTop + (row.offsetHeight - this.listNode.clientHeight) / 2;
    }
    // Opened on the 3D view and moved off it before the `.glb` came in: the
    // files of the view now on screen wait for nothing.
    if (this.after3D && this.side() !== BOARD3D) {
      this.after3D = false;
      this.fetchDesign(true);
    }
    // Handed over once the viewer has its files: an empty one finds nothing
    // and the probe would be spent on it.
    const { probe } = this;
    if (probe && probe.to === this.side() && this.state.ready) {
      this.probe = null;
      const target = this.elements[probe.to];
      if (target && typeof target.requestCrossProbe === 'function') target.requestCrossProbe(probe.request);
    }
    this.followFocus();
  }

  componentWillUnmount() {
    this._gone = true;
    this.listen(false);
    if (this.unlisten) this.unlisten();
    this.waitNoMore();
    // Unlinked as they were linked (`linkInsets`): each element closes its
    // insets and lets go of its viewers' hovers and clicks.
    for (const context of DRAWN) {
      const element = this.elements[context];
      if (element && typeof element.setInsetPeer === 'function') element.setInsetPeer(null);
    }
  }

  /** Tell each element whether it is the one on screen: none of a hidden
   *  design is. */
  activate() {
    const visible = this.onScreen();
    for (const context of drawnViews(this.members())) {
      const element = this.elements[context];
      if (element && typeof element.setActive === 'function') element.setActive(visible && context === this.side());
    }
  }

  render() {
    const side = this.side();
    const members = this.members();
    const {
      ready, error, selected, glide, menu, hover, sheet, received, got, bom, datasheets, webDatasheets, prices, net,
    } = this.state;
    // The 2D views' loading and failure, over them and over the BOM, which is
    // read out of the schematic's: the 3D view says its own.
    const total = drawnViews(members).reduce((sum, view) => sum + members[view].bytes, 0);
    const note = side !== BOARD3D
      && (error ? <div style={css(NOTE)}>{error}</div> : !ready && loadBar(received, total, got));
    // The view drawn: none while the design is hidden, whose layer is hidden
    // too, which a child marked `visible` would show through. A 2D viewer is
    // shown only once its files are drawn: before that it draws nothing but its
    // own spinner, in the middle, where the load bar stands.
    const showing = this.onScreen() ? side : null;
    const visible = (context) => context === showing && (ready || context === BOARD3D);
    const shown = (context) => `${VIEWER};visibility:${visible(context) ? 'visible' : 'hidden'}`;
    const model = members[BOARD3D] && fileUrl(this.props.base, members[BOARD3D].file);
    return (
      <div ref={this.setShell} style={css(SHELL)}>
        {drawnViews(members).map((context) => (
          <ecad-viewer key={context} ref={this.refCallbacks[context]} source-mode="host"
                       show-header="false" hide-chrome="true" show-selection-panel="false" data-view={context}
                       style={css(shown(context))} />
        ))}
        {ready && !error && members[PCB] && (
          <PcbPanel ref={this.setPanel} element={this.elements[PCB]} active={showing === PCB} onNet={this.onNetBoard} />
        )}
        {model && (
          <div key={BOARD3D} data-view={BOARD3D} style={css(shown(BOARD3D))}>
            <BoardView3D key={model} ref={this.setView3D} url={model} bytes={members[BOARD3D].bytes}
                         active={showing === BOARD3D} selected={selected} glide={glide} onSelect={this.onSelect3D}
                         onMenu={this.onMenu3D} onTools={this.onTools3D} onFetched={this.onFetched3D}
                         comment={this.comment3D()} copper={ready && !error && members[PCB] ? this.readCopper : null}
                         net={net} onNet={this.onNet3D} />
          </div>
        )}
        {/* The BOM, once the schematic's element has its files. A designator is
            a link to the part on the board where the design lists one, a
            datasheet of the build opens in the window over it. Kept mounted off
            screen, as every member's view is, so that Back from the board finds
            the table where it was scrolled to, searched, filtered and sorted. */}
        {members[BOM] && ready && !error && (
          <div data-view={BOM} style={css(`${BOM_PAGE};visibility:${showing === BOM ? 'visible' : 'hidden'}`)}>
            <BomView items={bom} datasheets={datasheets} webDatasheets={webDatasheets} prices={prices}
                     base={datasheetBase(Object.values(members))} documents={this.props.documents}
                     hasBoard={Boolean(members[PCB])} onPart={(ref) => this.showPart(ref)}
                     onDatasheet={(doc) => this.setState({ sheet: { doc, from: side } })}
                     board={this.elements[PCB]} pid={PAGE.pid} design={designKey(this.props.doc)} />
          </div>
        )}
        {note}
        {menu && (
          <div data-menu={menu.from} ref={this.setMenu} style={css(menuBox(menu))}
               onContextMenu={(event) => event.preventDefault()}>
            <div style={css(MENU_TOP)}>
              <button type="button" title="Previous" style={css(menuArrow(hover === 'previous'))}
                      onMouseEnter={() => this.setState({ hover: 'previous' })}
                      onMouseLeave={() => this.setState({ hover: -1 })}
                      onClick={() => this.step(-1)}>‹</button>
              <div style={css(MENU_NAME)}>{menu.rows[menu.active].title}</div>
              <button type="button" title="Next" style={css(menuArrow(hover === 'next'))}
                      onMouseEnter={() => this.setState({ hover: 'next' })}
                      onMouseLeave={() => this.setState({ hover: -1 })}
                      onClick={() => this.step(1)}>›</button>
            </div>
            <div ref={this.setList} style={css(MENU_LIST)}>
              {menu.rows.flatMap((row, index) => [
                ...(opensGroup(menu.rows, index)
                  ? [<div key={`group:${index}`} style={css(MENU_GROUP_HEAD)}>{row.group}</div>] : []),
                <div key={index} data-show={row.view || 'datasheet'} title={row.label}
                     style={css(menuItem(index === hover, index === menu.active))}
                     onMouseEnter={() => this.setState({ hover: index })}
                     onMouseLeave={() => this.setState({ hover: -1 })}
                     onClick={() => this.go(index)}>{row.label}</div>,
              ])}
            </div>
          </div>
        )}
        {/* An open `[role="dialog"][data-state="open"]` on the page also keeps
            the viewer's own keys (`[`, `]`: the schematic's sheets) off the
            design under it. */}
        {sheet && sheet.from === side && (
          <div data-sheet={sheet.doc.id} style={css(SHEET_VEIL)} onClick={this.onVeil}>
            <div role="dialog" aria-label={sheet.doc.name} data-state="open" style={css(SHEET_WINDOW)}>
              <div style={css(SHEET_HEAD)}>
                <div title={sheet.doc.name} style={css(SHEET_NAME)}>{sheet.doc.name}</div>
                <div title="Close" style={css(SHEET_CLOSE)} onClick={this.closeSheet}>×</div>
              </div>
              <div style={css(SHEET_BODY)}>
                <DocumentView key={sheet.doc.id} doc={sheet.doc} base={this.props.base}
                              documents={this.props.documents} />
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }
}
