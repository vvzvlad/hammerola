/**
 * HammerolaEntry — the front page: sign in, and the list of projects.
 *
 * Data mapping (the mock's fields onto the hub's real index):
 *   PROJECTS   -> GET /index.json, rewritten by `Store._refresh_index` on every
 *                 publish; `hub.projectCard` is the whole mapping.
 *   preview    -> the first view with a rendered sheet (`index_card`); a build
 *                 with no picture draws a neutral plate.
 *   status     -> the last DRAFT build only: `idle`/`building`/`failed`. The chip
 *                 is drawn for `building` and `failed`; a commit build in flight
 *                 stays invisible (see `projectCard` in hub.js).
 *   rev / hash -> one thing: a revision is named by the digest of its sources
 *                 (SPEC 7.7).
 *   variants   -> the card is the default variant's; one of a project with
 *                 more variants (branches) says `N variants` (`index_card`).
 *   createdAt  -> the OLDEST build the hub still holds, labelled "first built"
 *                 (render.index_card).
 *   folder     -> nothing the hub keeps: the title's parts before its last `/`,
 *                 each `/` one level down (`folderOf`). The list draws a folder
 *                 as one card of the projects in it and below it, and the
 *                 address names the folder open (`?folder=`, address.js).
 *   login      -> a login and a password, answered by `POST /api/v1/login` with a
 *                 browser sign-in, which is kept as the build page's token
 *                 (store.js) and is what the list is fetched with. A one-time
 *                 password asks for the new one in the same form, and a link
 *                 `/#login=..&otp=..` fills the form in (`parseLoginLink`). Where
 *                 the hub takes Google (`google` in `/start`) a link under the
 *                 form goes to `/auth/google`; the hub sends the browser back to
 *                 `/#session=..` or `/#signin=<reason>` (`parseFragment`,
 *                 `signInMessage`).
 *   onSubmit   -> answered by fetching the list with that token: the list IS what
 *                 the token opens, so there is no separate check call.
 *   account    -> the header's menu (`AccountMenu`): the personal token that
 *                 `hammerola login` asks for, a new password, sign out.
 *   closed     -> on any address but `/`: a project page the hub answered with
 *                 this page, 404 (guest view off, no role). Never the list: a
 *                 token with no try yet makes one `/api/v1/me` call, which sets
 *                 the sign-in cookie, and reloads the address; otherwise the
 *                 door says there is no such project, and a sign-in reloads
 *                 the address (`HammerolaEntry.reloadClosed`). Google's callback
 *                 lands on `/` whatever it began on, so `Sign in with Google` on
 *                 a closed address keeps that address in `sessionStorage`
 *                 (`rememberReturnAddress`) and the return goes back to it
 *                 (`returnClosed`).
 *
 * No account, no list: unlike a build, this page enumerates the whole hub, so
 * there is no view-only state. `/index.json` answers 403 without an account
 * (src/app.py, `_serve_index_json`); this component only makes the refusal
 * legible.
 *
 * Both screens carry a block of lines to hand to an agent (`agentBrief`, the
 * client's path from `/start` in src/onboarding.py). The door's copy is drawn
 * only on an empty hub; the list's on every hub. Neither carries a token: the
 * last line says where to find the personal one. Every failure of the `/start`
 * fetch is silence (`loadStart` in hub.js).
 *
 * A card is an `<a>` so middle-click, copy-link and the status bar work;
 * `hub.projectUrl` decides where it points.
 *
 * Styling is inline (`css()` in style.jsx parses a CSS string), except the rules
 * in ENTRY_CSS. Fonts are the system stacks — see style.jsx and
 * tests/test_ui_source.py.
 */

import React from 'react';

import { READ_ONLY, roleWrites } from './access.js';
import { AccountsWindow } from './accountswindow.jsx';
import { brandName, branded } from './brand.js';
import { COPY_LABELS, copyLines } from './copytext.js';
import { format, navigate, parse, respell, subscribe, unsubscribe } from './address.js';
import {
  AccountRefused, changePassword, deleteProject, hubOrigin, issuePersonalToken,
  loadIndex, loadMe, loadStart, logout, projectCard, projectUrl, signIn, stamp,
  Unauthorized,
} from './hub.js';
import {
  ACCENT_MONO, BADGE_SANS, BODY_MONO, BODY_SANS, CARD, DANGER, DIALOG_BTN,
  ELLIPSIS, FAINT_MONO, FILL, HEADER_ROW, HEADER_RULE, HIDDEN, LOCKED, META_MONO,
  META_MONO_ONE_LINE, NAME_SANS, NOTE_BOX, ON_CARD, PILL, ROW, SEGMENTED, STACK,
  SUNKEN, TAB_OFF, TAB_ON, TITLE, WORDMARK,
} from './panelstyle.js';
import {
  PROJECT_SORTS, PROJECT_VIEWS, clearSessionCookie, clearToken, readClosedTried,
  readProjectSort, readProjectView, readToken, rememberReturnAddress, takeReturnAddress,
  writeClosedTried, writeProjectSort,
  writeProjectView, writeToken,
} from './store.js';
import {
  css, FONTS, SANS, MONO, Mark, NARROW, PAGE_BG, PAGE_FG,
} from './style.jsx';

/**
 * The only two rules that cannot be inline styles: `@keyframes` has no inline
 * form, and `html`/`body` are above anything React renders. The page colour is
 * painted by the `html, body` rule in `static/_v/tokens.css`; restating it here
 * would win (this block is injected later at the same specificity) and could
 * drift.
 *
 * Injected as a `<style>` element because `import './x.css'` would emit a second
 * build output that the Makefile, Dockerfile, ci/smoke.py and the page template
 * would all have to name (see ui/vite.config.mjs). The CSP allows inline styles
 * (src/app.py, CSP_HTML).
 *
 * `hmr_spin`, not `spin`: keyframe names are document-global and the document
 * also holds a vendored stylesheet.
 */
const ENTRY_CSS = `
html, body { margin: 0; }
@keyframes hmr_spin { to { transform: rotate(360deg) } }
`;

/* ───────────────────────────────────────────────────────────────────────────
   The backdrop: icospheres whose mesh keeps refining and coarsening.
   ────────────────────────────────────────────────────────────────────────── */

/**
 * Icosphere levels: 0 is the icosahedron, each next one a subdivision.
 *
 * `parents[i] = [a, b]` is the edge vertex `i` is the midpoint of. A vertex is
 * born at `min(a, b)`, where every edge of it is zero-length or lies on an edge
 * of the previous level, so the transition is one mesh unfolding; opacity only
 * says depth.
 *
 * Built on first use: the bundle also serves the build page, which never draws
 * the backdrop and should not subdivide 1280 faces on first paint.
 */
let icoLevels = null;
function levels() {
  if (icoLevels) return icoLevels;
  const t = (1 + Math.sqrt(5)) / 2;
  let verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t],
    [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
    .map((v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; });
  let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4],
    [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const edgesOf = (fs) => {
    const set = new Set();
    fs.forEach((f) => {
      for (let i = 0; i < 3; i += 1) {
        const a = f[i];
        const b = f[(i + 1) % 3];
        set.add(a < b ? `${a},${b}` : `${b},${a}`);
      }
    });
    return Array.from(set).map((s) => s.split(',').map(Number));
  };
  const built = [{ verts, edges: edgesOf(faces), parents: {} }];
  for (let k = 0; k < 3; k += 1) {
    const mid = new Map();
    const parents = {};
    const nv = verts.slice();
    const nf = [];
    const getMid = (a, b) => {
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      if (mid.has(key)) return mid.get(key);
      const va = verts[a];
      const vb = verts[b];
      const m = [(va[0] + vb[0]) / 2, (va[1] + vb[1]) / 2, (va[2] + vb[2]) / 2];
      const l = Math.hypot(m[0], m[1], m[2]);
      const idx = nv.length;
      nv.push([m[0] / l, m[1] / l, m[2] / l]);
      parents[idx] = [a, b];
      mid.set(key, idx);
      return idx;
    };
    faces.forEach((f) => {
      const [a, b, c] = f;
      const ab = getMid(a, b);
      const bc = getMid(b, c);
      const ca = getMid(c, a);
      nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    });
    verts = nv;
    faces = nf;
    built.push({ verts, edges: edgesOf(faces), parents });
  }
  icoLevels = built;
  return icoLevels;
}

/** Where the shapes sit, as fractions of the frame, so the backdrop fits any size. */
const BACKDROP_SHAPES = [
  { cx: 0.80, cy: 0.30, r: 0.34, phase: 0, spin: 0.00016, tilt: 0.45 },
  { cx: 0.13, cy: 0.80, r: 0.26, phase: 7.5, spin: -0.00013, tilt: -0.3 },
  { cx: 0.30, cy: 0.10, r: 0.15, phase: 13, spin: 0.0002, tilt: 0.8 },
];

/**
 * The animated backdrop. Canvas 2D, no dependency, ~2k lines a frame.
 *
 * It stops under `prefers-reduced-motion: reduce` (one frame, read once at
 * mount) and on unmount (signing in swaps this screen for the list). A hidden
 * tab needs nothing: `requestAnimationFrame` does not run there.
 *
 * The ink cannot be a `var()`: a canvas context discards an unparseable colour
 * and keeps the initial black. So the token is set as `color` on the canvas
 * element and read back with `getComputedStyle`, which yields an `rgb(…)` the
 * context parses. That read flushes style, so it is cached and refreshed by a
 * `MutationObserver` on `data-theme` (store.js) instead of per frame.
 * `canvas.width = …` resets the context, so `strokeStyle` and `lineJoin` are
 * assigned every frame.
 *
 * `--text-muted` is the faintest role that still has to be seen; per-edge depth
 * goes into `globalAlpha`, which multiplies whatever the stroke colour is.
 */
export class MeshBackdrop extends React.Component {
  static defaultProps = {
    shapes: BACKDROP_SHAPES, period: 54, color: 'var(--text-muted)',
  };

