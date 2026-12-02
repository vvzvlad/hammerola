// What the two windows over the page (Access, Accounts) say and do alike.

/** One line for a call that got no answer from the hub. */
export const NO_ANSWER = 'Could not reach the hub. Try again in a moment.';

/**
 * Closes the window on Escape for as long as it is mounted. Call it in
 * `componentDidMount` and keep what it returns for `componentWillUnmount`.
 */
export function closeOnEscape(onClose) {
  const onKey = (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    onClose();
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}
