// The Access window of a project: who has a role on it. Opened by the header's
// Access (Header.jsx, BuildPage.jsx) for an account with `write` and for the
// hub's admin; the hub refuses everyone else (`GET …/members` is a `write`
// route), and the header has the item grey for `read`.
//
// Over the list is the Guest view switch: on, anybody holding a link sees the
// model without an account (`guest` of the same answer); a change is a POST at
// once, like a role's.
//
// A role is `read` (clone) or `write` (clone and push, and hand out roles); the
// hub's admin has every project and is named in a line above the list, not in
// it. Changing a role is a POST at once, Remove a DELETE, Add a POST for the
// login typed. Accounts are not listed here: only the hub's admin makes them
// (accountswindow.jsx), so a login that is not one answers 404.
//
// A member may take away their own role or lower it to `read`. The list the
// hub then answers is a refusal (404 with no role, 403 as a reader): the window
// says so in one line and asks the page to read `builds.json` again
// (`onChanged`), so the header turns to `View only` or the page to the view of
// somebody with no role.

import React from 'react';

import { closeOnEscape, NO_ANSWER } from './dialog.js';
import { AccountRefused, loadMembers, removeMember, setGuestView, setMember } from './hub.js';
import { CHECK, DIALOG_BOX, DIALOG_BUTTON, DIALOG_FIELD, DIALOG_OVERLAY } from './panelstyle.js';
import { css, SANS } from './style.jsx';

/** The two roles, as the dropdown says them. */
export const ROLE_LABELS = Object.freeze({ read: 'Read (clone)', write: 'Write (clone and push)' });

/** What Add says when the hub has no such account. */
export const NO_SUCH_ACCOUNT = 'No such account; the hub\'s admin creates accounts';

/** The hub's own text for a login it has no account for (`NO_SUCH_ACCOUNT_ERROR`
 *  in src/app.py); the one 404 of Add that means it. */
export const NO_SUCH_ACCOUNT_ERROR = 'no such account';

/** The switch's label. */
export const GUEST_LABEL = 'Guest view — anyone with a link sees the model, without an account';

/** What the window says once the account can no longer list the members. */
export const LOST_ACCESS = 'You no longer manage access to this project';

/** The line over the list. */
export const adminLine = (login) => `The hub's admin (${login}) has access to every project`;

/**
 * What to say of a call that failed: the hub's own sentence for an answer it
 * gave, `NO_SUCH_ACCOUNT` for Add's answer that the login has no account, and
 * for no answer at all one line about the hub. `adding` is whether the call
 * was Add.
 */
export function accessTrouble(error, adding) {
  if (!(error instanceof AccountRefused)) return NO_ANSWER;
  return adding && error.status === 404 && error.message === NO_SUCH_ACCOUNT_ERROR
    ? NO_SUCH_ACCOUNT : error.message;
}

/** Whether the list of members was refused for want of a role to read it with. */
const lostAccess = (error) => error instanceof AccountRefused && (error.status === 404 || error.status === 403);

// The role dropdown is drawn as the Login field is. A native select is grey
// and bevelled in Safari and as wide as the option chosen, so its own look is
// turned off and the arrow is drawn over it. A member's row and the Add row are
// built alike (`ROW`, `ROW_FIRST`), so their dropdowns line up in columns.
const SELECT_BOX = 'position:relative;flex:1 0 184px';
// A row: the login, the dropdown, the button. When the three do not fit (a
// phone), the login takes a line of its own and the dropdown and the button go
// under it, the dropdown filling the line, rather than the login squeezing to a
// few letters.
const ROW = 'display:flex;flex-wrap:wrap;align-items:center;gap:8px';
const ROW_FIRST = 'flex:1 1 120px;min-width:0';
const SELECT = `${DIALOG_FIELD};width:100%;padding-right:28px;appearance:none;-webkit-appearance:none;`
  + `font:500 12px ${SANS};cursor:pointer`;
const ARROW = 'position:absolute;right:10px;top:50%;transform:translateY(-50%);pointer-events:none;'
  + 'display:flex;color:var(--text-soft)';
// Remove and Add, one width, so the dropdowns over them end at one edge.
const ROW_BUTTON = `${DIALOG_BUTTON};flex:none;width:80px;box-sizing:border-box;justify-content:center`;
// The switch's label may take two lines; the box stays by the first one.
const GUEST = `display:flex;align-items:flex-start;gap:8px;font:500 12.5px/18px ${SANS};cursor:pointer`;