  componentDidMount() {
    const canvas = this.canvas;
    if (!canvas) return;
    const reduce = window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const smooth = (x) => x * x * (3 - 2 * x);
    const ico = levels();
    const TOP = ico.length - 1;

    // Re-read only when `data-theme` changes. Guarded: without an observer the
    // backdrop keeps the ink the page arrived in.
    let ink = window.getComputedStyle(canvas).color;
    try {
      this.watch = new MutationObserver(() => {
        ink = window.getComputedStyle(canvas).color;
      });
      this.watch.observe(document.documentElement,
        { attributes: true, attributeFilter: ['data-theme'] });
    } catch (error) {
      console.warn('backdrop', error);
    }

    const draw = (now) => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.lineJoin = 'round';
      // The resize above resets the context to its defaults.
      ctx.strokeStyle = ink;

      this.props.shapes.forEach((sp) => {
        // How detailed, as a triangle wave 0..TOP..0 that dwells on whole levels.
        const u = ((now / 1000 + sp.phase) / this.props.period) % 1;
        const tt = TOP * (1 - Math.abs(2 * u - 1));
        const L = Math.min(Math.floor(tt), TOP - 1);
        const f = smooth(Math.min(Math.max(((tt - L) - 0.2) / 0.6, 0), 1));
        const lvl = ico[L + 1];

        const ry = now * sp.spin + sp.phase;
        const rx = sp.tilt + Math.sin(now / 9000 + sp.phase) * 0.15;
        const cy0 = Math.cos(ry);
        const sy0 = Math.sin(ry);
        const cx0 = Math.cos(rx);
        const sx0 = Math.sin(rx);
        const R = Math.min(w, h) * sp.r;
        const CX = sp.cx * w;
        const CY = sp.cy * h;
        const proj = (v) => {
          const x = v[0] * cy0 + v[2] * sy0;
          const z1 = -v[0] * sy0 + v[2] * cy0;
          const y = v[1] * cx0 - z1 * sx0;
          const z = v[1] * sx0 + z1 * cx0;
          return [CX + x * R, CY + y * R, z];
        };

        // The vertex split: a new vertex travels out of an existing one onto the
        // sphere, so nothing has to appear from nowhere.
        const p = lvl.verts.map((v, i) => {
          const par = lvl.parents[i];
          if (!par || f >= 1) return proj(v);
          const s = lvl.verts[Math.min(par[0], par[1])];
          return proj([s[0] + (v[0] - s[0]) * f,
            s[1] + (v[1] - s[1]) * f,
            s[2] + (v[2] - s[2]) * f]);
        });

        lvl.edges.forEach((e) => {
          const a = p[e[0]];
          const b = p[e[1]];
          // A collapsed edge, i.e. a vertex that has not left its parent yet.
          if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) < 0.7) return;
          const depth = (a[2] + b[2]) / 2; // -1 behind .. 1 in front
          ctx.globalAlpha = 0.26 + 0.34 * (depth + 1) / 2;
          ctx.lineWidth = 0.6 + 0.4 * (depth + 1) / 2;
          ctx.beginPath();
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
          ctx.stroke();
        });
      });
      // Restore the context default for whatever draws next.
      ctx.globalAlpha = 1;

      if (!reduce) this.raf = requestAnimationFrame(draw);
    };
    this.raf = requestAnimationFrame(draw);
  }

  componentWillUnmount() {
    cancelAnimationFrame(this.raf);
    // This component unmounts while the page stays open.
    if (this.watch) this.watch.disconnect();
  }

  render() {
    return (
      <canvas
        ref={(el) => { this.canvas = el; }}
        style={css('position:absolute;inset:0;width:100%;height:100%;pointer-events:none;'
          + `color:${this.props.color}`)}
      />
    );
  }
}

/* ───────────────────────────────────────────────────────────────────────────
   The sign-in screen
   ────────────────────────────────────────────────────────────────────────── */

const DESCRIPTION = '3D models built from code. Every link is pinned to a revision '
  + 'and always shows the exact same geometry.';

/**
 * The block both screens offer, as the lines it is made of.
 *
 * Addressed to an agent: imperative and short, because everything about
 * hammerola is in the skill — which this block does not link to but has
 * INSTALLED, because the client never looks at the agent's skills directory by
 * itself (`hammerola/skill.py`) and a line asking for the skill to be installed
 * is a line somebody has to work out how to carry out. The commands do it: the
 * client is one file off this hub, and `hammerola login` writes the whole skill
 * from the hub once the password is accepted.
 *
 * The `Hub:` line is the one only this page can write — the skill names no
 * deployment (`test_the_skill_names_no_deployment`) — and it stands alone
 * because it is the argument to `hammerola login`.
 *
 * The last line says where the token is, and never carries it: it is the
 * personal one from the account menu, which `login` asks for. One function
 * keeps the lines of both screens in one place.
 *
 * Everything addressable is built from the caller's `origin` (`hubOrigin`) and
 * the manifest's path for the client; nothing here names a host.
 */
export function agentBrief({ origin, client }) {
  return [
    `Hub: ${origin}`,
    `Install: mkdir -p ~/.local/bin && curl -fsSL ${origin}${client} `
      + '-o ~/.local/bin/hammerola && chmod +x ~/.local/bin/hammerola',
    `Then: hammerola login ${origin}`,
    'Read the skill, and follow it.',
    'Token: your personal token (account menu → Personal token)',
  ];
}

/**
 * The `name=value` pairs of a fragment, each value decoded on its own with
 * `decodeURIComponent`: `URLSearchParams` would turn a `+` of a login into a
 * space. A value that is not percent-encoded text is no value.
 */
export function parseFragment(hash) {
  const found = {};
  String(hash || '').replace(/^#/, '').split('&').forEach((pair) => {
    const at = pair.indexOf('=');
    if (at < 0) return;
    try {
      found[pair.slice(0, at)] = decodeURIComponent(pair.slice(at + 1));
    } catch (error) {
      // A value that is not percent-encoded text is no value.
    }
  });
  return found;
}

/**
 * What a link `/#login=<login>&otp=<password>` carries, or null. The browser
 * sends no fragment to the hub, so the password is in neither its log nor a
 * proxy's.
 */
export function parseLoginLink(hash) {
  const found = parseFragment(hash);
  return found.login && found.otp ? { login: found.login, otp: found.otp } : null;
}

/**
 * The sentence under the form for the reason the hub put in `/#signin=<reason>`
 * after a Google sign-in that did not end in a session, or '' for a reason this
 * page does not know. `email` and `error` are the other fields of that fragment.
 */
export function signInMessage({ signin, email, error }) {
  switch (signin) {
    case 'expired': return 'Sign-in took too long, try again';
    case 'cancelled': return 'Sign-in was cancelled';
    case 'google-unreachable': return 'The hub could not reach Google';
    case 'google-refused':
      return `Google refused the hub's request (${error || 'unknown'}); check GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET`;
    case 'refused': return "Google's answer did not check out";
    case 'no-account': return `No account for ${email || 'that address'} on this hub. Ask its admin.`;
    case 'other-google-account':
      return "This account is linked to another Google account. Ask the hub's admin to delete and re-create it.";
    default: return '';
  }
}

/**
 * The line a hub shows once its operator has replaced the name or the mark: the
 * product underneath is still hammerola, and the line leads to its repository.
 * Drawn on the front page and the door, not on the build page, whose bottom bar
 * keeps one size on every view.
 */
const poweredBy = () => (
  <a href="https://github.com/vvzvlad/hammerola" target="_blank" rel="noopener noreferrer"
     style={css(`font:400 11px ${SANS};color:var(--text-faint);text-decoration:none`)}>Powered by hammerola</a>
);

/** What the door says over the form on a page address the hub did not open: a
 *  project that is not there and one the reader has no access to read alike. */
export const CLOSED_ADDRESS = 'No such project, or no access to it.';

/** An address of this site kept from before a sign-in, or null for anything
 *  else: the value comes from `sessionStorage`, and `location.replace` must not
 *  be handed another site's address. */
export const sameSiteAddress = (address) => (
  typeof address === 'string' && /^\/(?![/\\])/.test(address) ? address : null);

/**
 * The door: the screen a refusal looks like.
 *
 * It has one state. On `/`, holding a token the hub accepts means being on the
 * list instead, so a signed-in half would be unreachable; signing out lives in
 * the list's header. On a closed address the door is also what a signed-in
 * reader with no access to it sees.
 */
export class HammerolaLogin extends React.Component {
  static defaultProps = {
    description: DESCRIPTION,
    animate: true,
    busy: false,
    error: '',
    // A line over the form that is not a refusal of it: the address asked for
    // is closed (`CLOSED_ADDRESS`).
    notice: '',
    // Called as `Sign in with Google` is followed, before the browser leaves.
    onGoogle: undefined,
    // The hub took the password as a one-time one and wants its own: the form
    // grows the two fields for it. `initialLogin` and `initialPassword` are what
    // a one-time link carried.
    setPassword: false,
    initialLogin: '',
    initialPassword: '',
    // `{origin, skill, client, empty}` once the hub answered its manifest, null
    // until then or if it could not be asked. The block is drawn only where
    // `empty` is true.
    start: null,
  };

  constructor(props) {
    super(props);
    this.state = {
      login: props.initialLogin,
      password: props.initialPassword,
      fresh: '',
      repeat: '',
      mismatch: false,
      missing: false,
      hover: false,
      focus: '',
      copied: '',
    };
  }

  /**
   * A clipboard verdict is about the text that was copied, so it is cleared when
   * the lines change.
   */
  componentDidUpdate(previous) {
    if (previous.start !== this.props.start && this.state.copied) {
      this.setState({ copied: '' });
    }
  }

  submit = () => {
    if (this.props.busy) return;
    const { login, password, fresh, repeat } = this.state;
    if (this.props.setPassword && !fresh && !repeat) {
      this.setState({ missing: true, mismatch: false });
      return;
    }
    if (this.props.setPassword && fresh !== repeat) {
      this.setState({ mismatch: true, missing: false });
      return;
    }
    this.setState({ mismatch: false, missing: false });
    if (this.props.onSubmit) {
      this.props.onSubmit({
        login, password, newPassword: this.props.setPassword ? fresh : '',
      });
    }
  };

