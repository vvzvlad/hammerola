/**
 * The rules both pages write more than once, written once.
 *
 * Two entry points draw one interface, and a rule spelled in both is two rules
 * that no longer have to agree. `style.jsx` holds what every rule is made of —
 * `css()`, the font stacks, the palette roles. This holds the rules themselves:
 * the popover recipe five panels share, the three controls (`btn`, `tab`,
 * `chip`), the tree icons, and the declarations repeated across call sites.
 *
 * Nothing here is a class or a stylesheet: every rule is an inline style string
 * through `css()` (see `style.jsx` for why).
 *
 * THE TESTS HOLD WHAT A POPOVER DOES, NOT HOW IT LOOKS. `ui/tests` asserts
 * where it can go and whether it is up — its `position` and `display`, and on
 * a narrow window its `left`, `right` and `bottom` (`narrow.test.js`); its
 * colours, sizes and spacing are checked by eye.
 *
 * PUNCTUATION IS PART OF THE NAME, and a call site cannot see it. Most names
 * here are finished declarations and end in neither `;` nor `:` — whoever
 * continues them adds one. Seven are PREFIXES that end in `;` and are meant to
 * be continued: `SWATCH`, `CARD`, `CARD_LOOK`, `PILL`, `NOTE_BOX`,
 * `DIALOG_BTN`, `BADGE_SANS`.
 * `popover`'s `tail` is of the second kind and carries its own,
 * unlike its `pad`, `radius` and `shadow`, which are VALUES it punctuates: a
 * `tail` written without one runs into the property after it, and `css()` drops
 * the pair it cannot parse without saying anything.
 */
import { HEADER_BG, HEADER_LINE, MONO, SANS } from './style.jsx';

/**
 * A POPOVER AS ONE SHEET ALONG THE BOTTOM EDGE — what a panel of the build page
 * becomes at phone width (`narrow.test.js` says which). Three decisions:
 *   * `fixed`, NOT `absolute`: `left`/`right` resolve against the containing
 *     block, which here is the opening control's wrapper, not the window's
 *     edge. Absolute is narrower AND off-side;
 *   * ANCHORED TO THE BOTTOM, the one edge that is never the header: a sheet
 *     measured from the top has to know the header's height or it covers its
 *     own button, which then cannot be pressed to dismiss it;
 *   * `top:auto`, because `css()` keeps the LAST spelling of a property — it
 *     is what drops the `top` of the wide string this replaces.
 */
const popSheet = 'position:fixed;left:8px;right:8px;bottom:8px;top:auto;width:auto;';

/* The two depths a popover is lifted off the page by. The default is not
   exported because `popover` is the only way to spend it; the high one is,
   because two call sites pass it. */
const POP_SHADOW = '0 10px 34px var(--shadow)';
export const POP_SHADOW_HIGH = '0 12px 40px var(--shadow)';

/**
 * THE POPOVERS OF THE BUILD PAGE, BUILT TO ONE RECIPE: the revision picker,
 * the token control, the section control, the note box and the rest — each a
 * card hung off its own control, each becoming `popSheet` when narrow, each
 * shown by its own flag. A spelling per call site of one shape would be as many
 * places for the card to drift apart.
 * `tail` is what a call site appends after the shadow, before the layer and
 * the flag: the header's menu and the variants' card put their padding there.
 */
export function popover({
  narrow, anchor, width, radius, z, open, pad = '', shadow = POP_SHADOW, tail = '',
}) {
  return (narrow ? popSheet : `position:absolute;${anchor};width:${width};`)
    + `background:var(--card-bg);border:1px solid var(--line);border-radius:${radius};`
    + (pad ? `padding:${pad};` : '')
    + `box-shadow:${shadow};`
    + tail
    + `z-index:${z};display:` + (open ? 'block' : 'none');
}

/* -- the three controls both pages draw ------------------------------------ */

/**
 * A CHOSEN PILL, and the one visual answer to "this is the one you are on".
 * The build page's view switcher, the comparison's three modes
 * and the front page's sort and view pickers all say it this way; TAB_ON and
 * TAB_OFF below are the two halves, spent separately by the two controls that
 * draw a pill of a different size round them.
 */
