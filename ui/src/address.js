// The page's address and the browser's history: every history entry written and
// every Back and Forward followed here. The path is still read on its own where
// a module needs only the build (`PAGE` in hub.js), and a move to another
// project is a plain navigation (`location.href`).
//
// An address is the path of a build — or of a comparison of one (`pageFrom` in
// hub.js), or the front page's `/` — and a query naming what is on screen: the model's view `v=`, the
// document over the model or on the page of a build with no model `d=`, the
// camera's frame `c=` (only a Share link carries it: the page reads it on load
// and never puts it in the address bar), the key to a build's files
// `files=`, the folder the front page's list has open `folder=`, and the query
// of the second view beside the page `split=`. `parse`
// reads all of it at once, with the state of the history entry; `format`
// writes it back. What an
// address names is each page's choice; how it is spelled is this module's:
//
//   * the parameters go in the order v, d, c, files, folder, split, each value
//     escaped as a component of a URL but `c=`, whose commas stay as they are,
//     and `split=`, the other view's whole query with its `?`, whose `=` and
//     `?` stay as they are (`?d=sch&split=?d=pcb`);
//   * nothing is written for a field with no value: the first view has no `v=`
//     (`viewParam`);
//   * a parameter a change does not name stays where it stands, spelled as it
//     came — `files=`, and anything this module does not know. A field the
//     change names is taken out and written again at the end (`respell`); the
//     view a scene drawn afresh names (`writeView`) goes at the front instead.
//
// `navigate` is the only caller of `history.pushState` and `replaceState`, and
// the listener below the only one on `popstate`: a component that follows Back
// and Forward subscribes (`subscribe`) and is handed the address the browser
// moved to, in the order the subscriptions were made, as the browser runs its
// listeners. tests/test_ui_source.py holds the rest of ui/src to both. An
// address a link on the page names is followed the same way (`follow`): a new
// entry, handed to the subscribers as if the browser had moved there.

import { pageFrom } from './hub.js';

/** The query keys of the fields an address names. */
export const VIEW_QUERY = 'v';
export const DOC_QUERY = 'd';
export const CAMERA_QUERY = 'c';
export const FILES_QUERY = 'files';
export const FOLDER_QUERY = 'folder';
export const SPLIT_QUERY = 'split';

/** The `name` of the frame the second view lives in; inside it `window.name` is this. */
export const PANE_NAME = 'hmr-pane';

// `split=`'s value is a whole query, whose `=` and `?` an escape would hide.
const spellSplit = (value) => encodeURIComponent(value).replace(/%3D/g, '=').replace(/%3F/g, '?');

// The fields in the order they are written, each with its key and how its
// value is spelled. `c=` is eleven numbers joined by commas (`encodeCamera` in
// hub.js), which an escape would turn into `%2C`.
const FIELDS = [
  ['view', VIEW_QUERY, encodeURIComponent],
  ['doc', DOC_QUERY, encodeURIComponent],
  ['camera', CAMERA_QUERY, String],
  ['files', FILES_QUERY, encodeURIComponent],
  ['folder', FOLDER_QUERY, encodeURIComponent],
  ['split', SPLIT_QUERY, spellSplit],
];

const keyOf = (pair) => pair.split('=')[0];

/**
 * The address of `where` (`pathname`, `search`, `hash`, the browser's own by
 * default) and the history entry's `state`, read whole: the build's `pid`,
 * `slot`, `base` and `cmp` (`pageFrom`), the `path`, the query's `params` as
 * written, the `hash`, and the value of each field (`view`, `doc`,
 * `camera` — the text of `c=` —, `files`, `folder` and `split`), or null where it is
 * not there.
 */
export function parse(where = window.location, state = window.history.state) {
  const query = new URLSearchParams(where.search);
  return {
    ...pageFrom(where.pathname),
    path: where.pathname,
    params: where.search.slice(1).split('&').filter(Boolean),
    hash: where.hash,
    state,
    ...Object.fromEntries(FIELDS.map(([field, key]) => [field, query.get(key)])),
  };
}

/** The text of address `at`, from its path: what the address bar shows past the origin. */
export function format(at) {
  return `${at.path}${at.params.length ? `?${at.params.join('&')}` : ''}${at.hash}`;
}

/**
 * Address `at` with the fields `fields` names spelled anew: each one's
 * parameter taken out of the query and, where the field has a value, written
 * again after the rest, in the order of `FIELDS`; `viewFirst` puts the view
 * before the rest. Every other parameter, the path, the hash and the state stay.
 */