  /** One field of the form: recessed at rest, risen on focus, red once refused. */
  field(name, placeholder, { type = 'password', mono = true, autoComplete = 'off' } = {}) {
    const { error } = this.props;
    const focused = this.state.focus === name;
    return (
      <input
        key={name}
        type={type}
        placeholder={placeholder}
        value={this.state[name]}
        autoComplete={autoComplete}
        spellCheck="false"
        onChange={(e) => this.setState({ [name]: e.target.value })}
        onFocus={() => this.setState({ focus: name })}
        onBlur={() => this.setState({ focus: '' })}
        onKeyDown={(e) => { if (e.key === 'Enter') this.submit(); }}
        style={css(`width:100%;box-sizing:border-box;height:38px;padding:0 12px;border-radius:6px;font:500 13px ${mono ? MONO : SANS};color:var(--text);outline:none;`
          + (error ? DANGER
            : focused ? 'border:1px solid var(--accent-line);background:var(--card-bg)'
              : SUNKEN))}
      />
    );
  }

  /**
   * The whole block into the clipboard, in one piece, from the same `agentBrief`
   * call the screen draws, so what is copied matches what is read.
   */
  copy = () => {
    const { start } = this.props;
    if (!start) return Promise.resolve();
    // Clear the previous verdict so a retry does not read as its own result.
    if (this.state.copied) this.setState({ copied: '' });
    // No token: this screen has none. See `agentBrief`.
    return copyLines(agentBrief(start)).then((copied) => this.setState({ copied }));
  };

  /**
   * The block, inside the card under a hairline, so an empty hub reads as one
   * screen with two halves: sign in, or hand this over.
   *
   * Whether to call it is `render`'s decision: "Nothing published here yet" would
   * be false on a hub with projects.
   */
  drawStart(start) {
    return (
      <div style={css('width:100%;margin-top:24px;padding-top:18px;border-top:1px solid var(--line-soft)')}>
        <div style={css(ROW)}>
          <span style={css(NAME_SANS)}>Nothing published here yet</span>
          <span style={css(FILL)} />
          <div
            onClick={this.copy}
            style={css(PILL + BADGE_SANS + ON_CARD)}
          >
            {COPY_LABELS[this.state.copied] || 'Copy'}
          </div>
        </div>
        <div style={css(BODY_SANS)}>
          Hand this to your agent.
        </div>
        <div style={css(NOTE_BOX + SUNKEN + ';' + STACK)}>
          {agentBrief(start).map((line) => (
            <span key={line} style={css(BODY_MONO)}>
              {line}
            </span>
          ))}
        </div>
      </div>
    );
  }

  render() {
    const { description, animate, busy, start, setPassword, notice } = this.props;
    const error = this.props.error
      || (this.state.missing ? 'Enter the new password.' : '')
      || (this.state.mismatch ? 'The two new passwords differ.' : '');
    const title = brandName();
    const s = this.state;
    return (
      <div style={{
        ...css('width:100%;min-height:100vh;position:relative;overflow:hidden;'
          + `background:${PAGE_BG};font-family:${SANS};color:${PAGE_FG};`
          + 'display:flex;flex-direction:column;align-items:center;justify-content:center'),
        ...FONTS,
      }}
      >
        <style>{ENTRY_CSS}</style>
        {animate && <MeshBackdrop />}

        <div style={css('position:relative;width:360px;max-width:calc(100% - 32px);box-sizing:border-box;'
          + CARD
          + 'box-shadow:0 14px 44px var(--shadow);padding:40px 36px 32px;'
          + 'display:flex;flex-direction:column;align-items:center')}
        >
          <Mark size={44} />
          <div style={css(`font:700 22px ${SANS};letter-spacing:-.3px;margin-top:14px`)}>{title}</div>
          <div style={css(`font:400 12.5px/1.55 ${SANS};color:var(--text-muted);text-align:center;margin-top:8px;text-wrap:pretty`)}>
            {description}
          </div>

          <div style={css('width:100%;display:flex;flex-direction:column;gap:10px;margin-top:26px')}>
            <div style={css(notice ? `font:500 12.5px/1.5 ${SANS};color:var(--text);text-align:center` : HIDDEN)}>
              {notice}
            </div>
            {/* THE FIELD IS RECESSED AT REST AND RISES TO THE CARD ON FOCUS, which
                is what the three fills say and the one thing to get right when
                reading them: `--sunken-bg` is a surface set INTO whatever it
                sits in, `--card-bg` is that surface itself. In the light theme
                those are an off-white and a white and the difference is barely a
                tint; in the dark one the same two tokens are what keeps a field
                from being a hole in the card. The error state paints the palette's
                own red tint rather than a third neutral. */}
            {this.field('login', 'Login', { type: 'text', autoComplete: 'username' })}
            {this.field('password', setPassword ? 'One-time password' : 'Password')}
            {setPassword && this.field('fresh', 'New password')}
            {setPassword && this.field('repeat', 'Repeat')}
            <div style={css(error ? `font:400 11px ${SANS};color:var(--danger);margin-top:-4px` : HIDDEN)}>
              {error}
            </div>
            <div
              onClick={this.submit}
              onMouseEnter={() => this.setState({ hover: true })}
              onMouseLeave={() => this.setState({ hover: false })}
              style={css('display:flex;align-items:center;justify-content:center;gap:8px;height:38px;'
                + `border-radius:6px;color:var(--text-on-accent);font:600 13px ${SANS};cursor:pointer;background:`
                // `--accent-muted` is the button waiting: the accent washed
                // toward the ground, readable under white text in either theme.
                + (busy ? 'var(--accent-muted);cursor:default'
                  : s.hover ? 'var(--accent-strong)' : 'var(--accent)'))}
            >
              {busy && (
                // A ring of the button's ink, dimmed with element opacity (the
                // palette has no translucent white).
                <span style={css('width:11px;height:11px;border-radius:50%;opacity:.55;'
                  + 'border:1.6px solid var(--text-on-accent);border-top-color:transparent;'
                  + 'animation:hmr_spin .9s linear infinite')}
                />
              )}
              {busy ? 'Checking…' : (setPassword ? 'Set password and sign in' : 'Sign in')}
            </div>
            <div style={css(`font:400 11px/1.6 ${SANS};color:var(--text-muted);text-align:center`)}>
              {setPassword
                ? 'This password works once: choose your own, at least 8 characters.'
                : 'Kept in this browser. A build somebody linked you to opens '
                  + 'without it only where its project has guest view on; the '
                  + 'list of what is here does not.'}
            </div>
          </div>

          {start && start.google && (
            <a
              href="/auth/google"
              onClick={this.props.onGoogle}
              style={css(`margin-top:14px;font:600 12.5px ${SANS};color:var(--accent);text-decoration:none`)}
            >
              Sign in with Google
            </a>
          )}

          {/* The door's only gate: the paths arrive on every hub, so this
              boolean alone keeps the block off a hub that has projects. */}
          {start && start.empty && this.drawStart(start)}

          <div style={css(`font:400 11px ${MONO};color:var(--text-faint);margin-top:22px`)}>rev-pinned · agent-built</div>
        </div>
        {/* In the column under the card, not pinned to the screen's bottom: on
            a window shorter than the card the card fills the screen, and a
            pinned line would sit on top of it. Relative so it paints above the
            backdrop, as the card does. */}
        {branded() && (
          <div style={css('position:relative;margin:14px 0')}>
            {poweredBy()}
          </div>
        )}
      </div>
    );
  }
}

/* ───────────────────────────────────────────────────────────────────────────
   The project list (brief, block 13)
   ────────────────────────────────────────────────────────────────────────── */

const ts = (v) => (v instanceof Date ? v.getTime() : Date.parse(v) || 0);