export const TAB_ON = 'background:var(--card-bg);color:var(--text);box-shadow:0 1px 2px var(--shadow-soft)';
export const TAB_OFF = 'color:var(--text-soft)';
export const tab = (active) => `padding:5px 13px;border-radius:5px;font:500 12px ${SANS};cursor:pointer;`
  + (active ? TAB_ON : TAB_OFF);

/**
 * A CONTROL OUT OF SERVICE: it stays where the reader left it, grey, and
 * refuses the click (`pointer-events:none` is the half that does). Appended
 * last, so its `color` and `cursor` beat the resting pair before it (`css`
 * keeps the last spelling of a property). `btn`'s `off`, and the bar's quiet
 * buttons (`quietBtn` in viewlist.jsx).
 */
export const OFF = 'color:var(--text-faint);cursor:default;pointer-events:none';

/**
 * A CONTROL THE ACCOUNT MAY NOT USE (`READ_ONLY` in access.js): grey like `OFF`,
 * but it keeps pointer events, which a tooltip needs to say why; its handler is
 * left out by whoever draws it.
 */
export const LOCKED = 'color:var(--text-faint);cursor:not-allowed;opacity:.6';

/**
 * A HEADER BUTTON. `off` is a third state, beside resting and active, and it is
 * not `hide`: the button stays where the reader left it and stops working, as a
 * control out of service for now should (see `bannerSwitchStyle`). `locked` is
 * the one an account may not use (`LOCKED`).
 */
export const btn = (active, hide, off, locked) => `display:flex;align-items:center;gap:6px;padding:6px 11px;border-radius:6px;font:500 12px ${SANS};cursor:pointer;border:1px solid ` + (active ? 'var(--accent-line);background:var(--accent-bg);color:var(--accent-text)' : 'transparent;color:var(--text-soft)') + (hide ? ';display:none' : '') + (off ? `;${OFF}` : '') + (locked ? `;${LOCKED}` : '');

/* A card floating over the model — the new-build banner, the measurement. */
export const chip = (show, bg, border, color) => 'pointer-events:auto;display:' + (show ? 'flex' : 'none') + `;align-items:center;gap:8px;padding:7px 12px;background:${bg};border:1px solid ${border};border-radius:7px;font:500 11.5px ${SANS};color:${color};box-shadow:0 2px 8px var(--shadow-soft)`;

/* The toast a build page says how a step went in, over everything else, and
   how long it stays. It stands above the bottom bar, not on it: the bar's layer
   is 12px off the bottom edge and the bar about 35px tall (`BAR_LAYER`,
   `viewMenuStyle` in viewlist.jsx), so at 56px the toast leaves the buttons
   under it visible and clickable — Comments among them, right after a comment
   is sent. */
export const TOAST_MS = 2600;
export const toastStyle = (show) => `position:absolute;left:50%;bottom:56px;transform:translateX(-50%);padding:9px 16px;background:var(--tooltip-bg);color:var(--tooltip-text);border-radius:7px;font:500 12px ${SANS};box-shadow:0 6px 20px var(--shadow);z-index:70;display:` + (show ? 'block' : 'none');

/* -- the four icons a tree row is drawn with ------------------------------- */
//
// The parts tree and the proposal's branch draw the SAME controls, so these are
// one definition reached from both rather than a pair handed down through
// `computed()`. `eyeDot` fills half of its circle from a LINE role on purpose —
// tests/test_ui_source.py argues that case where it sweeps for the others.

export const eyeOuter = (st) => 'width:15px;height:10px;border:1.5px solid ' + (st === 'off' ? 'var(--line-strong)' : 'var(--text-soft)') + ';border-radius:50%;display:flex;align-items:center;justify-content:center';
export const eyeDot = (st) => 'width:5px;height:5px;border-radius:3px;' + (st === 'on' ? 'background:var(--text-soft)' : st === 'part' ? 'background:linear-gradient(90deg,var(--text-soft) 50%,var(--line-strong) 50%)' : 'background:transparent');
export const ghostIcon = (on) => 'width:11px;height:11px;border-radius:3px;' + (on ? 'background:linear-gradient(135deg,var(--text-soft) 50%,var(--hover-bg) 50%);border:1px solid var(--text-soft)' : 'border:1px solid var(--line-strong);background:linear-gradient(135deg,var(--hover-bg) 50%,transparent 50%)');

