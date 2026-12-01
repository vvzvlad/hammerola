// The other half of a split page (BuildPage.jsx): the window a link between
// the two halves is sent to and heard from. In the frame it is the page around
// it, on the outer page the frame's window, and with no second half none.
// A link is one plain value, `{ design, kind, value }` (KicadView.jsx), carried
// as `hmrLink` of a message between two windows of one origin.

import { PANE_NAME, paneHost } from './address.js';

/** The other half's window, or null where there is none. */
export function peerWindow() {
  const host = paneHost();
  if (host !== window) return host;
  const frame = document.querySelector(`iframe[name="${PANE_NAME}"]`);
  return frame ? frame.contentWindow : null;
}

/** Send `link` to the other half, if there is one. */
export function tellPeer(link) {
  const peer = peerWindow();
  if (peer) peer.postMessage({ hmrLink: link }, window.location.origin);
}

/** Hand `listener` every link the other half sends; -> the function that stops it. */
export function listenPeer(listener) {
  const onMessage = (event) => {
    if (event.data && event.data.hmrLink && event.source === peerWindow()) listener(event.data.hmrLink);
  };
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}
