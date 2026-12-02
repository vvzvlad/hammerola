// The Accounts window of the front page: the hub's accounts, for the hub's
// admin alone (the account menu's `Accounts`, HammerolaEntry.jsx; the routes
// are `admin` routes). It lists them, makes a new one, resets a password and
// deletes an account.
//
// A new account and a reset both answer with a ONE-TIME password, which the hub
// shows once and to the admin only. It is drawn as the link the person opens
// (`oneTimeLink`) with Copy, and the bare password under it. The admin's own
// account has no Delete: the hub refuses it, and the next start would make it
// again.

import React from 'react';

import { copyLines, COPY_LABELS } from './copytext.js';
import { closeOnEscape, NO_ANSWER } from './dialog.js';
import {
  AccountRefused, createAccount, deleteAccount, loadAccounts, oneTimeLink, resetAccountPassword,
} from './hub.js';
import {
  ACCENT_MONO, BODY_SANS, DIALOG_BOX, DIALOG_BTN, DIALOG_BUTTON, DIALOG_FIELD, DIALOG_OVERLAY, DANGER, NOTE_BOX, SUNKEN,
} from './panelstyle.js';
import { css, MONO, SANS } from './style.jsx';

/** What the field for a new login says it is for. */
export const LOGIN_HINT = 'For Google sign-in, the person\'s Google address';

/** Under the link of a one-time password. */
export const sendLine = (login) => `Send this link to ${login}; it works until the first sign-in`;

/** The roles of one account, `pid: role` each, or what stands for none. */
export const projectsLine = (projects) => {
  const held = Object.keys(projects || {}).sort();
  return held.length ? held.map((pid) => `${pid}: ${projects[pid]}`).join(', ') : 'no projects';
};

/** What to say of a failed call: the hub's own sentence, or one line for no answer. */
export const accountsTrouble = (error) => (error instanceof AccountRefused ? error.message : NO_ANSWER);

const SMALL = `${DIALOG_BUTTON};height:28px;padding:0 10px;font:600 11.5px ${SANS}`;

/**
 * The window. Props: `token` (the admin's), `admin` (the admin's login, whose
 * row has no Delete) and `onClose()`. Escape and a click outside the card close
 * it. `confirm` is `{kind: 'reset' | 'delete', login}` while one is asked, and
 * `issued` the one-time password on screen, `{login, password}`.
 */
export class AccountsWindow extends React.Component {
  state = {
    list: null, failed: '', busy: false, login: '', confirm: null, typed: '', issued: null, copied: '',
  };

  componentDidMount() {
    this.gone = false;
    this.stopEscape = closeOnEscape(() => this.props.onClose());
    this.load();
  }

  componentWillUnmount() {
    this.stopEscape();
    this.gone = true;
  }

  load = () => loadAccounts(this.props.token).then(
    (list) => { if (!this.gone) this.setState({ list }); },
    (error) => { if (!this.gone) this.setState({ failed: accountsTrouble(error) }); },
  );

  /** One call, then the list again; its answer is `{login, password}` or nothing. One at a time. */
  async run(call, patch) {
    if (this.state.busy) return;
    this.setState({ busy: true, failed: '' });
    let answer;
    try {
      answer = await call();
    } catch (error) {
      if (!this.gone) this.setState({ busy: false, failed: accountsTrouble(error), confirm: null });
      return;
    }
    if (this.gone) return;
    this.setState({
      busy: false, confirm: null, typed: '', copied: '',
      issued: answer && answer.password ? { login: answer.login, password: answer.password } : null,
      ...patch,
    });
    await this.load();
  }

  create = () => {
    const login = this.state.login.trim();
    if (!login) return Promise.resolve();
    return this.run(() => createAccount(this.props.token, login), { login: '' });
  };

  /** The confirmed one of the two. */
  proceed = () => {
    const { confirm, typed } = this.state;
    if (!confirm) return Promise.resolve();
    if (confirm.kind === 'reset') return this.run(() => resetAccountPassword(this.props.token, confirm.login));
    if (typed.trim() !== confirm.login) return Promise.resolve();
    return this.run(() => deleteAccount(this.props.token, confirm.login), { issued: null });
  };

  copy = () => copyLines([oneTimeLink(this.state.issued.login, this.state.issued.password)])
    .then((copied) => { if (!this.gone) this.setState({ copied }); });

  ask = (kind, login) => this.setState({ confirm: { kind, login }, typed: '', failed: '' });

