// The header over every build page: the mark, the title, the variants, the
// revision, the status, Files, the token, Comments and the theme — one
// menu on a narrow window. BuildPage.jsx draws it over the model's page
// (HammerolaViewer.jsx) or the documents page (DocShell.jsx); it belongs to
// neither. It reads the page at render (`parts()`, the page's `headerParts()`),
// and a page that changed has BuildPage draw it again (`onHeader`). Its own
// state is its menus, the variants and the width; the rest are
// BuildPage's props. A toggle here shuts the page's menus (`shutPage`, the
// page's `closeMenus()`); the page shuts these through `shut()`
// (`shutHeader`); a click on the header that nothing stopped shuts both, and
// Escape these (`onKey`). `headerView` is the values, pure.

import React from 'react';

import { READ_ONLY } from './access.js';
import { brandName } from './brand.js';
import { filesOn } from './features.js';
import { COMMENT_ICON, commentsButton } from './comments.jsx';
import { headMenu, headRow } from './headmenu.jsx';
import { PAGE, isPointerPage, loadVariants, logout, pageVariant } from './hub.js';
import {
  ACCENT_BTN, HEADER_BAR, HEADER_RULE, LOCKED, ON_ACCENT, RELATIVE, TITLE, WORDMARK, btn, popover,
} from './panelstyle.js';
import { Pencil, RENAME_HOST } from './rename.jsx';
import { revisionView } from './revisionview.js';
import { revisionHead, revisionPicker, revisionRow } from './revisions.jsx';
import { clearSessionCookie, clearToken, writeToken } from './store.js';
import { css, Mark, MONO, NARROW, SANS } from './style.jsx';
import { VariantSwitch, variantChoices } from './variants.jsx';

// The icons drawn twice: on the buttons of a wide header and on the rows of the
// header's menu on a narrow one (headmenu.jsx).
const FOLDER_ICON = (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M1.8 4.2a1 1 0 0 1 1-1h3.4l1.5 1.6h5.5a1 1 0 0 1 1 1v6.9a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1z" /></svg>
);
const LOCK_ICON = (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="2.5" y="7" width="11" height="7" rx="1.5" /><path d="M5 7V4.8a3 3 0 0 1 6 0V7" /></svg>
);
const KEY_ICON = (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="5.5" cy="10.5" r="2.7" /><path d="M7.4 8.6L13.5 2.5M11 5l1.8 1.8" /></svg>
);
const MOON_ICON = (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M13.4 9.9A5.9 5.9 0 0 1 6.1 2.6 5.9 5.9 0 1 0 13.4 9.9z" /></svg>
);
const SUN_ICON = (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="8" cy="8" r="3.1" /><path d="M8 1.2v1.7M8 13.1v1.7M1.2 8h1.7M13.1 8h1.7M3.2 3.2l1.2 1.2M11.6 11.6l1.2 1.2M12.8 3.2l-1.2 1.2M4.4 11.6l-1.2 1.2" /></svg>
);

/** The header's menus, all shut. */
export const SHUT = { variantsOpen: false, headMenu: false, tokenPop: false, revOpen: false };

// THE TWO STEPS THE WIDE ROW TAKES BEFORE IT FOLDS INTO ITS MENU (`NARROW`), as
// the queries the header asks the window, read through `matchMedia` for the
// reasons style.jsx gives for `NARROW`. Step 1 lets go of the wordmark, the
// subtitle, the status chip and the variant switch's caption; step 2 draws
// Files, Access and the token as icons and the revision without its date.
// Each is the width at which the step before leaves the title under ~160px,
// measured on the widest real row: a project of several variants, signed in
// with write rights (Files, Access, the token, Comments and the theme drawn):
//   * whole, the row takes 1123px besides the title: 1123 + 160 = 1283;
//   * step 1 saves 226px (the wordmark 83, the chip 93, the caption 50), so
//     897px besides the title: 897 + 160 = 1057;
//   * step 2 saves 258px (the three labels 144, the date 114): 639px, which
//     leaves the title 82px at 721.
const COMPACT = ['(max-width: 1280px)', '(max-width: 1060px)'];

/** How many of the steps (`COMPACT`) the window is past: 0, 1 or 2. */
const compactStep = () => (window.matchMedia
  ? COMPACT.filter((query) => window.matchMedia(query).matches).length : 0);

