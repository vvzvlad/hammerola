// Text into the clipboard, with the words a button says about how it went.
// Shared by the front page's blocks and the admin's accounts window.

/**
 * What the copy button says once it knows, keyed by what happened.
 *
 * `none`: `navigator.clipboard` is absent in an insecure context, such as a hub
 * on plain http on a local network. The button must not claim a copy then.
 */
export const COPY_LABELS = { done: 'Copied', failed: 'Copy failed', none: 'Copy by hand' };

/**
 * The lines into the clipboard, in one piece; resolves to a key of COPY_LABELS
 * for every outcome and never rejects.
 */
export function copyLines(lines) {
  const clipboard = typeof navigator === 'undefined' ? null : navigator.clipboard;
  if (!clipboard || typeof clipboard.writeText !== 'function') return Promise.resolve('none');
  return clipboard.writeText(lines.join('\n')).then(
    () => 'done',
    // Rejected: the document was not focused or permission was refused.
    () => 'failed',
  );
}
