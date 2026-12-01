// ui/src/overlaps/boards.js — which records of a view are a KiCad board.
//
// `Board.records(prefix)` in src/cadbuild/kicadboard.py writes a board as
// `<prefix>_pcb` (the laminate), `<prefix>_mask`, `<prefix>_silk`,
// `<prefix>_copper` and `<prefix>_parts_<rrggbb>` (the fitted parts, one record
// per colour). The suffixes are spelt here and nowhere else in the UI;
// tests/test_ui_source.py fails when the two spellings drift apart.
//
// Pure and free of the geometry kernel, so the page can ask whether a view has
// boards without starting the worker that computes the overlaps.

export const BOARD_LAMINATE = '_pcb'
export const BOARD_LAYERS = ['_mask', '_silk', '_copper']
export const BOARD_PARTS = /^_parts_[0-9a-f]{6}$/

const isMember = (key, prefix) => {
  const rest = key.startsWith(prefix) ? key.slice(prefix.length) : null
  return rest !== null
    && (rest === BOARD_LAMINATE || BOARD_LAYERS.includes(rest) || BOARD_PARTS.test(rest))
}

/** The boards among `keys` (catalogue keys), sorted by prefix: a board is a
 *  prefix whose laminate record is there, and its `keys` are every member
 *  record among `keys`, in their order.
 */
export function boardsOf(keys) {
  return keys
    .filter((key) => key.endsWith(BOARD_LAMINATE))
    .map((key) => key.slice(0, -BOARD_LAMINATE.length))
    .sort()
    .map((prefix) => ({ prefix, keys: keys.filter((key) => isMember(key, prefix)) }))
}