/**
 * The header's values. `s` is its state (`Header`: its menus, `narrow` and
 * `step`, the steps of `COMPACT` the window is past), `p` what it is drawn from:
 * `meta`, `token`, `readOnly`, `theme` and `builds` (BuildPage's) and `parts`
 * (the page's `headerParts()`).
 * `act` holds its doors: `stop`, `setState`, `shutPage`, `onToken(token)`,
 * `onTheme(theme)`, `onRename(subject)`, `onFiles()`, `onAccess()`.
 */
export function headerView(s, p, act) {
  const { meta, token, readOnly, theme, parts } = p;
  const { stop, setState, shutPage, onToken, onTheme, onRename, onFiles, onAccess } = act;
  const viewer = !token;
  const narrow = !!s.narrow;
  // The steps are the wide row's: on a narrow window it is folded into its
  // menu instead, whose rows say everything whole.
  const step = narrow ? 0 : (s.step || 0);
  const variant = pageVariant(PAGE, meta);
  const toast = (said) => parts.toast(said);

  // A toggle of one of the header's cards: it shuts the others here and the
  // page's menus, and stops its click, which would shut it again.
  const toggle = (key, extra) => stop(() => {
    setState({ ...SHUT, [key]: !s[key], ...extra });
    shutPage();
  });
  // A row of the narrow menu that calls the page: the page's handler stops its
  // click, so the menu is put down here.
  const andShut = (fn) => (event) => {
    fn(event);
    setState({ headMenu: false });
  };

  // What the chip says of the build on screen. A revision is pinned whoever
  // draws it; a pointer is `up to date` only under a page that watches for a
  // newer build (`parts.watching`, the model page's poll), and under one that
  // does not there is no chip and the dot is neutral. `building` and `failed`
  // need a job id the page does not have: nothing tells a build page which job
  // produced it.
  const calm = 'color:var(--text-soft);background:transparent;border:1px solid transparent';
  const status = parts.pending
    ? { text: 'new build ready', style: 'color:var(--accent-text);background:var(--accent-bg);border:1px solid var(--accent-line)', dot: 'var(--accent)' }
    : !isPointerPage() ? { text: 'pinned build', style: calm, dot: 'var(--ok)' }
      : parts.watching ? { text: 'up to date', style: calm, dot: 'var(--ok)' }
        : { text: '', style: calm, dot: 'var(--text-faint)' };

  // The rename window over the page (rename.jsx), opened by the pencil beside
  // the title and on a variant's row: with the token only, since the hub takes
  // a rename only with it. The pencil stops its click, so the menus shut here.
  const askRename = viewer ? null : (subject) => {
    setState(SHUT);
    shutPage();
    onRename(subject);
  };
  const title = (meta && (meta.title || meta.project)) || '';
  const subtitle = parts.subtitle || '';

  // The revision picker's rows (revisionview.js), from `builds.json`, by the
  // page's doors for a revision (`parts.revisions`). The fallback names what
  // builds.json carries; tests/test_ui_source.py reads it against src/render.py.
  const info = p.builds || { has_dev: false, latest: null, builds: [] };
  const rev = parts.revisions || {};
  const cmp = rev.cmp || [];
  const { revRows, revEmpty } = revisionView({ cmp, tagsOnly: !!s.tagsOnly }, info, {
    stop, commitOf: rev.commitOf, toggleCmp: rev.toggleCmp, pick: rev.pick, href: rev.href,
    readOnly,
    toggleTags: () => setState({ tagsOnly: !s.tagsOnly }),
    share: rev.share && ((id) => {
      setState(SHUT);
      rev.share(id);
    }),
  });

  const comments = parts.comments || null;
  const tokenLabel = viewer || readOnly ? 'View only' : 'Editing on';

  return {
    // Wide, one row of 50px that never wraps: the title is the part that gives
    // way (`titleColStyle`), and before it gets too short the row lets go of
    // its other parts a step at a time (`COMPACT`), so nothing is pushed past a
    // root that is `overflow:hidden` and would cut it off silently. Narrow, the
    // controls are rows of the header's menu (`headFolded`) and the row may
    // still break its line under a long variant beside the title, so it wraps
    // and grows from `min-height`.
    headerStyle: (narrow ? 'min-height:50px;flex-wrap:wrap;' : 'height:50px;')
      + 'flex:none;display:flex;align-items:center;gap:6px 12px;padding:0 16px;'
      + `${HEADER_BAR};position:relative;z-index:30`,

    // WHAT THE HEADER LETS GO OF FROM STEP 1 AND ON A NARROW WINDOW, each said
    // elsewhere: the wordmark beside a mark that stays and links home; the
    // subtitle, a description of the build and not a control; the status chip,
    // whose dot is on the revision's button and its row of the menu, while a
    // newer build announces itself with the banner over the model. From step 1
    // only (a narrow window keeps it): the variant switch's caption, its menu
    // headed VARIANTS.
    showWordmark: !narrow && step < 1,
    showSubtitle: !narrow && step < 1 && !!subtitle,
    showStatus: !narrow && step < 1 && !!status.text,
    variantCaption: step < 1,
    // From step 2 Files, Access and the token are their icons, each named by
    // its tooltip (Access's names it at every width).
    iconsOnly: step >= 2,

    title,
    renameTitle: askRename && (() => askRename({ kind: 'project', variant, name: title })),
    // The title column is the part of the row that gives way: `min-width:0`
    // and a basis of 0, so it shrinks to whatever the rest leaves and its
    // ellipsis fires rather than the row overflowing. Wide, it grows no further
    // than `max-content`, and the controls take the rest (`controlsStyle`).
    // Narrow, it takes the room the mark, the variants and the menu's button
    // leave.
    titleColStyle: 'display:flex;flex-direction:column;gap:1px;min-width:0;flex:1 1 0'
      + (narrow ? '' : ';max-width:max-content'),
    subtitle,
    // Files, Access, the token, Comments and the theme, one group pushed to
    // the right edge that does not shrink. Narrow, the buttons are rows of the
    // menu and the group holds only the sheets, so it lays nothing out.
    controlsStyle: narrow ? 'display:contents'
      : 'display:flex;align-items:center;gap:12px;margin-left:auto;flex:none',

    // The variants beside the title (variants.jsx), for every reader the page
    // opens for: the list needs no token. Null, and nothing drawn, on a project of one variant.
    variantChoices: variantChoices(s.variants, PAGE.pid, variant),
    variantRename: askRename && ((row) => askRename({ kind: 'variant', variant: row.key, name: row.label })),
    variantsOpen: !!s.variantsOpen,
    variantsToggle: toggle('variantsOpen'),
    narrowMenus: narrow,

    // The menu on a narrow window (headmenu.jsx): the revision, Files, the
    // token, the page's own rows (Parts on the model's page), Comments and the
    // theme, in that order. A row that opens something calls the toggle the wide
    // header calls for it, and those toggles put the menu down; the theme's row
    // opens nothing and lets its click reach the header's, which shuts it.
    headFolded: narrow,
    headMenuOpen: !!s.headMenu,
    headMenuToggle: toggle('headMenu'),
    // The revision picker's button, its row of the menu and its card
    // (revisions.jsx), the button's dot in the status's colour, and its date
    // left off from step 2.
    ...revisionHead({
      narrow, viewer, open: s.revOpen, built: meta && meta.built, dot: status.dot,
      dated: step < 2, onToggle: toggle('revOpen'),
    }),
    revRows,
    revEmpty,
    cmpLabel: rev.cmpLabel || '',
    compareBtnStyle: `padding:7px 14px;border-radius:6px;font:600 12px ${SANS};cursor:pointer;`
      + (cmp.length === 2 ? ON_ACCENT : 'background:var(--sunken-bg);color:var(--text-faint);pointer-events:none'),
    startCompare: rev.startCompare && stop(() => rev.startCompare()),
    // The wrapper the token hangs its card off. Wide, it holds the button and
    // the card; narrow, the button is a row of the menu and the card a sheet
    // along the bottom edge (`popover`).
    headWrapStyle: narrow ? 'display:contents' : RELATIVE,
    tokenRowStyle: headRow(!viewer),
    headRowStyle: headRow(false),

    statusChipStyle: `display:flex;align-items:center;gap:7px;padding:6px 11px;border-radius:6px;font:500 11.5px ${SANS};` + status.style,
    statusText: status.text,

    // -- Files: the code of the revision, which the hub hands to the token
    // alone (SPEC 7.8), so without one there is no button, and only on a hub
    // that offers it (ENABLE_FILES). It opens the Files window over the page
    // (files.jsx), which BuildPage draws (`onFiles`).
    filesShown: !viewer && filesOn(),
    filesTitle: step >= 2 ? 'Files' : '',
    openFiles: stop(() => {
      setState(SHUT);
      shutPage();
      onFiles();
    }),
    filesBtnStyle: btn(false) + ';border:1px solid var(--line);background:var(--card-bg)',

    // -- Access: who may clone and push this project (accesswindow.jsx). For
    // `write` and the admin; a `read` account has it grey, in place, with the
    // reason in its tooltip.
    accessShown: !viewer,
    accessTitle: readOnly ? READ_ONLY : 'Who has access to this project',
    openAccess: readOnly ? undefined : stop(() => {
      setState(SHUT);
      shutPage();
      onAccess();
    }),
    accessBtnStyle: btn(false, false, false, readOnly) + ';border:1px solid var(--line);background:var(--card-bg)',
    accessRowStyle: headRow(false) + (readOnly ? `;${LOCKED}` : ''),

    // -- the token: the whole customer/viewer split, in one control. Save and
    // Remove write it here; BuildPage hands it down to the header and the page.
    viewer,
    tokenToggle: toggle('tokenPop', { tokenDraft: '' }),
    tokenBtnStyle: btn(false) + ';border:1px solid ' + (viewer ? 'var(--line);background:var(--card-bg)' : 'var(--accent-line);background:var(--accent-bg);color:var(--accent-text)'),
    tokenLabel,
    tokenTitle: step >= 2 ? tokenLabel : '',
    readOnly,
    // What the token opens is the page's to say: each page opens different things.
    tokenHint: parts.tokenHint || '',
    tokenPopStyle: popover({
      narrow, anchor: 'right:0;top:40px', width: '320px', radius: '10px',
      pad: '13px 14px', z: 40, open: s.tokenPop }),
    tokenDraft: s.tokenDraft,
    tokenType: (e) => setState({ tokenDraft: e.target.value }),
    tokenSave: stop(() => {
      const value = s.tokenDraft.trim();
      if (!value) { toast('Paste the token first'); return; }
      writeToken(value);
      setState({ tokenPop: false, tokenDraft: '' });
      onToken(value);
      toast('Editing is on in this browser');
    }),
    // The revision list's card goes with the token, and so does Files: without
    // one the revision's button is a label and Files is not drawn.
    tokenClear: stop(() => {
      // The hub forgets the sign-in when the token was one; the browser forgets
      // it and the cookie whether that call gets through or not.
      logout(token).catch((error) => console.warn('logout', error));
      clearSessionCookie();
      clearToken();
      setState({ tokenPop: false, tokenDraft: '', revOpen: false });
      onToken(null);
      toast('Token removed — back to viewing');
    }),

    // The page's comment values (`railView` in comments.jsx): the button wide,
    // a row of the menu narrow, for a reader with the token.
    comments,
    commentsRow: comments && andShut(comments.railToggle),
    // The page's own rows of the narrow menu: `{key, icon, label, style, onClick}`.
    menuRows: (parts.menuRows || []).map((row) => ({ ...row, onClick: andShut(row.onClick) })),

    // -- the theme, beside the comments: it changes the whole page, and the
    // floating strip is not drawn on a phone, where a reader most likely wants
    // the dark one. Drawn for every reader. No `stop()`: it opens nothing, so
    // its click reaching the header's shuts a menu left open — the header's
    // menu, when the click is on its row. The button is the icon of the mode in
    // force; the tooltip says it in words and the one it switches to.
    themeDark: theme === 'dark',
    themeLabel: theme === 'dark' ? 'Dark' : 'Light',
    themeTitle: theme === 'dark'
      ? 'the whole interface is dark — click for light'
      : 'the whole interface is light — click for dark',
    themeBtnStyle: btn(false) + ';border:1px solid var(--line);background:var(--card-bg)',
    toggleTheme: () => onTheme(theme === 'dark' ? 'light' : 'dark'),
  };
}