/** A role dropdown. `disabled` while a change is on its way. */
const roleSelect = (value, disabled, onChange) => (
  <div style={css(SELECT_BOX)}>
    <select value={value} disabled={disabled} style={css(SELECT)} onChange={(event) => onChange(event.target.value)}>
      {Object.keys(ROLE_LABELS).map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
    </select>
    <span style={css(ARROW)}>
      <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d="M4 6l4 4 4-4" />
      </svg>
    </span>
  </div>
);

/**
 * The window. Props: `pid`, `token` (the account's, which the hub reads the
 * role off), `onClose()`, `onChanged()`, called when a change of this
 * window took the account's own access away, and `onGuest()`, called after the
 * guest view switch changed (the Share window reads it off `builds.json`).
 * Escape and a click outside the
 * card close it.
 */
export class AccessWindow extends React.Component {
  state = { list: null, failed: '', busy: false, login: '', role: 'read', lost: false };

  componentDidMount() {
    this.gone = false;
    this.stopEscape = closeOnEscape(() => this.props.onClose());
    this.load();
  }

  componentWillUnmount() {
    this.stopEscape();
    this.gone = true;
  }

  /**
   * The members, read again; what the hub holds is what is drawn. `afterChange`
   * is a read that follows a change made here: a refusal then means the change
   * took this account's own access, which is not a failure to show in red.
   */
  load = (afterChange = false) => loadMembers(this.props.token, this.props.pid).then(
    (list) => { if (!this.gone) this.setState({ list, failed: '' }); },
    (error) => {
      if (afterChange && lostAccess(error)) {
        if (!this.gone) this.setState({ list: null, failed: '', lost: true });
        this.props.onChanged();
        return;
      }
      if (!this.gone) this.setState({ failed: accessTrouble(error, false) });
    },
  );

  /** One change to the roles, then the list again. One at a time. */
  async change(call, adding) {
    if (this.state.busy) return false;
    this.setState({ busy: true, failed: '' });
    try {
      await call();
    } catch (error) {
      if (!this.gone) this.setState({ busy: false, failed: accessTrouble(error, adding) });
      return false;
    }
    if (!this.gone) this.setState({ busy: false });
    await this.load(true);
    return true;
  }

  /** Immediately, as the box is ticked. */
  setGuest = async (on) => {
    const done = await this.change(() => setGuestView(this.props.token, this.props.pid, on), false);
    if (done) this.props.onGuest();
    return done;
  };

  /** Immediately, as the dropdown changes. */
  setRole = (login, role) => this.change(
    () => setMember(this.props.token, this.props.pid, login, role), false);

  remove = (login) => this.change(
    () => removeMember(this.props.token, this.props.pid, login), false);

  add = async () => {
    const login = this.state.login.trim();
    if (!login) return;
    const added = await this.change(
      () => setMember(this.props.token, this.props.pid, login, this.state.role), true);
    if (added && !this.gone) this.setState({ login: '' });
  };

  row(member) {
    return (
      <div key={member.login} style={css(ROW)}>
        <span style={css(`${ROW_FIRST};overflow:hidden;text-overflow:ellipsis;font:500 12.5px ${SANS}`)}>
          {member.login}
        </span>
        {roleSelect(member.role, this.state.busy, (role) => this.setRole(member.login, role))}
        <div onClick={() => this.remove(member.login)} style={css(`${ROW_BUTTON};color:var(--danger)`)}>Remove</div>
      </div>
    );
  }

  render() {
    const { list, failed, login, role, lost } = this.state;
    return (
      <div onClick={this.props.onClose} style={css(DIALOG_OVERLAY)}>
        <div onClick={(event) => event.stopPropagation()} style={css(DIALOG_BOX)}>
          <div style={css(`font:700 15px ${SANS}`)}>Access</div>
          {list && (
            <div style={css(`font:400 12px/1.6 ${SANS};color:var(--text-muted)`)}>{adminLine(list.admin)}</div>
          )}
          {list && (
            <label style={css(GUEST)}>
              <input type="checkbox" checked={!!list.guest} disabled={this.state.busy} style={css(`${CHECK};margin-top:2px`)}
                     onChange={(event) => this.setGuest(event.target.checked)} />
              {GUEST_LABEL}
            </label>
          )}
          {list && list.members.map((member) => this.row(member))}
          {list && !list.members.length && (
            <div style={css(`font:400 12px ${SANS};color:var(--text-muted)`)}>Nobody else has a role on this project.</div>
          )}
          {lost && (
            <div style={css(`font:400 12px ${SANS};color:var(--text-muted)`)}>{LOST_ACCESS}</div>
          )}
          <div style={css(lost ? 'display:none' : `${ROW};margin-top:6px`)}>
            <input type="text" placeholder="Login" value={login} autoComplete="off" spellCheck="false"
                   onChange={(event) => this.setState({ login: event.target.value })}
                   onKeyDown={(event) => { if (event.key === 'Enter') this.add(); }}
                   style={css(`${DIALOG_FIELD};${ROW_FIRST}`)} />
            {roleSelect(role, false, (value) => this.setState({ role: value }))}
            <div onClick={this.add} style={css(ROW_BUTTON)}>Add</div>
          </div>
          <div style={css(failed ? `font:400 11px/1.5 ${SANS};color:var(--danger)` : 'display:none')}>{failed}</div>
          <div style={css('display:flex;justify-content:flex-end')}>
            <div onClick={this.props.onClose} style={css(DIALOG_BUTTON)}>Close</div>
          </div>
        </div>
      </div>
    );
  }
}
