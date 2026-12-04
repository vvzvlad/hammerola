// The build page's root, which `ui/src/main.jsx` mounts at `hmr_root` with the
// build's meta.json: the header (Header.jsx) and under it the page the build
// has — the model's (HammerolaViewer.jsx), or for `"kind": "documents"` the
// one of a build with no model (DocShell.jsx). It holds what belongs to
// neither and hands it down as props: the build on screen (`meta`, which the
// model's page reports through `onBuild` on its load and a swap in place),
// the token the header's Save and Remove write, the theme its toggle sets and
// the variant's `builds.json`, read with the token; and it draws the rename
// window a pencil opens and the Files window the header's Files opens
// (files.jsx), the latter with the token only. It keeps the Files window's
// change set (`set`, changeset.js), so that closing the window keeps it, runs
// its Commit (`commitSet`) and warns before the page is left with it unsent.
// The page tells the header it changed (`onHeader`); each shuts the other's
// menus (`shutHeader`, `shutPage`). The bottom bar's Split (the page's `split`
// and `onSplit`) divides the area under the header in two: `pane` is the `src`
// of a frame beside the page, which holds the same build page without the
// header (`inPane`), so each half has its own view, and the frame's address
// goes into this page's `split=` (address.js). The bar between the halves is
// dragged to share the width otherwise (`onDividerDown`). The frame's own Split
// asks this page to shut it (`hmrUnsplit`).

import React from 'react';

import { AccessContext, accessOf } from './access.js';
import { AccessWindow } from './accesswindow.jsx';
import { navigate, PANE_NAME, paneHost, parse, respell, subscribe, unsubscribe } from './address.js';
import { isEmpty } from './changeset.js';
import DocShell, { DOCUMENTS_KIND } from './DocShell.jsx';
import { commitSet, FilesWindow, QUEUED } from './files.jsx';
import { baseUrl, filesId, sourceUrl } from './filesview.js';
import HammerolaViewer from './HammerolaViewer.jsx';
import Header from './Header.jsx';
import { buildKey, loadBuilds, PAGE, pageVariant } from './hub.js';
import { RENAME_CSS, renamedAddress, RenameWindow, saveRename } from './rename.jsx';
import { readTheme, readToken, writeTheme } from './store.js';
import { css, FONTS, PAGE_BG, PAGE_FG, SANS } from './style.jsx';

// position:fixed, because this is the WHOLE page: build.html carries nothing
// but the div this mounts into.
const ROOT = `position:fixed;inset:0;display:flex;flex-direction:column;background:${PAGE_BG};color:${PAGE_FG};`
  + `font-family:${SANS};font-size:13px;overflow:hidden;z-index:5`;
// Under the header, the box the page fills.
const BODY = 'position:relative;flex:1;min-height:0;display:flex';
// The page's half of the body, and the frame's; each grows by its share of the
// width (`share`, `flexOf`).
const PAGE_HALF = 'position:relative;min-width:0';
const PANE_FRAME = `min-width:0;border:0;background:${PAGE_BG}`;
// The bar between the halves, which the reader drags to move it. A bar rather
// than a hairline, in an ink rather than a line colour: `--line-strong` is the
// grey of the schematic's sheet overview and vanishes against it, and a white
// 3D view beside a white sheet leaves any 1px line unseen. Its grip reaches past
// it on both sides: four pixels are too narrow to catch.
const DIVIDER = 'position:relative;flex:0 0 4px;background:var(--text-faint);cursor:col-resize;touch-action:none';
const DIVIDER_GRIP = 'position:absolute;top:0;bottom:0;left:-4px;right:-4px;z-index:1';
// The narrowest a half is dragged to: its bottom bar shows the view button
// whole at its cap (`viewButtonStyle`, 140px) from about this width, the button
// with "Schematic" (101px) from 380px (measured). A body too narrow for two
// keeps the halves even.
const LEAST_HALF = 420;
const flexOf = (grow) => `${grow} 1 0`;

/** The page. `meta` is the build's meta.json as main.jsx read it, or null
 *  where it did not load (the model's page has the error screen for it). */