/**
 * THE PROPOSAL'S TICK, drawn as the square beside it so the two read as one row
 * of controls rather than a checkbox bolted onto a tree. FILLED MEANS HELD
 * BACK, which is the way round the reader asked for it — a tick is "leave this
 * out of what you send" — and empty means the node travels, so a branch nobody
 * has touched is a row of empty squares and says so.
 */
export const skipIcon = (on) => 'width:11px;height:11px;border-radius:3px;border:1px solid '
  + (on ? 'var(--text-soft);background:var(--text-soft)' : 'var(--line-strong);background:transparent');

/* -- declarations shared by several call sites ------------------------------ *
 *
 * A name is the ROLE where the page has one — a card, a sunken field, the
 * chosen tab — and the SHAPE where it does not, which is most of the type.
 *
 * THIS IS NOT A DESIGN SYSTEM and must not grow into one. A new rule belongs at
 * its call site until a SECOND site wants the same string; that is the only
 * thing that puts one here, and it keeps the list a record of real repetition
 * rather than a vocabulary somebody has to learn to read the page.
 */

/* -- how a box is laid out */
export const FILL = 'flex:1';
export const HIDDEN = 'display:none';
export const RELATIVE = 'position:relative';
export const ROW = 'display:flex;align-items:center;gap:8px';
export const ROW_LABELLED = 'display:flex;align-items:center;gap:8px;margin-bottom:5px';
export const STACK = 'display:flex;flex-direction:column;gap:3px';
/* A name that must never push its row wider than the window. */
export const ELLIPSIS = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap';

/* -- the fixed-width slots a tree row's controls sit in, and the little marks */
export const SLOT_22 = 'width:22px;display:flex;justify-content:center;cursor:pointer;flex:none';
export const SLOT_24 = 'width:24px;display:flex;justify-content:center;cursor:pointer;flex:none';
export const TOOL_SQUARE = 'width:20px;height:20px;display:flex;align-items:center;justify-content:center;border-radius:4px;color:var(--text-soft);cursor:pointer;background:var(--float-bg-soft)';
/* Open-ended: the part's own colour, out of the pushed model, closes it. */
export const SWATCH = 'width:9px;height:9px;border-radius:3px;flex:none;margin:0 4px 0 2px;background:';
/* A line, drawn the only way a flex row can draw one. */
export const RULE = 'width:1px;height:18px;background:var(--line)';
export const HEADER_RULE = `width:1px;height:22px;flex:none;background:${HEADER_LINE}`;
/* The header of every page the bundle draws: one row of 50px at any width.
   It never wraps. What can give way shrinks with an ellipsis (a title, a
   trail, a variant's name), and what a narrow window does without is not
   drawn, so nothing is pushed onto a second line or past the edge. */
export const HEADER_ROW = 'height:50px;flex:none;display:flex;align-items:center;gap:12px;'
  + `padding:0 16px;background:${HEADER_BG};border-bottom:1px solid ${HEADER_LINE}`;

/* -- the surfaces */
export const ON_ACCENT = 'background:var(--accent);color:var(--text-on-accent)';
export const ON_ACCENT_EDGE = 'background:var(--accent);color:var(--text-on-accent);border:1px solid var(--accent-strong)';
export const ON_CARD = 'background:var(--card-bg);color:var(--text)';
export const CARD = 'background:var(--card-bg);border:1px solid var(--line);border-radius:12px;';
export const SUNKEN = 'border:1px solid var(--line);background:var(--sunken-bg)';
export const DANGER = 'border:1px solid var(--danger-line);background:var(--danger-bg)';
/* A box with nothing in it yet — the ink is hidden rather than absent. */
export const BLANK_BOX = 'border:1px solid var(--line-strong);background:var(--card-bg);color:transparent';

/* -- ink and cursor */
export const INK = 'color:var(--text)';
export const FAINT_CLICK = 'color:var(--text-faint);cursor:pointer';
export const DIM_CLICK = 'cursor:pointer;opacity:.6';
export const LINK = 'cursor:pointer;text-decoration:underline';
export const IDLE = 'cursor:default';