  row(account) {
    const { login } = account;
    return (
      <div key={login} style={css(`display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--line-soft)`)}>
        <div style={css('flex:1;min-width:0;display:flex;flex-direction:column;gap:2px')}>
          <span style={css(`font:600 12.5px ${MONO};overflow:hidden;text-overflow:ellipsis`)}>{login}</span>
          <span style={css(BODY_SANS + ';margin-top:0')}>
            {[account.one_time ? 'one-time password pending' : '', account.has_token ? 'has token' : '',
              projectsLine(account.projects)].filter(Boolean).join(' · ')}
          </span>
        </div>
        <div onClick={() => this.ask('reset', login)} style={css(SMALL)}>Reset password</div>
        {login !== this.props.admin && (
          <div onClick={() => this.ask('delete', login)} style={css(`${SMALL};color:var(--danger)`)}>Delete</div>
        )}
      </div>
    );
  }

  /** The one-time password on screen: the link, Copy, the password, who gets it. */
  drawIssued() {
    const { login, password } = this.state.issued;
    return (
      <div style={css(`${NOTE_BOX}${SUNKEN};margin-top:0;display:flex;flex-direction:column;gap:8px`)}>
        <span style={css(`font:500 11.5px ${MONO};word-break:break-all`)}>{oneTimeLink(login, password)}</span>
        <div style={css('display:flex;align-items:center;gap:8px')}>
          <div onClick={this.copy} style={css(SMALL)}>{COPY_LABELS[this.state.copied] || 'Copy'}</div>
          <span style={css(ACCENT_MONO)}>{password}</span>
        </div>
        <span style={css(BODY_SANS + ';margin-top:0')}>{sendLine(login)}</span>
      </div>
    );
  }

  drawConfirm() {
    const { confirm, typed, busy } = this.state;
    const reset = confirm.kind === 'reset';
    const armed = reset || typed.trim() === confirm.login;
    return (
      <div style={css(`${NOTE_BOX}${DANGER};margin-top:0;display:flex;flex-direction:column;gap:8px`)}>
        <span style={css(`font:400 12px/1.6 ${SANS}`)}>
          {reset
            ? `${confirm.login} signs in again with a new one-time password; the old one stops working.`
            : `${confirm.login} loses every role. Type the login to confirm.`}
        </span>
        {!reset && (
          <input type="text" value={typed} placeholder="login" autoComplete="off" spellCheck="false"
                 onChange={(event) => this.setState({ typed: event.target.value })}
                 onKeyDown={(event) => { if (event.key === 'Enter') this.proceed(); }}
                 style={css(`${DIALOG_FIELD};width:100%`)} />
        )}
        <div style={css('display:flex;justify-content:flex-end;gap:8px')}>
          <div onClick={() => this.setState({ confirm: null })} style={css(DIALOG_BUTTON)}>Cancel</div>
          <div onClick={armed && !busy ? this.proceed : undefined}
               style={css(`${DIALOG_BTN}font:600 12px ${SANS};user-select:none;`
                 + (armed ? 'border:1px solid var(--danger-line);background:var(--danger-bg);color:var(--danger);cursor:pointer'
                   : `${SUNKEN};color:var(--text-faint);cursor:default`))}>
            {reset ? 'Reset password' : 'Delete'}
          </div>
        </div>
      </div>
    );
  }

  render() {
    const { list, failed, login, confirm, issued } = this.state;
    return (
      <div onClick={this.props.onClose} style={css(DIALOG_OVERLAY)}>
        <div onClick={(event) => event.stopPropagation()} style={css(DIALOG_BOX)}>
          <div style={css(`font:700 15px ${SANS}`)}>Accounts</div>
          {list && list.map((account) => this.row(account))}
          {confirm && this.drawConfirm()}
          {issued && this.drawIssued()}
          <div style={css('display:flex;align-items:center;gap:8px;margin-top:6px')}>
            <input type="text" placeholder="Login" title={LOGIN_HINT} value={login} autoComplete="off" spellCheck="false"
                   onChange={(event) => this.setState({ login: event.target.value })}
                   onKeyDown={(event) => { if (event.key === 'Enter') this.create(); }}
                   style={css(`${DIALOG_FIELD};flex:1;min-width:0`)} />
            <div onClick={this.create} style={css(DIALOG_BUTTON)}>New account</div>
          </div>
          <span style={css(BODY_SANS + ';margin-top:0')}>{LOGIN_HINT}</span>
          <div style={css(failed ? `font:400 11px/1.5 ${SANS};color:var(--danger)` : 'display:none')}>{failed}</div>
          <div style={css('display:flex;justify-content:flex-end')}>
            <div onClick={this.props.onClose} style={css(DIALOG_BUTTON)}>Close</div>
          </div>
        </div>
      </div>
    );
  }
}
