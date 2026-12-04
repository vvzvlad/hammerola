/**
 * The intersections panel: where the bodies of the assembled view overlap, as
 * the analysis in ui/src/overlaps/ finds them, one item per zone. It stands
 * where the tree stands, as the comparison panel does (compareview.js).
 *
 * Three answers for the page, all pure: what the panel draws
 * (`overlapsPanel`), which parts a picked zone leaves on screen (`zoneLook`),
 * and what the viewport draws over the model (`zoneScene`, drawn by
 * viewport/zones.js).
 *
 * The state is the page's: `ovOpen`, `ovSel` (an index into the result's
 * zones, or null), the two switches `ovFill` and `ovBoxes`, `ovFolded` (a
 * narrow window's list put away under the picked zone), and the run, `ovStage`
 * (`running`, `ready` or `failed`) with `ovResult` and `ovError`.
 */
import { CHECK, FILL, HEAD_SANS, LABEL_SANS, ROW } from './panelstyle.js';
import { MONO, SANS } from './style.jsx';

/** A volume as the comparison prints one: whole above 10, else two places. */
const mm3 = (value) => (value >= 10 ? String(Math.round(value)) : String(Number(value.toFixed(2))));

/** Millimetres to two places, without trailing zeros. */
const mm = (value) => String(Number(value.toFixed(2)));

/** How much and how deep, as an item says it. */
const detailOf = (zone) => `${mm3(zone.volume)} mm³ · depth ${mm(zone.depth)} mm`;

/** `<board> × <other>`: the other side is a part's key or a board's prefix. */
export function zoneTitle(zone) {
  const other = zone.other && (zone.other.key !== undefined ? zone.other.key : zone.other.board);
  return `${zone.board} × ${other}`;
}

/** The zone a page with the panel open has picked, or null. */
export function pickedZone(s) {
  const zones = s.ovOpen && s.ovResult && Array.isArray(s.ovResult.zones) ? s.ovResult.zones : [];
  return Number.isInteger(s.ovSel) ? zones[s.ovSel] || null : null;
}

/**
 * The visibility a picked zone puts on screen in place of the reader's:
 * `{hidden, ghost}` as the viewport takes them, leaf paths of `tree`
 * (`indexTree`). Every record of the zone's sides stays (`zone.keys`: all of
 * the board's, and the part or all of the other board's); the rest is hidden.
 * A part on the other side is translucent, so the volume inside it shows. Two
 * boards are both translucent: the volume lies inside both, and whichever
 * stands nearer the camera would hide it.
 */
export function zoneLook(tree, zone) {
  const keys = new Set(zone.keys || []);
  const glass = zone.other ? zone.other.key : undefined;
  const boards = Boolean(zone.other && zone.other.board);
  const keep = new Set();
  const ghost = new Set();
  for (const node of tree.nodes.values()) {
    if (node.isNode || !node.key || !keys.has(node.key)) continue;
    for (const leaf of node.leaves) {
      keep.add(leaf);
      if (boards || node.key === glass) ghost.add(leaf);
    }
  }
  return { hidden: tree.leaves.filter((id) => !keep.has(id)), ghost: [...ghost] };
}

/**
 * What the viewport draws for the panel: `{meshes, boxes}`, or null with the
 * panel closed. Nothing picked, every zone's volume; a zone picked, its volume
 * alone and a box round each of its pieces. Each switch takes its half away.
 */
export function zoneScene(s) {
  const zones = s.ovOpen && s.ovResult && Array.isArray(s.ovResult.zones) ? s.ovResult.zones : null;
  if (!zones) return null;
  const zone = pickedZone(s);
  const shown = zone ? [zone] : zones;
  return {
    meshes: s.ovFill === false ? [] : shown.map((one) => one.mesh),
    boxes: zone && s.ovBoxes !== false ? zone.pieces.map(({ min, max }) => ({ min, max })) : [],
  };
}