/* -- boxes and buttons */
export const PILL = 'padding:4px 9px;border-radius:5px;cursor:pointer;user-select:none;';
export const NOTE_BOX = 'margin-top:9px;padding:10px 11px;border-radius:6px;';
export const DIALOG_BTN = 'display:flex;align-items:center;height:34px;padding:0 13px;border-radius:6px;';
/** The window over the whole page (Access, Accounts), its card's box and its
 *  fields; the buttons in it are `DIALOG_BTN`. */
export const DIALOG_OVERLAY = 'position:fixed;inset:0;z-index:40;padding:20px;box-sizing:border-box;'
  + 'display:flex;align-items:center;justify-content:center;background:var(--shadow)';
export const DIALOG_BOX = `width:460px;max-width:100%;max-height:100%;overflow:auto;box-sizing:border-box;${CARD}`
  + 'box-shadow:0 14px 44px var(--shadow);padding:22px 22px 18px;display:flex;flex-direction:column;gap:10px';
export const DIALOG_BUTTON = `${DIALOG_BTN}user-select:none;cursor:pointer;font:600 12px ${SANS};`
  + 'border:1px solid var(--line);background:var(--card-bg);color:var(--text)';
export const DIALOG_FIELD = 'box-sizing:border-box;height:34px;padding:0 10px;border-radius:6px;'
  + `font:500 12.5px ${MONO};color:var(--text);outline:none;border:1px solid var(--line);background:var(--sunken-bg)`;
export const SEGMENTED = 'display:flex;background:var(--chip-bg);border-radius:6px;padding:2px;gap:2px';
export const QUIET_BTN = `display:flex;align-items:center;gap:6px;padding:6px 10px;border-radius:6px;font:500 12px ${SANS};color:var(--text-soft);cursor:pointer;border:1px solid transparent`;
export const HALF_BTN = `flex:1;padding:6px;text-align:center;border:1px solid var(--line);border-radius:5px;font:500 11px ${MONO};color:var(--text-soft);cursor:pointer;background:var(--card-bg)`;
export const ACCENT_BTN = `padding:6px 14px;background:var(--accent);color:var(--text-on-accent);border-radius:6px;font:600 11.5px ${SANS};cursor:pointer`;
/** A native checkbox in the accent colour, beside its label in a row. */
export const CHECK = 'margin:0;flex:none;accent-color:var(--accent)';

/* -- type */
export const WORDMARK = `font:700 14px ${SANS};letter-spacing:-.2px`;
export const TITLE = `font:600 13.5px ${SANS};white-space:nowrap;overflow:hidden;text-overflow:ellipsis`;
export const HEAD_SANS = `font:600 12.5px ${SANS}`;
export const HEAD_MONO = `font:600 12px ${MONO}`;
export const NAME_SANS = `font:600 11.5px ${SANS};color:var(--text)`;
export const LABEL_SANS = `font:400 11.5px ${SANS}`;
export const BADGE_SANS = `font:600 10.5px ${SANS};border:1px solid var(--line);`;
export const BODY_SANS = `font:400 11px/1.55 ${SANS};color:var(--text-muted);margin-top:5px`;
export const ACCENT_MONO = `font:600 12px ${MONO};color:var(--accent-text)`;
/* The catalogue key, which is the identity and may be any length. */
export const KEY_MONO = `font:600 12px ${MONO};background:var(--chip-bg);padding:2px 7px;border-radius:4px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap`;
export const META_MONO = `font:400 11px ${MONO};color:var(--text-muted)`;
export const META_MONO_ONE_LINE = `font:400 10.5px ${MONO};color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis`;
export const FAINT_MONO = `font:400 10.5px ${MONO};color:var(--text-faint)`;
export const INDEX_MONO = `flex:none;font:400 10px ${MONO};color:var(--text-faint);padding:0 2px`;
export const SPAN_MONO = `flex:1;font:400 10px ${MONO};color:var(--text-muted)`;
export const BODY_MONO = `font:400 11px/1.55 ${MONO};color:var(--text);overflow-wrap:anywhere`;
export const WARN_CAPS = `font:600 9px ${MONO};color:var(--warn-soft);letter-spacing:.07em`;
export const WARN_BODY = `font:400 11.5px/1.5 ${SANS};color:var(--text-soft);margin-top:3px`;