export function respell(at, fields, viewFirst = false) {
  const named = FIELDS.filter(([field]) => field in fields);
  const taken = named.map(([, key]) => key);
  const spelled = named.filter(([field]) => fields[field])
    .map(([field, key, spell]) => `${key}=${spell(fields[field])}`);
  const front = viewFirst ? spelled.filter((pair) => keyOf(pair) === VIEW_QUERY) : [];
  const params = [
    ...front,
    ...at.params.filter((pair) => !taken.includes(keyOf(pair))),
    ...spelled.filter((pair) => !front.includes(pair)),
  ];
  return parse({ pathname: at.path, search: params.length ? `?${params.join('&')}` : '', hash: at.hash },
    at.state);
}

/** The address at `path` naming `fields` alone, with history state `state`: one
 *  a page writes whole, which carries nothing of the address on screen but the
 *  second view's `split=`, unless `fields` names it. */
export function fresh(path, fields, state = null) {
  return respell(parse({ pathname: path, search: '', hash: '' }, state), { split: parse().split, ...fields });
}

/** What `v=` says for `view` among a build's `views`: none for the first,
 *  which an address without it opens on. */
export const viewParam = (view, views) => (views[0] && views[0].id === view ? null : view);

/** The window whose width decides the layout: the page around the frame of the
 *  second view, since a media query in the frame measures the frame. */
export const paneHost = () => (window.name === PANE_NAME && window.parent !== window ? window.parent : window);

/** Whether the window that decides the layout (`paneHost`) matches the media
 *  query `query`; false where there is no `matchMedia`. */
export const isNarrow = (query) => {
  const host = paneHost();
  return !!(host.matchMedia && host.matchMedia(query).matches);
};

/** `onChange(narrow)` on every change of `isNarrow(query)`; -> the function that
 *  stops it. In the frame of the second view it is the frame's own `resize`,
 *  since a listener on the parent's media query would outlive the frame and
 *  keep all of its page alive; the halves resize with the parent. */
export function watchNarrow(query, onChange) {
  if (paneHost() !== window) {
    let was = isNarrow(query);
    const onResize = () => {
      const now = isNarrow(query);
      if (now !== was) onChange(now);
      was = now;
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }
  if (!window.matchMedia) return () => {};
  const list = window.matchMedia(query);
  const onEvent = (event) => onChange(event.matches);
  list.addEventListener('change', onEvent);
  return () => list.removeEventListener('change', onEvent);
}

// In the frame of the second view, tell the page around it the query now on
// screen, which that page keeps in its own `split=`.
function tellParent() {
  const host = paneHost();
  if (host !== window) host.postMessage({ hmrPane: window.location.search }, window.location.origin);
}

/** Address `at` in the address bar: a new entry of the browser's history with
 *  `push`, else the entry on screen rewritten, either with `at.state`. */
export function navigate(at, { push = false } = {}) {
  window.history[push ? 'pushState' : 'replaceState'](at.state, '', format(at));
  tellParent();
}

const listeners = new Set();

/** Hand `listener` the address the browser moves to on Back and Forward, after
 *  the listeners subscribed before it. One subscribed twice is called once. */
export function subscribe(listener) {
  listeners.add(listener);
}

/** Stop handing addresses to `listener`; one never subscribed is no error. */
export function unsubscribe(listener) {
  listeners.delete(listener);
}

/** The listeners subscribed now, in the order they are called: what the tests'
 *  check reads to find one a test left behind (ui/tests/addressguard.js). */
export function subscribers() {
  return [...listeners];
}

// Every subscriber is handed the same reading. One unsubscribed during the
// round is left out and one subscribed during it waits for the next, as the
// browser does with listeners removed and added while an event is dispatched.
// One that throws does not stop the rest, as one browser listener throwing does
// not stop the next: its error is thrown again from a microtask of its own,
// where it is reported as uncaught.
function handOn() {
  const at = parse();
  for (const listener of [...listeners]) {
    if (!listeners.has(listener)) continue;
    try {
      listener(at);
    } catch (error) {
      queueMicrotask(() => { throw error; });
    }
  }
  tellParent();
}

window.addEventListener('popstate', handOn);

/** Address `at` as a step of the browser's history the page takes itself and
 *  follows as it follows Back and Forward: a new entry with `at.state`, then
 *  handed to the subscribers. What a link naming one of the page's own
 *  addresses does (`docLinks` in DocumentView.jsx). */
export function follow(at) {
  navigate(at, { push: true });
  handOn();
}