export default class BuildPage extends React.Component {
  constructor(props) {
    super(props);
    this.inPane = window.name === PANE_NAME;
    const at = parse();
    // `pane` is the frame's `src`, null with no second view; `paneQuery` the
    // query the frame is on, which it reports as it moves, and which the frame's
    // `src` does not follow (the frame would reload).
    this.paneQuery = at.split;
    // `set` is the Files window's change set, null for none; `commit` how its
    // Commit is going or how it ended (`commit` in files.jsx).
    // `share` is the page's share of the width beside the frame.
    this.state = {
      pane: !this.inPane && at.split !== null ? at.path + at.split : null, share: 0.5,
      meta: props.meta, token: readToken(), theme: readTheme(), builds: null, rename: null,
      files: false, set: null, commit: null,
      // The role `builds.json` named for the token, and whether it said there
      // is none (`accessOf`); `access` is the Access window.
      role: null, roleless: false, access: false,
    };
    this.header = React.createRef();
    this.page = React.createRef();
    this.filesWindow = React.createRef();
    this.paneFrame = React.createRef();
    this.body = React.createRef();
    this.pageHalf = React.createRef();
    this.gone = false;
    // The bar between the halves being dragged: the body's box and the share
    // so far. The halves follow the pointer on their elements, so the page does
    // not redraw on every move, and the share goes into the state on release.
    // The frame takes no pointer meanwhile, or the moves over it would go to
    // the frame's document rather than to the bar. A mouse drags with its left
    // button only: the right one opens the browser's menu, which takes the
    // release.
    this.drag = null;
    this.onDividerDown = (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      this.drag = { box: this.body.current.getBoundingClientRect(), share: this.state.share };
      this.paneFrame.current.style.pointerEvents = 'none';
    };
    this.onDividerMove = (event) => {
      if (!this.drag) return;
      const { box } = this.drag;
      const least = Math.min(0.5, LEAST_HALF / box.width);
      const share = Math.min(1 - least, Math.max(least, (event.clientX - box.left) / box.width));
      this.drag.share = share;
      this.pageHalf.current.style.flex = flexOf(share);
      this.paneFrame.current.style.flex = flexOf(1 - share);
    };
    this.onDividerUp = () => {
      if (!this.drag) return;
      const { share } = this.drag;
      this.drag = null;
      this.paneFrame.current.style.pointerEvents = '';
      this.setState({ share });
    };
    // The set as it stands this moment, ahead of the render it asks for:
    // Commit and leaving the page read it right after the window hands up the
    // text typed last.
    this.set = null;
    this.committing = false;
    this.parts = () => (this.page.current ? this.page.current.headerParts() : {});
    this.onBuild = (meta) => this.takeBuild(meta);
    this.onHeader = () => { if (this.header.current) this.header.current.forceUpdate(); };
    this.shutHeader = () => { if (this.header.current) this.header.current.shut(); };
    this.shutPage = () => this.page.current.closeMenus();
    // The list was read under the token, so it goes with it. Every token saved
    // is read again, the same one included: a page drawn roleless under it
    // offers to take a token, and the role has to come back from builds.json.
    this.onToken = (token) => this.setState(token
      ? { token, role: null, roleless: false }
      : { token: null, builds: null, role: null, roleless: false },
    () => { if (token) this.loadBuilds(); });
    this.onTheme = (value) => this.setState({ theme: writeTheme(value) });
    // The second view opens on what this one shows. Replace, never push: the
    // address bar follows the pair without a history entry for each move.
    this.onSplit = () => {
      if (this.state.pane !== null) {
        this.setState({ pane: null });
        navigate(respell(parse(), { split: null }));
        return;
      }
      this.paneQuery = window.location.search || '?';
      this.setState({ pane: parse().path + this.paneQuery });
      navigate(respell(parse(), { split: this.paneQuery }));
    };
    // Back and Forward opening or shutting the second view: only whether it is
    // open follows `split=`; where the frame is stays the frame's.
    this.onPop = (at) => {
      if (at.split !== null && this.state.pane === null) {
        this.paneQuery = at.split;
        this.setState({ pane: at.path + at.split });
      } else if (at.split === null && this.state.pane !== null) {
        this.setState({ pane: null });
      }
    };
    // In the frame: ask the page around it to shut the second view.
    this.onUnsplit = () => paneHost().postMessage({ hmrUnsplit: true }, window.location.origin);
    // The frame's address moves into `split=`; the frame's own settings reach
    // the frame from here (`hmrSettings`), since only this page's header
    // changes them.
    this.onMessage = (event) => {
      if (this.inPane) {
        const settings = event.source === window.parent && event.data && event.data.hmrSettings;
        if (!settings) return;
        if (settings.theme !== this.state.theme) this.onTheme(settings.theme);
        if (settings.token !== this.state.token) this.onToken(settings.token);
        return;
      }
      const frame = this.paneFrame.current;
      if (this.state.pane === null || !frame || event.source !== frame.contentWindow) return;
      if (event.data && event.data.hmrUnsplit) {
        this.onSplit();
        return;
      }
      if (!event.data || typeof event.data.hmrPane !== 'string') return;
      this.paneQuery = event.data.hmrPane || '?';
      navigate(respell(parse(), { split: this.paneQuery }));
    };
    // A rename goes on the branch of the page's variant unless the subject
    // names another (a variant's row).
    this.onRename = (subject) => this.setState({ rename: { variant: pageVariant(PAGE, this.state.meta), ...subject } });
    this.onFiles = () => this.setState({ files: true });
    this.onAccess = () => this.setState({ access: true });
    this.toast = (said) => this.page.current.toast(said);
    // A set emptied by Revert is no set: the window is on the page's revision
    // again, and what the last Commit said is moot.
    this.onSet = (next) => {
      this.set = isEmpty(next) ? null : next;
      this.setState(this.set ? { set: this.set } : { set: null, commit: null });
    };
    this.onCommit = (over) => this.commitSet(over);
    this.onLeave = (event) => {
      if (this.filesWindow.current) this.filesWindow.current.flush();
      if (!this.set || !this.set.entries.length) return;
      event.preventDefault();
      event.returnValue = '';
    };
  }

