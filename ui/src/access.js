// What the account's role on a project lets a page do. `builds.json` carries
// the role (`role`: `read`, `write` or `admin`); the hub decides every request
// on its own, so what is drawn here is a hint, not a guard.

import React from 'react';

/** The words on a control a `read` account may not use: its tooltip, and the
 *  hint on a row that has no room for a tooltip. */
export const READ_ONLY = 'Read-only access';

/** The line under a Share link while guest view is off (`guest: false` on
 *  builds.json). */
export const GUEST_OFF_HINT = 'Guest view is off: without an account this link shows “not found”. '
  + 'Turn it on in Access.';

/** The roles that may write: everything the hub's `write` routes take. */
export const roleWrites = (role) => role === 'write' || role === 'admin';

/**
 * How a page is drawn for this reader.
 *
 * `token` is the one stored in the browser; `role` what `builds.json` said of
 * it (null while it is unread or where it could not be read); `roleless`
 * whether `builds.json` answered 404 under that token — an account with no role
 * here, on a page opened by somebody else's link. That reader is drawn as one
 * with no token at all, so the `token` handed down is null; the header still
 * says `View only` for both. `readOnly` is a `read` account: the controls that
 * write stay where they are, grey.
 */
export function accessOf({ token, role, roleless }) {
  const held = token && !roleless ? token : null;
  return { token: held, readOnly: !!held && role === 'read' };
}

/** What the controls that write read, so that a deep component such as the
 *  rename pencil needs no prop from every page above it. */
export const AccessContext = React.createContext({ readOnly: false });