/** `18 min ago` / `yesterday` / `Aug 12` — no dependency, no locale guess. */
export function relTime(v) {
  const t = ts(v);
  if (!t) return '—';
  const mins = Math.round((Date.now() - t) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)} h ago`;
  if (mins < 48 * 60) return 'yesterday';
  if (mins < 7 * 24 * 60) return `${Math.round(mins / 1440)} days ago`;
  return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

const monthYear = (v) => (ts(v)
  ? new Date(ts(v)).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
  : '—');

/**
 * The preview plate, and the build's own picture over it when there is one.
 *
 * The picture is fitted whole (`object-fit:contain`), not cropped: the box has a
 * fluid width (`minmax(min(320px,100%),1fr)` in the grid body) at a fixed height,
 * so its ratio moves with the window. The build ships a band-less render for
 * this box (`cadbuild.artifacts.CARD_SUFFIX`); a build without one names only the
 * sheet, which is fitted whole.
 *
 * The plate stays underneath: it fills the margins `contain` leaves, shows while
 * the picture loads, and remains if it never arrives (`onError` hides the img
 * instead of showing a broken-image glyph; it writes the style directly because
 * this is a hook-free function component). With no `src` only the plate is
 * drawn, which reads as "a model" rather than a broken image.
 */
const Preview = ({ radius, src }) => (
  // Two neighbouring neutrals: a shallow gradient reads as a surface, a flat
  // fill as a missing image. `--hover-bg` stays a neighbour of `--sunken-bg` in
  // both themes; `--chip-bg` would read as an edge.
  <div style={css('position:absolute;inset:0;'
    + 'background:linear-gradient(160deg,var(--sunken-bg),var(--hover-bg));'
    + `overflow:hidden;border-radius:${radius || 0}px`)}
  >
    <svg width="100%" height="100%" viewBox="0 0 120 80" preserveAspectRatio="xMidYMid slice" style={css('display:block')}>
      {/* A presentation attribute is a CSS declaration, so `var()` resolves
          against the cascade, as for the mark in style.jsx. */}
      <g stroke="var(--line-strong)" strokeWidth=".7" fill="none">
        <path d="M60 22l22 13v22L60 70 38 57V35z" />
        <path d="M38 35l22 13 22-13M60 48v22" opacity=".7" />
      </g>
    </svg>
    {src && (
      <img
        src={src}
        alt=""
        onError={(e) => { e.currentTarget.style.display = 'none'; }}
        style={css('position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block')}
      />
    )}
  </div>
);

/**
 * A folder's picture: the pictures of its first four projects, two by two,
 * each on its own plate as a card draws it. A folder of fewer leaves the rest
 * of the squares empty. `rows` are the folder's projects in the list's order.
 */
const Mosaic = ({ rows }) => (
  <div style={css('position:absolute;inset:0;display:grid;grid-template:1fr 1fr/1fr 1fr;'
    + 'gap:1px;background:var(--line-soft)')}
  >
    {[0, 1, 2, 3].map((i) => (
      <div key={i} style={css('position:relative;background:var(--sunken-bg)')}>
        {rows[i] && <Preview src={rows[i].card || rows[i].preview} />}
      </div>
    ))}
  </div>
);

/** The mark before a folder's name. */
const FolderGlyph = () => (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4"
    strokeLinejoin="round" style={css('flex:none;color:var(--text-muted)')}
  >
    <path d="M1.8 3.4h4.4l1.6 1.8h6.4v7.4H1.8z" />
  </svg>
);

/** A name with something small before it: a folder's glyph, the header's trail. */
const TIGHT_ROW = 'display:flex;align-items:center;gap:6px;min-width:0';

/**
 * What the newest build of this project is.
 *
 * One identifier: a revision is named by the digest of its sources, cut to seven
 * characters. The `dev` chip says the local slot holds work no commit has
 * published, never what it is (SPEC 7.6); a commit fills the slot with itself,
 * so "slot occupied" would be every card.
 *
 * The status chip appears only for a draft build in flight or failed; `idle`, or
 * a hub that answers no status, gets none.
 *
 * Exported because `texts()` over a view body stops at component elements, so
 * `entry.test.js` calls this directly.
 */
const STATUS_CHIPS = Object.freeze({
  building: {
    title: 'a build of this project\'s draft is running now',
    style: 'color:var(--warn);background:var(--warn-bg)',
  },
  failed: {
    title: 'the last build of this project\'s draft failed',
    style: 'color:var(--danger);background:var(--danger-bg)',
  },
});

export const RevLine = ({ p }) => {
  const status = STATUS_CHIPS[p.status];
  return (
    <React.Fragment>
      <span style={css(ACCENT_MONO)}>{p.rev}</span>
      {p.dev && (
        <span
          title="this project also has uncommitted work in its dev slot"
          style={css(`font:500 10px ${MONO};color:var(--note);background:var(--note-bg);padding:2px 6px;border-radius:4px`)}
        >
          dev
        </span>
      )}
      {status && (
        <span
          title={status.title}
          style={css(`font:500 10px ${MONO};${status.style};padding:2px 6px;border-radius:4px`)}
        >
          {p.status}
        </span>
      )}
      {p.variants ? (
        <span
          title="this card shows the default variant; the project page switches between them"
          style={css(`font:500 10px ${MONO};color:var(--text-soft);background:var(--chip-bg);padding:2px 6px;border-radius:4px;white-space:nowrap`)}
        >
          {p.variants}
        </span>
      ) : null}
    </React.Fragment>
  );
};

/**
 * The folder a project's title puts it in, and its name there; null for a
 * project outside any. Every `/` divides the title, each one a level down, and
 * the last part is the name: `wb/meter` is `meter` in `wb`, `a/b/c` is `c` in
 * `b` in `a`, `Модуль WB-MGE / WB-MGU` is `WB-MGU` in `Модуль WB-MGE`. Each
 * part is trimmed and an empty one dropped (`a//b`, `/meter`), so a title left
 * with one part is in no folder. `folder` is the path, its parts joined by `/`.
 */
export function folderOf(title) {
  const parts = title.split('/').map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  return { folder: parts.slice(0, -1).join('/'), name: parts[parts.length - 1] };
}

/**
 * The list with folder `folder` open, out of `projects` in the order of sort
 * `sort` (`sorted`): `folder` is the path of the one open, null at the root;
 * `folders` are drawn before the `rows`, each row a project's card.
 *
 * The rows are the projects right in the open folder — at the root, those in
 * no folder — named without it there. Each folder one level below it is drawn
 * as a card of every project in it and below it. Rows, and a folder's
 * projects, are sorted again by the names they are drawn with: `wb/Alpha` and
 * `wb / Zeta` are in one folder, but their whole titles sort Zeta first. A
 * folder is shaped as a row for the sort's comparator — `title`
 * its name, `built` and `first` the newest of its projects' — and carries its
 * `path` and its `projects`, each named by its last part, in their order. A
 * folder no project is in or below (an old link, or its last project removed)
 * is the root.
 */
export function arrange(projects, folder, sort) {
  const placed = projects.map((p) => [p, folderOf(p.title)]);
  const open = folder && placed.some(([, at]) => at && `${at.folder}/`.startsWith(`${folder}/`)) ? folder : null;
  const prefix = open ? `${open}/` : '';
  const groups = new Map();
  const rows = [];
  placed.forEach(([p, at]) => {
    const path = at ? at.folder : null;
    if (path === open) {
      rows.push(at ? { ...p, title: at.name } : p);
    } else if (path !== null && path.startsWith(prefix)) {
      // Below the open folder: the next part of its path is the card drawn here.
      const sub = path.slice(prefix.length).split('/')[0];
      if (!groups.has(sub)) groups.set(sub, []);
      groups.get(sub).push({ ...p, title: at.name });
    }
  });
  const newest = (inside, field) => inside.map((p) => p[field]).reduce((a, b) => (ts(b) > ts(a) ? b : a));
  const folders = [...groups].map(([title, inside]) => ({
    title,
    path: `${prefix}${title}`,
    projects: inside.sort(SORT_CMP[sort]),
    built: newest(inside, 'built'),
    first: newest(inside, 'first'),
  }));
  return { folder: open, folders: folders.sort(SORT_CMP[sort]), rows: rows.sort(SORT_CMP[sort]) };
}

/** A folder's key among the cards, for React and the hover: its path and a
 *  slash, which no project id holds (`SAFE_ID` in src/store.py). */
const folderKey = (name) => `${name}/`;

const projectCount = (n) => (n === 1 ? '1 project' : `${n} projects`);

/**
 * Everything an arrangement's id reaches, in tables keyed by that id.
 *
 * A sort is a tab, a comparator and a value store.js keeps; a view is a tab, a
 * body and the same stored value. Tables make the four key sets one set: a sort
 * missing its comparator would hand `Array.prototype.sort` `undefined` and
 * silently keep arrival order.
 *
 * The views are named in prose here, not quoted: `tests/test_ui_source.py`
 * forbids a quoted view id anywhere in this file outside defaultProps, comments
 * included.
 *
 * Exported so `ui/tests/vocabulary.test.js` compares `Object.keys` against
 * store.js's lists, and frozen so no importer adds a key that check never saw.
 */
export const SORT_LABELS = Object.freeze({ name: 'Name', modified: 'Last built', first: 'First built' });

export const SORT_CMP = Object.freeze({
  // No locale argument: a title can be in any language, and the reader's is
  // not knowable here.
  name: (a, b) => String(a.title).localeCompare(String(b.title)),
  modified: (a, b) => ts(b.built) - ts(a.built),
  first: (a, b) => ts(b.first) - ts(a.first),
});

export const VIEW_ICONS = Object.freeze({
  grid: 'M1 1h4.5v4.5H1zM7.5 1H12v4.5H7.5zM1 7.5h4.5V12H1zM7.5 7.5H12V12H7.5z',
  list: 'M1 1.5h11v2H1zM1 5.5h11v2H1zM1 9.5h11v2H1z',
});

/** How each view draws the rows, and the folders before them (`arrange`).
 *  `page` is the component: hover, card style, a folder's link, and the delete
 *  control — the one thing on a card that is not part of its link. */