  componentDidMount() {
    this.loadBuilds();
    // The header drew before the page existed; now it can read it.
    this.onHeader();
    window.addEventListener('beforeunload', this.onLeave);
    window.addEventListener('message', this.onMessage);
    if (!this.inPane) subscribe(this.onPop);
  }

  componentDidUpdate(prev, before) {
    const { token, theme } = this.state;
    // A bar removed mid-drag (Back shut the second view) is never released:
    // its lost capture goes to the document, which React does not hear.
    if (this.state.pane === null) this.drag = null;
    const frame = this.paneFrame.current;
    if (frame && (before.token !== token || before.theme !== theme)) {
      frame.contentWindow.postMessage({ hmrSettings: { theme, token } }, window.location.origin);
    }
  }

  componentWillUnmount() {
    window.removeEventListener('beforeunload', this.onLeave);
    window.removeEventListener('message', this.onMessage);
    unsubscribe(this.onPop);
    this.gone = true;
  }

  /** Commit of the set, with the text typed last, `over` the paths whose
   *  version on the hub it replaces; once built, the page opens the newest
   *  revision of the set's variant. One at a time. */
  async commitSet(over) {
    if (this.committing) return;
    if (this.filesWindow.current) this.filesWindow.current.flush();
    const set = this.set;
    if (!set || !set.entries.length) return;
    this.committing = true;
    const report = (commit) => { if (!this.gone) this.setState({ commit }); };
    report({ busy: true, step: QUEUED });
    let end;
    try {
      end = await commitSet(set, over, { pid: PAGE.pid, token: this.state.token, report, gone: () => this.gone });
    } finally {
      this.committing = false;
    }
    if (!end || this.gone) return;
    if (end.done) {
      // Spent: nothing is left to warn about on the way to the new revision.
      this.set = null;
      this.leave(renamedAddress(PAGE.pid, set.variant));
      return;
    }
    report(end);
  }

  leave(address) {
    window.location.href = address;
  }

  /** The build the model's page loaded or swapped in. Another build than the
   *  one on screen reads its variant's list again: a swap may cross to another
   *  variant, and a newly published revision has to reach the picker. */
  takeBuild(meta) {
    const moved = buildKey(meta) !== buildKey(this.state.meta);
    this.setState({ meta }, () => {
      if (moved) this.loadBuilds();
    });
    // The second view follows this one onto the build. The frame is sent there
    // with `location.replace`: another `src` would add a history entry.
    if (moved && this.state.pane !== null) {
      this.paneFrame.current.contentWindow.location.replace(parse().path + this.paneQuery);
    }
  }