/* -- the page's menu card -------------------------------------------------- *
 *
 * The card of the bottom bar's list of views (viewlist.jsx), the variant
 * switcher's rows (variants.jsx), and the menu a click opens on a KiCad design
 * (KicadView.jsx). That menu knows its height
 * before it is drawn (`menuHeight`) and counts it from the numbers below, the
 * card's border and padding, a row's and a heading's line and padding, so the
 * styles are drawn from them and the line heights are written out. */
export const CARD_BORDER = 1;
export const CARD_PAD = 6;
export const ROW_LINE = 15;
export const ROW_PAD = 7;
export const GROUP_LINE = 12;
/** A group heading's padding above and below. */
export const GROUP_PAD = [8, 3];
export const CARD_LOOK = `background:var(--card-bg);border:${CARD_BORDER}px solid var(--line);border-radius:9px;`
  + `box-shadow:0 10px 34px var(--shadow);padding:${CARD_PAD}px 0;`;
/** One row of the card: a view's or a document's in the list of views, the
 *  same shape for both so the two halves read as one list. Set in from its
 *  group's heading (`GROUP_HEAD`). Positioned,
 *  for the rename pencil that stands in its left padding (`Pencil` with
 *  `lead`, rename.jsx). */
export const menuRow = (on) => `display:flex;align-items:center;gap:10px;padding:${ROW_PAD}px 14px ${ROW_PAD}px 22px;`
  + `position:relative;font:400 12px/${ROW_LINE}px ${SANS};cursor:pointer;`
  + (on ? 'color:var(--accent-text);background:var(--accent-bg)' : INK);
/** A group's heading in a menu of rows. */
export const GROUP_HEAD = `padding:${GROUP_PAD[0]}px 14px ${GROUP_PAD[1]}px;font:600 10px/${GROUP_LINE}px ${MONO};`
  + 'color:var(--text-muted);letter-spacing:.08em';

/* -- the layer panel over a board ------------------------------------------ *
 *
 * The card in the top left corner of a board's canvas with a row per layer:
 * the KiCad board's (PcbPanel.jsx) and the Gerbers' (GerberView.jsx). Where the
 * model's parts tree stands on the model's page, as far from the corner, and
 * its rows read as the tree's: the eye first in the tree's slot (`SLOT_24`),
 * then the colour and the name in the tree's type. The board's panel adds
 * `visibility` to the card, because it stays mounted while the board is
 * hidden. */
export const LAYER_PANEL = 'position:absolute;top:10px;left:12px;width:200px;max-width:calc(100% - 24px);max-height:calc(100% - 20px);'
  + 'box-sizing:border-box;display:flex;flex-direction:column;overflow:hidden;'
  + `background:var(--float-bg);border:1px solid var(--line);border-radius:9px;box-shadow:0 4px 16px var(--shadow-soft);font:400 11.5px ${SANS};color:var(--text)`;
export const LAYER_PANEL_HEAD = `flex:none;display:flex;align-items:center;gap:7px;padding:7px 10px;cursor:pointer;user-select:none;font:600 11.5px ${SANS}`;
export const LAYER_PANEL_BODY = 'flex:1 1 auto;min-height:0;display:flex;flex-direction:column;border-top:1px solid var(--line-soft)';
/* The row of pills over the list (presets on the board, the side on the Gerbers). */
export const LAYER_PILLS = `flex:none;margin:8px 10px 0;${SEGMENTED}`;
export const LAYER_PILL = `flex:1 1 auto;padding:3px 6px;text-align:center;border-radius:4px;font:500 11px ${SANS};color:var(--text-soft);cursor:pointer;user-select:none`;
export const LAYER_LIST = 'flex:1 1 auto;min-height:0;overflow:auto;padding:2px 0 6px';
/* A tree row's height, gap and padding (`rowStyle` in HammerolaViewer.jsx), the
   width of the card. */
export const layerRow = (active) => 'display:flex;align-items:center;gap:2px;height:24px;padding:0 6px 0 3px;'
  + (active ? 'background:var(--accent-bg);color:var(--accent-text)' : '');
export const LAYER_NAME = `${FILL};min-width:0;display:flex;align-items:center;font:400 12px ${MONO};cursor:pointer;user-select:none`;