export function overlapsPanel(s, deps) {
  const { stop, offered, openOverlaps, closeOverlaps, selectZone, set, setState } = deps;
  const result = s.ovStage === 'ready' ? s.ovResult : null;
  const zones = result && Array.isArray(result.zones) ? result.zones : [];
  const skipped = result && Array.isArray(result.skipped)
    ? result.skipped.reduce((sum, one) => sum + (one.pieces || 0), 0) : 0;
  const listed = zones.length > 0;
  const sel = Number.isInteger(s.ovSel) && zones[s.ovSel] ? s.ovSel : null;
  const folded = !!s.ovFolded && sel !== null;
  const step = (by) => stop(() => {
    const n = zones.length;
    if (!n) return;
    selectZone(sel === null ? (by > 0 ? 0 : n - 1) : (sel + by + n) % n);
  });
  // Waiting, failed, or nothing found: a heading and a sentence, not an empty
  // list, which would read as "the panel is broken".
  const note = s.ovStage === 'failed'
    ? { head: 'The intersections were not computed', body: s.ovError || 'the analysis did not say why' }
    : s.ovStage === 'ready'
      ? (listed ? null : { head: 'No intersections', body: 'No two bodies of this view overlap.' })
      : { head: 'Computing intersections…', body: 'Every board of the view against the case and against the other boards.' };

  return {
    // The row above the tree that opens the panel: the assembled view, with a
    // board among its parts, and no comparison up (`offered`).
    ovRowShown: !!offered,
    // The motion row's look at rest.
    ovRowStyle: 'flex:none;display:inline-flex;align-items:center;gap:7px;margin:0 0 3px;padding:4px 8px;border-radius:5px;border:1px solid transparent;background:var(--float-bg-soft);cursor:pointer',
    openOverlaps: stop(() => openOverlaps()),
    ovOpen: !!s.ovOpen && !s.compare,
    exitOverlaps: stop(() => closeOverlaps()),

    ovNoteStyle: 'display:' + (note ? 'block' : 'none'),
    ovNoteHead: note ? note.head : '',
    ovNote: note ? note.body : '',
    ovSkipped: skipped
      ? `${skipped} ${skipped === 1 ? 'body is' : 'bodies are'} not a closed solid and not checked`
      : '',
    ovSkippedStyle: `font:400 10.5px/1.5 ${SANS};color:var(--text-muted);padding:0 2px 8px;display:`
      + (skipped ? 'block' : 'none'),

    // The switches and the stepper, only over a list, and not folded.
    ovControlsStyle: 'flex-direction:column;gap:7px;margin-top:10px;display:'
      + (listed && !folded ? 'flex' : 'none'),
    ovCheckStyle: CHECK,
    ovSwitchStyle: `${ROW};${LABEL_SANS};cursor:pointer;user-select:none`,
    ovFillOn: s.ovFill !== false,
    ovBoxesOn: s.ovBoxes !== false,
    toggleFill: () => set({ ovFill: s.ovFill === false }),
    toggleBoxes: () => set({ ovBoxes: s.ovBoxes === false }),
    ovPrev: step(-1),
    ovNext: step(1),
    ovStepBtnStyle: `padding:2px 9px;border-radius:5px;border:1px solid var(--line);font:600 12px ${MONO};color:var(--text-soft);cursor:pointer;background:var(--card-bg);user-select:none`,
    ovPlace: sel === null ? `${zones.length} ${zones.length === 1 ? 'zone' : 'zones'}`
      : `${sel + 1} / ${zones.length}`,
    ovPlaceStyle: `${FILL};text-align:center;font:400 11px ${MONO};color:var(--text-muted)`,

    // Folded, on a narrow window with a zone picked: the header row carries the
    // stepper, and under it the zone, which opens the list again.
    ovFolded: folded,
    ovFoldPlaceStyle: `padding:0 4px;font:400 11px ${MONO};color:var(--text-muted);white-space:nowrap`,
    ovPickedTitle: folded ? zoneTitle(zones[sel]) : '',
    ovPickedDetail: folded ? detailOf(zones[sel]) : '',
    ovPickedStyle: 'margin-top:8px;cursor:pointer',
    unfoldOverlaps: stop(() => setState({ ovFolded: false })),
    // The list scrolls clear of the bottom bar, which on a narrow window runs
    // under the panel.
    ovListStyle: `flex:1;overflow:auto;padding:10px 12px ${s.narrow ? 64 : 12}px;display:`
      + (folded ? 'none' : 'block'),

    ovHeadStyle: HEAD_SANS,
    ovRows: zones.map((zone, at) => ({
      key: at,
      title: zoneTitle(zone),
      detail: detailOf(zone),
      rowStyle: 'padding:5px 6px;border-radius:5px;cursor:pointer;background:'
        + (sel === at ? 'var(--accent-bg)' : 'transparent'),
      // Wrapped rather than cut: both names are catalogue keys, which run long
      // and differ at the end (`…_case_body`, `…_case_base`).
      titleStyle: `font:600 11.5px/1.4 ${MONO};color:var(--text);overflow-wrap:anywhere`,
      detailStyle: `font:400 10.5px ${MONO};color:var(--text-muted);margin-top:1px`,
      onSelect: stop(() => selectZone(at)),
    })),
  };
}