  /** builds.json of the variant on screen, with the token, which it is behind
   *  (`loadBuilds` in hub.js), and the role in it. A failure leaves the picker
   *  as it was, a 404 draws the page as for no token (`accessOf`); an answer
   *  for a variant the page has left by the time it lands is dropped. */
  loadBuilds() {
    const { token, meta } = this.state;
    if (!token) return;
    const variant = pageVariant(PAGE, meta);
    const current = () => !this.gone && token === this.state.token
      && variant === pageVariant(PAGE, this.state.meta);
    loadBuilds(token, variant).then((builds) => {
      if (current()) this.setState({ builds, role: builds.role || null, roleless: false });
    }, (error) => {
      // 404 under a token: an account with no role on this project. The
      // Access window shuts with the role, and does not open again by itself.
      if (error.status === 404 && current()) this.setState({ builds: null, role: null, roleless: true, access: false });
      else console.warn('builds', error);
    });
  }

  render() {
    const { meta, theme, builds, rename, files, set, commit, pane, share, access: accessOpen } = this.state;
    const { token, readOnly } = accessOf(this.state);
    const Page = meta && meta.kind === DOCUMENTS_KIND ? DocShell : HammerolaViewer;
    // A first change starts a set only on the newest revision of a variant —
    // `latest`, or the revision builds.json calls that — never on a draft.
    const variant = pageVariant(PAGE, meta);
    const newest = !!meta && !meta.dev && (PAGE.slot === 'latest' || (!!builds && meta.commit === builds.latest));
    return (
      <AccessContext.Provider value={{ readOnly }}>
        <div style={{ ...css(ROOT), ...FONTS }}>
          <style>{RENAME_CSS}</style>
          {!this.inPane && (
            <Header ref={this.header} meta={meta} token={token} readOnly={readOnly} theme={theme} builds={builds}
                    parts={this.parts} onToken={this.onToken} onTheme={this.onTheme}
                    onRename={this.onRename} onFiles={this.onFiles} onAccess={this.onAccess}
                    shutPage={this.shutPage} />
          )}
          <div ref={this.body} style={css(BODY)}>
            {/* Always the first child, so that opening the second view does not
                remount the page. */}
            <div ref={this.pageHalf} style={{ ...css(PAGE_HALF), flex: flexOf(pane !== null ? share : 1) }}>
              <Page ref={this.page} meta={meta} token={token} readOnly={readOnly} theme={theme} builds={builds}
                    split={this.inPane || pane !== null} onSplit={this.inPane ? this.onUnsplit : this.onSplit}
                    onBuild={this.onBuild} onHeader={this.onHeader} shutHeader={this.shutHeader}
                    onRename={this.onRename} />
            </div>
            {pane !== null && (
              <div style={css(DIVIDER)} onPointerDown={this.onDividerDown} onPointerMove={this.onDividerMove}
                   onPointerUp={this.onDividerUp} onLostPointerCapture={this.onDividerUp}>
                <div style={css(DIVIDER_GRIP)} />
              </div>
            )}
            {pane !== null && (
              <iframe ref={this.paneFrame} name={PANE_NAME} src={pane} title="Second view"
                      style={{ ...css(PANE_FRAME), flex: flexOf(1 - share) }} />
            )}
          </div>
          {rename && (
            <RenameWindow subject={rename}
                          onSave={(name) => saveRename(PAGE.pid, rename, name, token, this.toast)}
                          onClose={() => this.setState({ rename: null })} />
          )}
          {/* Keyed by the build on screen: another build taking its place opens
              the window afresh on that build's files. A set keeps it on the
              set's build, under the key it had when the set started there. */}
          {files && token && (
            <FilesWindow ref={this.filesWindow} key={set ? `${baseUrl(PAGE.pid, set.base)}#${set.base}` : filesId(PAGE, meta)}
                         source={set ? baseUrl(PAGE.pid, set.base) : sourceUrl(PAGE, meta)} token={token} theme={theme}
                         subtitle={[meta.project, set ? set.variant : variant,
                           String((set ? set.base : meta.commit) || '').slice(0, 7)].filter(Boolean).join(' · ')}
                         set={set} commit={commit}
                         start={!readOnly && !set && newest ? { variant, base: meta.commit } : null}
                         notNewest={!readOnly && !set && !newest ? { variant, href: renamedAddress(PAGE.pid, variant) } : null}
                         readOnly={readOnly}
                         onSet={this.onSet} onCommit={this.onCommit}
                         toast={this.toast} onClose={() => this.setState({ files: false })} />
          )}
          {accessOpen && token && (
            <AccessWindow pid={PAGE.pid} token={token} onClose={() => this.setState({ access: false })}
                          onChanged={() => this.loadBuilds()} onGuest={() => this.loadBuilds()} />
          )}
        </div>
      </AccessContext.Provider>
    );
  }
}