/**
 * The header. Props: `meta`, `token`, `theme` and `builds` (BuildPage's);
 * `parts()`, the page's `headerParts()`; `onToken(token)` and `onTheme(theme)`,
 * the token and the theme taken; `onRename(subject)`, the rename window opened;
 * `onFiles()`, the Files window opened; `onAccess()`, the Access window opened;
 * `readOnly`, an account that may not write; `shutPage()`, the page's menus shut.
 * Nothing is drawn before a build.
 */
export default class Header extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      ...SHUT,
      // `variants.json` once it comes (`loadVariants` in hub.js), the token's
      // draft, whether the window is narrow and how many steps of `COMPACT`
      // it is past, both read before the first paint; whether the revision
      // picker shows its tags alone, for this page only.
      variants: null, tokenDraft: '',
      tagsOnly: false,
      narrow: !!(window.matchMedia && window.matchMedia(NARROW).matches),
      step: compactStep(),
    };
    this.mq = null;
    this.steps = [];
    this.gone = false;
    // Widening puts the menu down: the wide header draws none, and a flag left
    // up would bring it back open on the next crossing into narrow.
    this.onNarrow = (event) => this.setState(event.matches ? { narrow: true } : { narrow: false, headMenu: false });
    // Read off the window whole rather than off the one query that changed: a
    // resize across both steps changes both.
    this.onStep = () => this.setState({ step: compactStep() });
    this.onClick = () => {
      this.shut();
      this.props.shutPage();
    };
    // Escape shuts the header's menus over either page, and is taken when it
    // shut one; the page's own layers are the page's.
    this.onKey = (event) => {
      if (event.key === 'Escape' && this.shut()) event.preventDefault();
    };
  }

  componentDidMount() {
    this.mq = window.matchMedia ? window.matchMedia(NARROW) : null;
    if (this.mq) this.mq.addEventListener('change', this.onNarrow);
    this.steps = window.matchMedia ? COMPACT.map((query) => window.matchMedia(query)) : [];
    this.steps.forEach((mq) => mq.addEventListener('change', this.onStep));
    // In the capture phase: a KiCad design under the page listens on the
    // window too and puts its selection out on an Escape nobody took
    // (KicadView.jsx).
    window.addEventListener('keydown', this.onKey, true);
    // The switcher's list, with no token: every reader the page opens for
    // switches variants.
    loadVariants(PAGE.pid).then((variants) => {
      if (!this.gone) this.setState({ variants });
    });
  }

  componentWillUnmount() {
    if (this.mq) this.mq.removeEventListener('change', this.onNarrow);
    this.steps.forEach((mq) => mq.removeEventListener('change', this.onStep));
    window.removeEventListener('keydown', this.onKey, true);
    this.gone = true;
  }

  /** Shut every menu of the header. -> whether one was open. */
  shut() {
    const open = Object.keys(SHUT).some((key) => this.state[key]);
    if (open) this.setState(SHUT);
    return open;
  }

  /** The values the header is drawn from (`headerView`). */
  view() {
    const { meta, token, readOnly, theme, builds } = this.props;
    return headerView(this.state, {
      meta, token, readOnly, theme, builds, parts: this.props.parts(),
    }, {
      stop: (fn) => (e) => { e.stopPropagation(); fn(e); },
      setState: (patch) => this.setState(patch),
      shutPage: () => this.props.shutPage(),
      onToken: (value) => this.props.onToken(value),
      onTheme: (value) => this.props.onTheme(value),
      onRename: (subject) => this.props.onRename(subject),
      onFiles: () => this.props.onFiles(),
      onAccess: () => this.props.onAccess(),
    });
  }

  render() {
    if (!this.props.meta) return null;
    const v = this.view();
    return (
      <div onClick={this.onClick} style={css('flex:none')}>
        <div style={css(v.headerStyle)}>
          <a href="/" title="all projects" style={css('display:flex;align-items:center;gap:8px;text-decoration:none;color:inherit')}>
            <Mark />
            {v.showWordmark && <span style={css(WORDMARK)}>{brandName()}</span>}
          </a>
          <div style={css(HEADER_RULE)} />
          <div style={css(v.titleColStyle)}>
            <div className={v.renameTitle ? RENAME_HOST : undefined}
                 style={css('display:flex;align-items:center;gap:2px;min-width:0')}>
              <div style={css(`${TITLE};min-width:0`)}>{v.title}</div>
              {v.renameTitle && <Pencil title="Rename project" onClick={v.renameTitle} />}
            </div>
            {v.showSubtitle && <div style={css(`font:400 10.5px ${MONO};color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis`)}>{v.subtitle}</div>}
          </div>
          <VariantSwitch choices={v.variantChoices} open={v.variantsOpen} caption={v.variantCaption}
                         onToggle={v.variantsToggle} narrow={v.narrowMenus} onRename={v.variantRename} />

          {/* The revision and the token: each a button with its card on a
              wide window; on a narrow one the button is a row of the menu below
              and the card a sheet. Files opens a window of its own. */}
          {revisionPicker(v)}

          {v.showStatus && <div style={css(v.statusChipStyle)}>{v.statusText}</div>}

          <div style={css(v.controlsStyle)}>
            {v.filesShown && !v.headFolded && (
              <div onClick={v.openFiles} title={v.filesTitle} style={css(v.filesBtnStyle)}>
                {FOLDER_ICON}
                {!v.iconsOnly && 'Files'}
              </div>
            )}

            {v.accessShown && !v.headFolded && (
              <div onClick={v.openAccess} title={v.accessTitle} style={css(v.accessBtnStyle)}>
                {KEY_ICON}
                {!v.iconsOnly && 'Access'}
              </div>
            )}

            {/* access: the token is what turns a viewer into the customer */}
            <div style={css(v.headWrapStyle)}>
              {!v.headFolded && (
                <div onClick={v.tokenToggle} title={v.tokenTitle} style={css(v.tokenBtnStyle)}>
                  {LOCK_ICON}
                  {!v.iconsOnly && v.tokenLabel}
                </div>
              )}
              <div onClick={(e) => e.stopPropagation()} style={css(v.tokenPopStyle)}>
                <div style={css(`font:600 12.5px ${SANS};margin-bottom:4px`)}>
                  {v.viewer ? 'Enter your token' : v.readOnly ? 'View only' : 'Editing is on'}
                </div>
                <div style={css(`font:400 11.5px/1.6 ${SANS};color:var(--text-soft);margin-bottom:9px`)}>
                  {v.viewer
                    ? v.tokenHint
                    : (v.readOnly ? 'This account may look at the project and clone it, not change it. ' : '')
                      + 'The token is stored in this browser, for the whole site. Remove it to go back to viewing.'}
                </div>
                {v.viewer ? (
                  <>
                    <div style={css(`font:400 11.5px/1.6 ${SANS};color:var(--text-soft);margin-bottom:9px`)}>
                      <a href="/" style={css('color:var(--accent-text)')}>Sign in on the hub&apos;s main page</a>
                      {' '}to open closed projects by a link; a pasted token does not.
                    </div>
                    <input type="password" value={v.tokenDraft} onChange={v.tokenType}
                           placeholder="paste the token"
                           style={css(`width:100%;box-sizing:border-box;border:1px solid var(--line);border-radius:6px;outline:none;padding:8px 10px;font:400 12px ${MONO};background:var(--card-bg)`)} />
                    <div style={css('display:flex;justify-content:flex-end;margin-top:9px')}>
                      <span onClick={v.tokenSave} style={css(ACCENT_BTN)}>Save</span>
                    </div>
                  </>
                ) : (
                  <div style={css('display:flex;justify-content:flex-end')}>
                    <span onClick={v.tokenClear} style={css(`padding:6px 14px;border:1px solid var(--line);border-radius:6px;font:600 11.5px ${SANS};cursor:pointer;color:var(--danger);background:var(--card-bg)`)}>Remove token</span>
                  </div>
                )}
              </div>
            </div>

            {!v.headFolded && v.comments && commentsButton(v.comments)}

            {/* Light or dark for the whole page, right after the comments, for
                every reader: the one control in the row that belongs to the
                person rather than to what they are allowed to do. */}
            {!v.headFolded && (
              <div onClick={v.toggleTheme} title={v.themeTitle} style={css(v.themeBtnStyle)}>
                {v.themeDark ? MOON_ICON : SUN_ICON}
              </div>
            )}
          </div>

          {v.headFolded && headMenu(v.headMenuOpen, v.headMenuToggle, (
            <>
              {revisionRow(v)}
              {v.filesShown && (
                <div onClick={v.openFiles} style={css(v.headRowStyle)}>
                  {FOLDER_ICON}
                  Files
                </div>
              )}
              {v.accessShown && (
                <div onClick={v.openAccess} title={v.accessTitle} style={css(v.accessRowStyle)}>
                  {KEY_ICON}
                  Access
                </div>
              )}
              <div onClick={v.tokenToggle} style={css(v.tokenRowStyle)}>
                {LOCK_ICON}
                {v.tokenLabel}
              </div>
              {v.menuRows.map((row) => (
                <div key={row.key} onClick={row.onClick} style={css(row.style)}>
                  {row.icon}
                  {row.label}
                </div>
              ))}
              {v.comments && !v.viewer && (
                <div onClick={v.commentsRow} style={css(v.headRowStyle)}>
                  {COMMENT_ICON}
                  Comments
                  <span style={css(v.comments.railCountStyle)}>{v.comments.openCount}</span>
                </div>
              )}
              <div onClick={v.toggleTheme} title={v.themeTitle} style={css(v.headRowStyle)}>
                {v.themeDark ? MOON_ICON : SUN_ICON}
                {v.themeLabel}
              </div>
            </>
          ))}
        </div>
      </div>
    );
  }
}