export const VIEW_BODIES = Object.freeze({
  grid: (page, rows, folders = []) => (
    // `min(320px,100%)`, not `320px`: on a phone the container is narrower than
    // 320px after its padding, and a fixed floor would scroll the page sideways.
    <div style={css('display:grid;grid-template-columns:repeat(auto-fill,minmax(min(320px,100%),1fr));gap:16px')}>
      {folders.map((f) => (
        <a
          key={folderKey(f.path)}
          {...page.folderLink(f.path)}
          {...page.hover(folderKey(f.path))}
          style={css(`${page.cardStyle(folderKey(f.path))}overflow:hidden;display:flex;flex-direction:column`)}
        >
          <div style={css('position:relative;height:190px;flex:none')}>
            <Mosaic rows={f.projects} />
          </div>
          <div style={css('display:flex;flex-direction:column;gap:8px;padding:12px 14px 13px')}>
            <div style={css('display:flex;flex-direction:column;gap:2px;min-width:0')}>
              <span style={css(TIGHT_ROW)}>
                <FolderGlyph />
                <span style={css(TITLE)}>{f.title}</span>
              </span>
              <span style={css(META_MONO_ONE_LINE)}>{projectCount(f.projects.length)}</span>
            </div>
            <div style={css(ROW)}>
              <span title={stamp(f.built)} style={css(`${META_MONO};margin-left:auto;white-space:nowrap`)}>{relTime(f.built)}</span>
            </div>
          </div>
        </a>
      ))}
      {rows.map((p) => (
        <a
          key={p.pid}
          href={projectUrl(p.pid)}
          {...page.hover(p.pid)}
          style={css(`${page.cardStyle(p.pid)}overflow:hidden;display:flex;flex-direction:column`)}
        >
          <div style={css('position:relative;height:190px;flex:none')}>
            {/* The band-less picture when the build wrote one, else the sheet. */}
            <Preview src={p.card || p.preview} />
          </div>
          <div style={css('display:flex;flex-direction:column;gap:8px;padding:12px 14px 13px')}>
            <div style={css('display:flex;flex-direction:column;gap:2px;min-width:0')}>
              <span style={css(TITLE)}>{p.title}</span>
              <span style={css(META_MONO_ONE_LINE)}>
                {p.slug} · {p.meta}
              </span>
            </div>
            {/* On a narrow card RevLine's chips and the time do not fit one
                line: the time moves whole to the next line, still on the right,
                instead of breaking into "2 h" over "ago". */}
            <div style={css(`${ROW};flex-wrap:wrap;row-gap:4px`)}>
              <RevLine p={p} />
              <span title={stamp(p.built)} style={css(`${META_MONO};margin-left:auto;white-space:nowrap`)}>{relTime(p.built)}</span>
            </div>
            <div style={css(ROW)}>
              <span style={css(FAINT_MONO)}>first built {monthYear(p.first)}</span>
              <span style={css(FILL)} />
              {page.remover(p.pid)}
            </div>
          </div>
        </a>
      ))}
    </div>
  ),

  list: (page, rows, folders = []) => (
    <div style={css('display:flex;flex-direction:column;gap:6px')}>
      {/* A folder's count and time share its one meta line: in the columns of
          a project's row the time would stand alone at the far right. */}
      {folders.map((f) => (
        <a
          key={folderKey(f.path)}
          {...page.folderLink(f.path)}
          {...page.hover(folderKey(f.path))}
          style={css(`${page.cardStyle(folderKey(f.path))}display:flex;align-items:center;gap:12px;padding:8px 12px 8px 8px`)}
        >
          <div style={css('position:relative;width:96px;height:60px;flex:none;border-radius:6px;overflow:hidden')}>
            <Mosaic rows={f.projects} />
          </div>
          <div style={css('flex:1;min-width:0;display:flex;flex-direction:column;gap:2px')}>
            <span style={css(TIGHT_ROW)}>
              <FolderGlyph />
              <span style={css(`font:600 13px ${SANS};white-space:nowrap;overflow:hidden;text-overflow:ellipsis`)}>{f.title}</span>
            </span>
            <span style={css(META_MONO_ONE_LINE)}>
              {projectCount(f.projects.length)} · <span title={stamp(f.built)}>{relTime(f.built)}</span>
            </span>
          </div>
        </a>
      ))}
      {rows.map((p) => (
        <a
          key={p.pid}
          href={projectUrl(p.pid)}
          {...page.hover(p.pid)}
          style={css(`${page.cardStyle(p.pid)}display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:8px 12px 8px 8px`)}
        >
          {/* Two groups that wrap, so the row fits any width without a media
              query: picture and title take the line and keep at least 300px
              of it while they can; the columns follow on that line, or move
              under it, to the right, when they do not fit, and on a phone
              wrap among themselves. Every row wraps at the same width, since
              only the 300px and the column widths decide it. */}
          <div style={css('flex:1 1 300px;min-width:0;display:flex;align-items:center;gap:12px')}>
            <div style={css('position:relative;width:96px;height:60px;flex:none;border-radius:6px;overflow:hidden')}>
              <Preview radius={6} src={p.card || p.preview} />
            </div>
            <div style={css('flex:1;min-width:0;display:flex;flex-direction:column;gap:2px')}>
              <span style={css(`font:600 13px ${SANS};white-space:nowrap;overflow:hidden;text-overflow:ellipsis`)}>{p.title}</span>
              <span style={css(META_MONO_ONE_LINE)}>
                {p.slug} · {p.meta}
              </span>
            </div>
          </div>
          <div style={css('margin-left:auto;min-width:0;display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px')}>
            {/* Fixed width keeps the columns aligned across rows, so it has to
                hold RevLine's longest line: revision, `dev`, `building` and
                `12 variants` measure 243px. */}
            <div style={css('width:250px;flex:none;display:flex;align-items:center;gap:8px')}>
              <RevLine p={p} />
            </div>
            {/* One line for the dates and the delete control: on a phone the
                time gives up its spare width rather than push the control
                onto a line of its own. On a line of its own this group takes
                the whole line, and the control stays at the right edge, where
                every other width puts it. */}
            <div style={css('flex:1 1 auto;min-width:0;display:flex;align-items:center;gap:12px')}>
              <div title={stamp(p.built)} style={css(`width:110px;flex:0 1 auto;min-width:max-content;font:400 11px ${MONO};color:var(--text-muted)`)}>{relTime(p.built)}</div>
              <div style={css(`width:150px;flex:none;font:400 10.5px ${MONO};color:var(--text-faint)`)}>first built {monthYear(p.first)}</div>
              <span style={css('margin-left:auto;display:flex')}>{page.remover(p.pid)}</span>
            </div>
          </div>
        </a>
      ))}
    </div>
  ),
});

/**
 * The delete control's tooltip: the control is a 13px glyph, and the act is
 * spelled out once pressed (`drawConfirm`). Exported so `entry.test.js` finds the
 * control by the same string.
 */
export const REMOVE_TITLE = 'Delete this project';

export class HammerolaProjects extends React.Component {
  static defaultProps = {
    projects: [],
    defaultView: 'grid',
    defaultSort: 'modified',
    // `{origin, skill, client, empty}` once the hub answered its manifest, null
    // until then. `empty` is the door's condition and is not read here: this
    // page draws its block wherever the paths arrived.
    start: null,
    // The token this browser got in with: the account menu asks the hub with
    // it, and it decides whether a card carries a delete control (`remover`).
    // The list is never fetched from here; the page above does (`onDelete`).
    token: '',
    // Remove one project, whole. Returns a promise that resolves once the hub
    // has done it and rejects with the sentence to show (see `remove`). Null
    // draws no control.
    onDelete: null,
  };

  // Seeded from storage; `null` when nothing legible was stored, which the
  // getters below read as "use defaultProps". Read in the constructor, not at
  // module scope, because this bundle also serves the build page.
  constructor(props) {
    super(props);
    this.state = {
      view: readProjectView(),
      sort: readProjectSort(),
      // The folder the address names, null for none; `arrange` draws the root
      // for a folder no project is in.
      folder: parse().folder,
      hover: null,
      copied: '',
      // The confirmation: `doomed` is the pid being confirmed (and whether the
      // box is shown), `typed` the text typed so far, `erasing` that the hub was
      // asked and has not answered, `failed` its refusal. Cleared together
      // (`askRemove`, `cancelRemove`) so a refusal never shows under another
      // project.
      doomed: null,
      typed: '',
      erasing: false,
      failed: '',
      // Whether the window is narrow (`NARROW`), read before the first paint
      // so a phone's first frame is already the narrow header.
      narrow: !!(window.matchMedia && window.matchMedia(NARROW).matches),
    };
    this.mq = null;
  }

  // Back and Forward between folders: the folder of the entry moved to; and
  // the window crossing `NARROW`.
  componentDidMount() {
    subscribe(this.onPop);
    this.mq = window.matchMedia ? window.matchMedia(NARROW) : null;
    if (this.mq) this.mq.addEventListener('change', this.onNarrow);
  }

  componentWillUnmount() {
    unsubscribe(this.onPop);
    if (this.mq) this.mq.removeEventListener('change', this.onNarrow);
  }

  onPop = (at) => this.setState({ folder: at.folder, hover: null });

  onNarrow = (event) => this.setState({ narrow: event.matches });

  get view() { return this.state.view || this.props.defaultView; }

  get sort() { return this.state.sort || this.props.defaultSort; }

  /**
   * What makes folder `name`, or the root for null, a link: its own address,
   * so a middle or modified click opens it in a tab as the browser does, and a
   * plain click opens it here as a new entry of history. The card under the
   * pointer goes with the page it was on.
   */
  folderLink(name) {
    return {
      href: format(respell(parse(), { folder: name })),
      onClick: (event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        navigate(respell(parse(), { folder: name }), { push: true });
        this.setState({ folder: name, hover: null });
      },
    };
  }

  /**
   * A tab click: what is drawn now, and what the next visit opens on.
   *
   * Storage goes through store.js only (enforced by `tests/test_ui_source.py`).
   * An id store.js does not know is ignored here too, not only on the way to
   * storage: the tables have no fallback, so an unknown view would draw a blank
   * page. This matches `recall()` in store.js.
   */
  choose(patch) {
    const next = {};
    if (PROJECT_VIEWS.includes(patch.view)) next.view = patch.view;
    if (PROJECT_SORTS.includes(patch.sort)) next.sort = patch.sort;
    if (next.view) writeProjectView(next.view);
    if (next.sort) writeProjectSort(next.sort);
    this.setState(next);
  }

  // No fallback: every input is pinned — store.js validates what it returns,
  // `choose()` refuses unknown ids, and `ui/tests/vocabulary.test.js` checks
  // defaultProps. That check matters because a miss here is silent:
  // `sort(undefined)` compares every row as "[object Object]" and keeps arrival
  // order, whereas an unknown view throws in `render()`.
  sorted() {
    return this.props.projects.slice().sort(SORT_CMP[this.sort]);
  }

  hover = (id) => ({
    onMouseEnter: () => this.setState({ hover: id }),
    onMouseLeave: () => this.setState({ hover: null }),
  });

  /** A card's frame, the only thing the two view bodies share. `--line` is the
   * same border the sign-in card uses. */
  cardStyle(id) {
    const lit = this.state.hover === id;
    return 'background:var(--card-bg);border:1px solid '
      + (lit ? 'var(--accent-line)' : 'var(--line)')
      + ';border-radius:10px;text-decoration:none;color:inherit;'
      + (lit ? 'box-shadow:0 3px 14px var(--shadow-soft);' : '');
  }

  tab(active, onClick, content, key) {
    return (
      <div
        key={key}
        onClick={onClick}
        style={css(`display:flex;align-items:center;padding:4px 12px;border-radius:5px;font:500 11.5px ${SANS};cursor:pointer;user-select:none;`
          + (active ? TAB_ON : TAB_OFF))}
      >
        {content}
      </div>
    );
  }

  /* ─── removing a project ───────────────────────────────────────────────
     The same act and confirmation as `hammerola rm`. `token` decides whether to
     draw the control; the request is the page's (`onDelete`). */

  /**
   * The delete control on one card, or nothing.
   *
   * Drawn only with a token and an `onDelete` handler: the class is exported and
   * `token` defaults to empty. It sits inside the card's `<a>`, hence
   * `preventDefault` and `stopPropagation` so the click does not navigate.
   */
  remover(pid) {
    if (!this.props.token || !this.props.onDelete) return null;
    // A `read` account has the control, grey, where it always is.
    const row = this.props.projects.find((p) => p.pid === pid);
    const locked = !!row && !!row.role && !roleWrites(row.role);
    return (
      <span
        title={locked ? READ_ONLY : REMOVE_TITLE}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!locked) this.askRemove(pid);
        }}
        style={css('display:flex;align-items:center;flex:none;padding:4px;border-radius:5px;'
          + (locked ? LOCKED : 'cursor:pointer;color:var(--text-faint)'))}
      >
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
          <path d="M2.8 4.2h10.4M6.4 4.2V2.8h3.2v1.4M4.3 4.2l.6 8.4c.03.5.44.8.9.8h4.4c.46 0 .87-.3.9-.8l.6-8.4" />
        </svg>
      </span>
    );
  }

  /** Raise the confirmation over one project, with nothing carried into it. */
  askRemove(pid) {
    this.setState({ doomed: pid, typed: '', erasing: false, failed: '' });
  }

  cancelRemove = () => {
    this.setState({ doomed: null, typed: '', erasing: false, failed: '' });
  };

  /**
   * Whether what has been typed is the id of the project being removed.
   *
   * The id, not a yes, as `hammerola rm` asks (`admin.CONFIRM_PROMPT`): deletion
   * is irreversible (SPEC 5.3, 7.3). Only trimmed, like the client's `.strip()`,
   * because a pasted id often carries whitespace.
   */
  get confirmed() {
    const pid = this.state.doomed;
    return !!pid && this.state.typed.trim() === pid;
  }

  /**
   * Ask the page to remove the project, once the id has been typed back.
   *
   * The guard is here, not only in the button's look: Enter in the field runs
   * this too, and it is public on an exported class. A failure leaves the box
   * open with the hub's sentence, so the reader learns the project is still there.
   */
  remove = () => {
    if (!this.confirmed || this.state.erasing || !this.props.onDelete) {
      return Promise.resolve();
    }
    this.setState({ erasing: true, failed: '' });
    return Promise.resolve(this.props.onDelete(this.state.doomed)).then(
      // The card leaves because the page dropped it from its state; filtering
      // here too would be a second answer to "what is on this hub".
      () => this.setState({ doomed: null, typed: '', erasing: false, failed: '' }),
      (error) => this.setState({
        erasing: false,
        failed: String((error && error.message) || error),
      }),
    );
  };

  /**
   * The confirmation, over the whole page rather than inside the card, which is
   * too small in either view for three sentences and a field. Falls back to the
   * id when the row's `title` is empty.
   */
  drawConfirm() {
    const pid = this.state.doomed;
    if (!pid) return null;
    const row = this.props.projects.find((p) => p.pid === pid);
    const { erasing, failed } = this.state;
    const armed = this.confirmed && !erasing;
    return (
      <div style={css('position:fixed;inset:0;z-index:40;padding:20px;box-sizing:border-box;'
        + 'display:flex;align-items:center;justify-content:center;background:var(--shadow)')}
      >
        <div style={css('width:380px;max-width:100%;box-sizing:border-box;'
          + CARD
          + 'box-shadow:0 14px 44px var(--shadow);padding:22px 22px 18px;'
          + 'display:flex;flex-direction:column;gap:10px')}
        >
          <div style={css(`font:700 15px ${SANS}`)}>Delete this project</div>
          <div style={css(`font:400 12px/1.6 ${SANS};color:var(--text-muted)`)}>
            <span style={css(`font:600 12px ${SANS};color:var(--text)`)}>{(row && row.title) || pid}</span>
            {' '}goes whole: every build, both pointers, the comment queue and the stored
            code of each revision. Its links stop resolving, the hub keeps no copy, and
            nothing undoes this.
          </div>
          <div style={css(`font:400 12px/1.6 ${SANS};color:var(--text)`)}>
            Type <span style={css(ACCENT_MONO)}>{pid}</span> to confirm.
          </div>
          {/* As the sign-in field: recessed at rest, red tint once refused. */}
          <input
            type="text"
            placeholder="project id"
            value={this.state.typed}
            autoComplete="off"
            spellCheck="false"
            onChange={(e) => this.setState({ typed: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Enter') this.remove(); }}
            style={css(`width:100%;box-sizing:border-box;height:36px;padding:0 12px;border-radius:6px;font:500 13px ${MONO};color:var(--text);outline:none;`
              + (failed ? DANGER : SUNKEN))}
          />
          <div style={css(failed ? `font:400 11px/1.5 ${SANS};color:var(--danger)` : HIDDEN)}>
            {failed}
          </div>
          <div style={css('display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-top:2px')}>
            <div
              onClick={this.cancelRemove}
              style={css(DIALOG_BTN
                + `cursor:pointer;user-select:none;font:600 12px ${SANS};`
                + 'border:1px solid var(--line);background:var(--card-bg);color:var(--text)')}
            >
              Cancel
            </div>
            {/* Inert neutral until the id is typed back (`remove` refuses on its
                own account regardless); armed it takes the danger tint, as the
                error lines do. */}
            <div
              onClick={this.remove}
              style={css(DIALOG_BTN
                + `user-select:none;font:600 12px ${SANS};`
                + (armed
                  ? 'border:1px solid var(--danger-line);background:var(--danger-bg);'
                    + 'color:var(--danger);cursor:pointer'
                  : SUNKEN + ';'
                    + 'color:var(--text-faint);cursor:default'))}
            >
              {erasing ? 'Deleting…' : 'Delete'}
            </div>
          </div>
        </div>
      </div>
    );
  }

  /**
   * The block's text, from the one call the box and the button both read, so
   * what is copied matches what is shown.
   */
  brief() {
    return agentBrief(this.props.start);
  }

  copy = () => {
    if (!this.props.start) return Promise.resolve();
    // The verdict is about the press before this one — see the door's `copy`.
    if (this.state.copied) this.setState({ copied: '' });
    return copyLines(this.brief()).then((copied) => this.setState({ copied }));
  };

  /**
   * The block in the footer, on every hub whose paths came back: the reader is
   * the owner starting the next project. Its last line sends the agent to the
   * personal token, which the block does not carry.
   *
   * No `componentDidUpdate` clearing the verdict, unlike the door: `start`
   * arrives once and before the block exists, and losing the token takes the
   * page back to the door (`entry.test.js` holds this).
   */
  drawBrief() {
    if (!this.props.start) return null;
    return (
      <div style={css('max-width:560px;margin:14px auto 0;box-sizing:border-box;'
        + 'padding:12px 13px;border-radius:8px;'
        + 'border:1px solid var(--line);background:var(--card-bg);text-align:left')}
      >
        <div style={css('display:flex;align-items:center;gap:8px;flex-wrap:wrap')}>
          <span style={css(NAME_SANS)}>Hand this to your agent</span>
          <span style={css(FILL)} />
          <div
            onClick={this.copy}
            style={css(PILL + BADGE_SANS + ON_CARD)}
          >
            {COPY_LABELS[this.state.copied] || 'Copy'}
          </div>
        </div>
        <div style={css(BODY_SANS)}>
          The agent asks you for your personal token: it is in the account menu above.
        </div>
        <div style={css(NOTE_BOX + SUNKEN + ';' + STACK)}>
          {this.brief().map((line) => (
            <span key={line} style={css(BODY_MONO)}>
              {line}
            </span>
          ))}
        </div>
      </div>
    );
  }

  render() {
    const { folder, folders, rows } = arrange(this.sorted(), this.state.folder, this.sort);
    // Looked up, no fallback — see `sorted()`.
    const body = VIEW_BODIES[this.view];

    return (
      <div style={{
        ...css(`min-height:100vh;background:${PAGE_BG};font-family:${SANS};color:${PAGE_FG};font-size:13px`),
        ...FONTS,
      }}
      >
        <style>{ENTRY_CSS}</style>

        {/* ── header ── one row (`HEADER_ROW`). The trail is the part that
            gives way, with an ellipsis; a narrow window leaves it the room of
            the wordmark (the mark stays) and of the count, and draws the
            account as its icon; the login is the first line of its card. */}
        <div style={css(HEADER_ROW)}>
          <div style={css(`${ROW};flex:none`)}>
            <Mark />
            {!this.state.narrow && <span style={css(WORDMARK)}>{brandName()}</span>}
          </div>
          <div style={css(HEADER_RULE)} />
          {/* The trail to the open folder: the root and each folder above it
              are links, the open one is not. */}
          {folder ? (
            <span style={css(TIGHT_ROW)}>
              <a {...this.folderLink(null)} style={css(`font:600 13px ${SANS};color:var(--text-soft);text-decoration:none;flex:none`)}>Projects</a>
              {folder.split('/').map((part, i, parts) => (
                <React.Fragment key={parts.slice(0, i + 1).join('/')}>
                  <span style={css(`font:400 13px ${SANS};color:var(--text-faint)`)}>/</span>
                  {i < parts.length - 1 ? (
                    <a {...this.folderLink(parts.slice(0, i + 1).join('/'))} style={css(`font:600 13px ${SANS};color:var(--text-soft);text-decoration:none;${ELLIPSIS}`)}>{part}</a>
                  ) : (
                    <span style={css(`font:600 13px ${SANS};color:var(--text);${ELLIPSIS}`)}>{part}</span>
                  )}
                </React.Fragment>
              ))}
            </span>
          ) : (
            <span style={css(`font:600 13px ${SANS};color:var(--text-soft);${ELLIPSIS}`)}>Projects</span>
          )}
          <span style={css(FILL)} />
          {/* Every project in the open folder and below it; at the root, every
              project on the hub. */}
          {!this.state.narrow && (
            <span style={css(`font:400 11px ${MONO};color:var(--text-faint);white-space:nowrap;flex:none`)}>
              {projectCount(folders.reduce((n, f) => n + f.projects.length, rows.length))}
            </span>
          )}
          {/* Being here is being signed in, so this is the header's only
              control. */}
          <AccountMenu token={this.props.token} onSignOut={this.props.onSignOut}
                       iconOnly={this.state.narrow} />
        </div>

        <div style={css('width:100%;max-width:1180px;margin:0 auto;padding:24px 20px 48px;box-sizing:border-box')}>
          {/* ── sort, and which way to look at it ── */}
          <div style={css('display:flex;align-items:center;gap:8px;padding:0 2px 16px;flex-wrap:wrap')}>
            <span style={css(`font:500 11px ${SANS};color:var(--text-muted)`)}>Sort by</span>
            {/* The track is `--chip-bg` because it lies on `--page-bg`, where
                `--sunken-bg` would be lighter than the page. Both pills share it. */}
            <div style={css(SEGMENTED)}>
              {PROJECT_SORTS.map((id) =>
                this.tab(this.sort === id, () => this.choose({ sort: id }), SORT_LABELS[id], id))}
            </div>
            <span style={css(FILL)} />
            <div style={css(SEGMENTED)}>
              {PROJECT_VIEWS.map((id) =>
                this.tab(this.view === id, () => this.choose({ view: id }),
                  <svg width="13" height="13" viewBox="0 0 13 13"><path d={VIEW_ICONS[id]} fill="currentColor" /></svg>, id))}
            </div>
          </div>

          {/* ── the rows, drawn the way the chosen view draws them ── */}
          {body(this, rows, folders)}

          {!this.props.projects.length && (
            <div style={css(`padding:60px 0;text-align:center;font:400 12px ${SANS};color:var(--text-muted)`)}>
              No projects yet.
            </div>
          )}

          {/* A project whose only build is in the local slot has no card here
              (SPEC 7.6, Store._refresh_index); saying so keeps "my project is
              missing" from looking like a bug. */}
          <div style={css(`font:400 11px/1.7 ${MONO};color:var(--text-faint);text-align:center;padding-top:28px`)}>
            a project is listed from its first `git push` — never from a `dev` push
          </div>
          {this.drawBrief()}
          {branded() && (
            <div style={css('padding-top:20px;text-align:center')}>
              {poweredBy()}
            </div>
          )}
        </div>

        {/* Outside the column and `position:fixed`, so it appears mid-screen
            however far the list is scrolled. */}
        {this.drawConfirm()}
      </div>
    );
  }
}

/* ───────────────────────────────────────────────────────────────────────────
   The account menu: who this is, the personal token, the password, sign out
   ────────────────────────────────────────────────────────────────────────── */

const MENU_BTN = 'display:flex;align-items:center;gap:7px;padding:6px 11px;border-radius:6px;cursor:pointer;'
  + `font:600 11.5px ${SANS};border:1px solid var(--line);` + ON_CARD;

/** What the menu says when the hub refused a change or could not be reached. */
const menuTrouble = (error) => (error instanceof AccountRefused
  ? error.message
  : 'Could not reach the hub. Try again in a moment.');

/**
 * The header's one control. Closed it is the account's login; open it is a
 * card with `Personal token`, `Change password` and `Sign out`.
 *
 * The personal token is shown WHENEVER it is asked for, from `GET /api/v1/me`:
 * the hub keeps it as it is for this (SPEC 7.5). A new one replaces the old,
 * which stops working, so that is asked twice.
 */
export class AccountMenu extends React.Component {
  // `iconOnly`: the button is the icon, its tooltip the login (a narrow window).
  static defaultProps = { token: '', onSignOut: null, iconOnly: false };

  state = {
    open: false,
    me: null,
    // The admin's Accounts window (accountswindow.jsx).
    accounts: false,
    // '' (the rows), 'token' or 'password'.
    panel: '',
    // The confirmation of `Issue a new one`.
    confirm: false,
    busy: false,
    failed: '',
    done: '',
    copied: '',
    current: '',
    fresh: '',
    repeat: '',
  };

  componentDidMount() {
    this.load();
  }

  /** The login and the token, asked when the menu is drawn the first time and after a change. */
  load = () => loadMe(this.props.token).then(
    (me) => this.setState({ me }),
    (error) => console.warn('me', error),
  );

  toggle = () => this.setState((s) => ({
    open: !s.open, panel: '', confirm: false, failed: '', done: '', copied: '',
  }));

  show = (panel) => this.setState({
    panel: this.state.panel === panel ? '' : panel,
    confirm: false, failed: '', done: '', copied: '', current: '', fresh: '', repeat: '',
  });

  copy = () => {
    const token = this.state.me && this.state.me.token;
    if (!token) return Promise.resolve();
    return copyLines([token]).then((copied) => this.setState({ copied }));
  };

  /** A first token, or a new one once the old one's loss was agreed to. */
  issue = () => {
    if (this.state.busy) return Promise.resolve();
    this.setState({ busy: true, failed: '' });
    return issuePersonalToken(this.props.token).then(
      ({ token }) => this.setState((s) => ({
        busy: false, confirm: false, copied: '', me: { ...s.me, token },
      })),
      (error) => this.setState({ busy: false, failed: menuTrouble(error) }),
    );
  };

  save = () => {
    const { current, fresh, repeat, busy } = this.state;
    if (busy) return Promise.resolve();
    if (fresh !== repeat) {
      this.setState({ failed: 'The two new passwords differ.' });
      return Promise.resolve();
    }
    this.setState({ busy: true, failed: '', done: '' });
    return changePassword(this.props.token, current, fresh).then(
      () => this.setState((s) => ({
        busy: false, done: 'Password changed.', current: '', fresh: '', repeat: '',
        me: { ...s.me, has_password: true },
      })),
      (error) => this.setState({ busy: false, failed: menuTrouble(error) }),
    );
  };

  row(label, onClick, active = false) {
    return (
      <div
        key={label}
        onClick={onClick}
        style={css(`padding:7px 10px;border-radius:5px;cursor:pointer;font:600 12px ${SANS};`
          + (active ? 'background:var(--hover-bg);' : '') + 'color:var(--text)')}
      >
        {label}
      </div>
    );
  }

  input(name, placeholder) {
    return (
      <input
        key={name}
        type="password"
        placeholder={placeholder}
        value={this.state[name]}
        autoComplete="off"
        onChange={(e) => this.setState({ [name]: e.target.value })}
        onKeyDown={(e) => { if (e.key === 'Enter') this.save(); }}
        style={css(`width:100%;box-sizing:border-box;height:32px;padding:0 10px;border-radius:6px;font:500 12px ${MONO};color:var(--text);outline:none;${SUNKEN}`)}
      />
    );
  }

  drawToken() {
    const { me, confirm, busy, copied } = this.state;
    const token = me && me.token;
    if (!token) {
      return (
        <div style={css('display:flex;flex-direction:column;gap:8px;padding:6px 10px 8px')}>
          <span style={css(BODY_SANS)}>No personal token yet.</span>
          <div onClick={this.issue} style={css(PILL + BADGE_SANS + ON_CARD)}>
            {busy ? 'Issuing…' : 'Issue token'}
          </div>
        </div>
      );
    }
    return (
      <div style={css('display:flex;flex-direction:column;gap:8px;padding:6px 10px 8px')}>
        <span style={css(NOTE_BOX + SUNKEN + ';margin-top:0;' + BODY_MONO)}>{token}</span>
        <div style={css(ROW)}>
          <div onClick={this.copy} style={css(PILL + BADGE_SANS + ON_CARD)}>
            {COPY_LABELS[copied] || 'Copy'}
          </div>
          <div onClick={() => this.setState({ confirm: true })} style={css(PILL + BADGE_SANS + ON_CARD)}>
            Issue a new one
          </div>
        </div>
        {confirm && (
          <div style={css('display:flex;flex-direction:column;gap:8px')}>
            <span style={css(BODY_SANS + ';color:var(--danger)')}>
              Every machine using the old token has to run hammerola login again
            </span>
            <div style={css(ROW)}>
              <div onClick={() => this.setState({ confirm: false })} style={css(PILL + BADGE_SANS + ON_CARD)}>
                Cancel
              </div>
              <div onClick={this.issue} style={css(PILL + BADGE_SANS + DANGER + ';color:var(--danger)')}>
                {busy ? 'Issuing…' : 'Issue'}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  drawPassword() {
    return (
      <div style={css('display:flex;flex-direction:column;gap:7px;padding:6px 10px 8px')}>
        {/* An account that came in through Google may have none to give. */}
        {!(this.state.me && this.state.me.has_password === false)
          && this.input('current', 'Current password')}
        {this.input('fresh', 'New password')}
        {this.input('repeat', 'Repeat')}
        <div onClick={this.save} style={css(PILL + BADGE_SANS + ON_CARD + ';align-self:flex-start')}>
          {this.state.busy ? 'Saving…' : 'Save'}
        </div>
      </div>
    );
  }

  render() {
    const { open, me, panel, failed, done } = this.state;
    const name = (me && me.login) || 'Account';
    return (
      <div style={css('position:relative;flex:none')}>
        <div onClick={this.toggle} title={this.props.iconOnly ? name : undefined} style={css(MENU_BTN)}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
            <circle cx="8" cy="5.5" r="2.7" />
            <path d="M2.8 14c.5-2.6 2.6-4 5.2-4s4.7 1.4 5.2 4" />
          </svg>
          {/* Capped: a login can be a whole e-mail address. */}
          {!this.props.iconOnly && <span style={css(`max-width:160px;${ELLIPSIS}`)}>{name}</span>}
        </div>
        {open && (
          <div style={css(`position:absolute;right:0;top:36px;z-index:30;width:270px;box-sizing:border-box;${CARD}`
            + 'box-shadow:0 10px 34px var(--shadow);padding:6px')}
          >
            {/* The login whole, broken over lines if it must: the button shows
                it cut, or not at all on a narrow window, where its tooltip
                does not open on a touch. */}
            {me && (
              <div style={css(`${FAINT_MONO};padding:4px 10px;overflow-wrap:anywhere`)}>
                {me.admin ? `${me.login} · admin` : me.login}
              </div>
            )}
            {this.row('Personal token', () => this.show('token'), panel === 'token')}
            {panel === 'token' && this.drawToken()}
            {this.row('Change password', () => this.show('password'), panel === 'password')}
            {panel === 'password' && this.drawPassword()}
            {me && me.admin && this.row('Accounts', () => this.setState({ accounts: true, open: false }))}
            {this.row('Sign out', this.props.onSignOut)}
            <div style={css(failed ? `font:400 11px/1.5 ${SANS};color:var(--danger);padding:4px 10px` : HIDDEN)}>
              {failed}
            </div>
            <div style={css(done ? `font:400 11px/1.5 ${SANS};color:var(--text-muted);padding:4px 10px` : HIDDEN)}>
              {done}
            </div>
          </div>
        )}
        {this.state.accounts && (
          <AccountsWindow token={this.props.token} admin={me && me.login}
                          onClose={() => this.setState({ accounts: false })} />
        )}
      </div>
    );
  }
}

/* ───────────────────────────────────────────────────────────────────────────
   The page: which of the two screens, and the token between them
   ────────────────────────────────────────────────────────────────────────── */

export default class HammerolaEntry extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      // `null` is "not fetched yet", `[]` is "this hub has no projects"; they
      // are drawn differently.
      projects: null,
      token: readToken(),
      busy: false,
      refused: '',
      // The one-time password was right and the hub wants its own: the door
      // shows the fields for it. Set by a link that carried one too.
      setPassword: false,
      // What both screens build their block from: `{origin, skill, client,
      // empty}`, or null for "not asked yet" and "could not be asked" alike (see
      // `askStart`). The door reads `empty`; the list does not.
      start: null,
    };
    // `answered`: the hub has answered (not merely been asked), so a failed ask
    // is retried at the next arrival. `asking`: the request in flight, so
    // arrivals during it share it. Instance fields: neither changes rendering.
    this.answered = false;
    this.asking = null;
    // A link with a one-time password: read once and wiped from the address bar
    // and the history, so it cannot be copied from there or revisited.
    const hash = typeof window === 'undefined' ? '' : window.location.hash;
    this.link = parseLoginLink(hash);
    // What Google's callback left in the address (`/auth/google/callback`): a
    // session, stored as the token the page signs in with, or the reason it
    // did not end in one.
    const back = parseFragment(hash);
    // The closed address the sign-in was started from, if it was: the callback
    // lands on `/` whatever it was (`returnClosed`). Forgotten on a refusal too.
    this.returnTo = null;
    const from = back.session || back.signin ? takeReturnAddress() : null;
    if (back.session) {
      writeToken(back.session);
      this.state.token = back.session;
      this.returnTo = sameSiteAddress(from);
    } else if (back.signin) {
      this.state.refused = signInMessage(back);
    }
    if (this.link || back.session || back.signin) {
      navigate({ ...parse(), hash: '' });
    }
    if (this.link) this.state.setPassword = true;
  }

  /**
   * Is this page a project address the hub answered with the front page: any
   * address but `/` (src/app.py, `_closed_project`). It never draws the list.
   */
  closedAddress() {
    return window.location.pathname !== '/';
  }

  /**
   * The same address again, this time carrying the sign-in cookie. A
   * `GET /api/v1/me` with the token is what sets it (every answer to a session
   * does); the reload follows whatever that answered. The address is marked
   * tried first, so a reader with no access to it is not reloaded forever.
   */
  reloadClosed(token) {
    writeClosedTried(this.address());
    return loadMe(token).then(() => {}, (error) => console.warn('me', error))
      .then(() => this.reload());
  }

  /**
   * Back to the closed address a Google sign-in began on, carrying the cookie:
   * the callback's session is only in `localStorage`, and the `GET /api/v1/me`
   * with it is what sets the cookie the address needs.
   */
  returnClosed(token, address) {
    return loadMe(token).then(() => {}, (error) => console.warn('me', error))
      .then(() => this.replace(address));
  }

  reload() {
    window.location.reload();
  }

  replace(address) {
    window.location.replace(address);
  }

  /** The address as the once-only flag names it. */
  address() {
    return window.location.pathname + window.location.search;
  }

  componentDidMount() {
    if (this.returnTo) {
      this.returnClosed(this.state.token, this.returnTo);
      return;
    }
    if (this.closedAddress()) {
      // A token with no try at this address yet: the browser may have signed
      // in before it had a cookie. Otherwise the door, saying what is wrong.
      if (this.state.token && !readClosedTried(this.address())) {
        this.reloadClosed(this.state.token);
        return;
      }
      this.askStart();
      return;
    }
    // A token goes straight to the list, which asks for `/start` itself once
    // the list is back; otherwise this is the door.
    if (this.state.token) {
      this.open(this.state.token);
      return;
    }
    this.askStart();
  }

  /**
   * Fetch `/start` until the hub has answered once.
   *
   * Called on every arrival at the door (page load without a token, sign-out, a
   * refused token) and when the list comes back; the door reads `empty`, the
   * list ignores it.
   *
   * `answered` is set on the answer, not the request: a `null` (no answer, or an
   * unreadable one — hub.js) leaves it down and the next arrival asks again. That
   * matters because a failed first ask on page load would otherwise hide the
   * block after the following 403. `asking` makes concurrent arrivals share one
   * request. `empty` only turns false by a push, after which the reader reloads;
   * the paths are constants of the image.
   *
   * No `catch`: `loadStart` resolves for every failure it expects
   * (`ui/tests/start.test.js`), so a rejection is a defect that should reach the
   * console. The flight is cleared on both branches so a rejection does not
   * stay in `asking` and block every later ask; it is re-thrown.
   */
  askStart() {
    if (this.answered) return Promise.resolve();
    if (this.asking) return this.asking;
    this.asking = loadStart().then(
      (hint) => {
        this.asking = null;
        if (hint) this.answered = true;
        // Origin from the browser, joined to the manifest's relative paths.
        this.setState({ start: hint ? { origin: hubOrigin(), ...hint } : null });
      },
      (error) => {
        this.asking = null;
        throw error;
      },
    );
    return this.asking;
  }

  /**
   * Fetch the list with a token, and let the answer decide the screen.
   *
   * One path for a stored token and a typed one, so a stored token the hub no
   * longer accepts lands on the sign-in screen exactly as a mistyped one does.
   */
  open(token) {
    this.setState({ busy: true, refused: '' });
    return loadIndex(token).then(
      (cards) => {
        writeToken(token);
        // `role` is the hub's addition to a card (the account's role on it),
        // which `projectCard` leaves out: no card of `render.index_card` has it.
        const rows = (Array.isArray(cards) ? cards : []).map((card) => ({ ...projectCard(card), role: card.role }));
        this.setState({
          projects: rows,
          token,
          busy: false,
          refused: '',
        });
        // The list draws the block whatever the hub holds, so ask now; a door
        // arrival that already got an answer makes no second request.
        this.askStart();
      },
      (error) => {
        if (error instanceof Unauthorized) {
          // Cleared from storage so later page loads do not start refused.
          clearToken();
          this.setState({
            token: null, busy: false, projects: null,
            refused: 'The hub refused that token.',
          });
          // Back at the door; the hub answered, so it can be asked for `/start`.
          this.askStart();
          return;
        }
        console.error('index', error);
        // Not asked here: the hub did not answer at all.
        this.setState({
          busy: false,
          refused: 'Could not reach the hub. Try again in a moment.',
        });
      },
    );
  }

  /**
   * Sign in with a login and a password, and open the list with the session the
   * hub gives. A one-time password answers `set_password`, which turns the form
   * to the new one; it is not spent until the new one comes with it.
   */
  async signIn({ login, password, newPassword }) {
    const name = String(login || '').trim();
    if (!name || !password) {
      this.setState({ refused: 'Enter the login and the password.' });
      return undefined;
    }
    this.setState({ busy: true, refused: '' });
    let session;
    try {
      session = await signIn(name, password, newPassword);
    } catch (error) {
      if (!(error instanceof AccountRefused)) {
        console.error('login', error);
        this.setState({ busy: false, refused: 'Could not reach the hub. Try again in a moment.' });
      } else if (error.body && error.body.set_password) {
        this.setState({ busy: false, setPassword: true });
      } else {
        this.setState({
          busy: false,
          refused: error.status === 422 ? error.message : 'Wrong login or password.',
        });
      }
      return undefined;
    }
    if (this.closedAddress()) {
      writeToken(session.token);
      return this.reloadClosed(session.token);
    }
    return this.open(session.token);
  }

  /**
   * Remove one project from the hub, and its card from the list.
   *
   * The request is the page's (it holds the token and the list); the promise
   * lets the box stay open with a sentence on failure
   * (`HammerolaProjects.remove`). A 403 gets `open`'s wording; anything else
   * carries the hub's message (a 404 means someone removed it already). Unlike
   * `open`, a 403 here does not sign the reader out: the list on screen was
   * fetched with this token moments ago.
   */
  remove(pid) {
    return deleteProject(pid, this.state.token).then(
      () => {
        this.setState({
          projects: (this.state.projects || []).filter((p) => p.pid !== pid),
        });
      },
      (error) => {
        if (error instanceof Unauthorized) {
          throw new Error('The hub refused that token.');
        }
        console.error('remove', error);
        throw new Error(`The hub did not remove it: ${String((error && error.message) || error)}`);
      },
    );
  }

  signOut() {
    // The hub forgets the sign-in; the browser forgets it whether that call
    // gets through or not.
    logout(this.state.token).catch((error) => console.warn('logout', error));
    clearSessionCookie();
    clearToken();
    this.setState({ token: null, projects: null, refused: '', setPassword: false });
    // Back at the door, which needs the block if the hub is empty.
    this.askStart();
  }

  render() {
    const s = this.state;
    // The only condition: a list exists exactly when the hub answered with one.
    // Anything else — no token, refused, unreachable — is the door.
    if (!s.projects) {
      return (
        <HammerolaLogin
          busy={s.busy}
          error={s.refused}
          notice={this.closedAddress() ? CLOSED_ADDRESS : ''}
          // On `/` a return address left by an abandoned Google sign-in is
          // forgotten, or this sign-in would land on that page.
          onGoogle={() => { if (this.closedAddress()) rememberReturnAddress(this.address()); else takeReturnAddress(); }}
          start={s.start}
          setPassword={s.setPassword}
          initialLogin={this.link ? this.link.login : ''}
          initialPassword={this.link ? this.link.otp : ''}
          onSubmit={(credentials) => this.signIn(credentials)}
        />
      );
    }
    return (
      <HammerolaProjects
        projects={s.projects}
        start={s.start}
        token={s.token}
        onDelete={(pid) => this.remove(pid)}
        onSignOut={() => this.signOut()}
      />
    );
  }
}
