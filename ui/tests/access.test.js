// Roles on the pages: who is drawn with which controls working, what the hub's
// two 403s say, the one-time link, and the calls of the Access window.
//
// Nothing is rendered (the arrangement of this directory): the page is the real
// prototype over a state written by hand, and `headerView` and `computed()` are
// read for the values they hand the markup. How a grey control LOOKS is checked
// by eye (AGENTS.md); what is pinned here is that it is grey for the right
// readers and does nothing for them.

import { afterEach, describe, expect, it, vi } from 'vitest'

import { READ_ONLY, accessOf } from '../src/access.js'
import {
  AccessWindow, LOST_ACCESS, NO_SUCH_ACCOUNT, NO_SUCH_ACCOUNT_ERROR, accessTrouble,
} from '../src/accesswindow.jsx'
import { AccountsWindow, projectsLine, sendLine } from '../src/accountswindow.jsx'
import { headerView } from '../src/Header.jsx'
import HammerolaViewer from '../src/HammerolaViewer.jsx'
import {
  AccountRefused, READ_ONLY_ERROR, Unauthorized, askHub, hubTrouble, loadBuilds, loadMembers, oneTimeLink,
  removeMember, setMember, startCompare,
} from '../src/hub.js'
import { LOCKED } from '../src/panelstyle.js'
import { addNode, emptyProposal } from '../src/proposal.js'
import { revisionView } from '../src/revisionview.js'
import { makeComponent } from './component.js'

const reply = (status, body) => ({
  status, ok: status >= 200 && status < 300,
  json: async () => body,
  clone() { return this },
})

afterEach(() => { vi.unstubAllGlobals() })

describe('how a page is drawn for the role builds.json named', () => {
  it('takes write and admin as editors and read as read-only', () => {
    expect(accessOf({ token: 't', role: 'write', roleless: false })).toEqual({ token: 't', readOnly: false })
    expect(accessOf({ token: 't', role: 'admin', roleless: false })).toEqual({ token: 't', readOnly: false })
    expect(accessOf({ token: 't', role: 'read', roleless: false })).toEqual({ token: 't', readOnly: true })
  })

  it('draws a token that builds.json answered 404 to as no token', () => {
    expect(accessOf({ token: 't', role: null, roleless: true })).toEqual({ token: null, readOnly: false })
  })

  it('leaves a role not yet read, and a reader with no token, as they were', () => {
    expect(accessOf({ token: 't', role: null, roleless: false })).toEqual({ token: 't', readOnly: false })
    expect(accessOf({ token: null, role: null, roleless: false })).toEqual({ token: null, readOnly: false })
  })

  it('reads the 404 off loadBuilds as a status', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(404, { error: 'not found' })))
    await expect(loadBuilds('t', '')).rejects.toMatchObject({ status: 404 })
  })
})

describe('the header', () => {
  const draw = (readOnly, token = 't') => headerView({}, {
    meta: { title: 'x' }, token, readOnly, theme: 'light', builds: null, parts: { toast() {} },
  }, {
    stop: (fn) => fn, setState() {}, shutPage() {}, onToken() {}, onTheme() {},
    onRename() {}, onFiles() {}, onAccess: vi.fn(),
  })

  it('says Editing on for write and View only for read and for no token', () => {
    expect(draw(false).tokenLabel).toBe('Editing on')
    expect(draw(true).tokenLabel).toBe('View only')
    expect(draw(false, null).tokenLabel).toBe('View only')
  })

  it('has Access working for write and grey with the reason for read', () => {
    expect(draw(false).openAccess).toBeTypeOf('function')
    expect(draw(false).accessShown).toBe(true)
    const grey = draw(true)
    expect(grey.accessShown).toBe(true)
    expect(grey.openAccess).toBeUndefined()
    expect(grey.accessTitle).toBe(READ_ONLY)
  })

  it('has no Access at all without a token', () => {
    expect(draw(false, null).accessShown).toBe(false)
  })
})

describe('the model page for a read account', () => {
  const page = (readOnly) => makeComponent(HammerolaViewer, { props: { readOnly } })

  it('keeps Comment and Add primitive where they are, grey, with the reason, and does nothing', () => {
    const c = page(true).computed()
    for (const [door, style, title] of [
      ['tComment', 'commentBtnStyle', 'commentTitle'], ['tProposal', 'proposalBtnStyle', 'proposalTitle'],
    ]) {
      expect(c[door]).toBeUndefined()
      expect(c[style]).not.toContain('display:none')
      expect(c[style]).not.toContain('pointer-events:none')
      expect(c[title]).toBe(READ_ONLY)
    }
  })

  it('leaves them working for write', () => {
    const c = page(false).computed()
    expect(c.tComment).toBeTypeOf('function')
    expect(c.tProposal).toBeTypeOf('function')
    expect(c.commentTitle).toBe('Comment')
  })

  it('does not save a proposal', () => {
    const c = page(true)
    c.state.proposalHeld = true
    c.postProposal = vi.fn()
    c.saveProposal({ id: 'x', nodes: [{ id: 'a' }] })
    expect(c._proposalSave).toBeUndefined()
  })
})

describe('the hub\'s two 403s', () => {
  it('shows the role refusal as the hub\'s sentence, not as a refused token', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(403, { error: READ_ONLY_ERROR })))
    const { response } = await askHub('/x', 't')
    expect(hubTrouble(response, 200, 'failed')).toBe(READ_ONLY_ERROR)
  })

  it('makes a request that goes through `guarded` fail with the hub\'s sentence, not as a refused token', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(403, { error: READ_ONLY_ERROR })))
    const refused = await startCompare('p', 'a', 'b', 'assembled', 't').catch((error) => error)
    expect(refused).not.toBeInstanceOf(Unauthorized)
    expect(refused.message).toBe(READ_ONLY_ERROR)
    vi.stubGlobal('fetch', vi.fn(async () => reply(403, { error: 'invalid or missing X-Hammerola-Token' })))
    await expect(startCompare('p', 'a', 'b', 'assembled', 't')).rejects.toBeInstanceOf(Unauthorized)
  })

  it('still shows any other 403 as a refused token', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(403, { error: 'invalid or missing X-Hammerola-Token' })))
    const { response } = await askHub('/x', 't')
    expect(hubTrouble(response, 200, 'failed')).toBe('The hub refused the token')
    expect(hubTrouble({ status: 403 }, 200, 'failed')).toBe('The hub refused the token')
  })

  it('leaves the other statuses to the caller', () => {
    expect(hubTrouble({ status: 200 }, 200, 'failed')).toBeNull()
    expect(hubTrouble({ status: 500 }, 200, 'failed')).toBe('failed')
  })
})

describe('the one-time link', () => {
  it('carries the login escaped and the password as it is', () => {
    expect(oneTimeLink('a+b@example.com', 'deadbeef01234567'))
      .toBe(`${window.location.origin}/#login=a%2Bb%40example.com&otp=deadbeef01234567`)
  })

  it('names who it is for', () => {
    expect(sendLine('alice')).toBe('Send this link to alice; it works until the first sign-in')
  })

  it('lists the roles of an account', () => {
    expect(projectsLine({ b: 'write', a: 'read' })).toBe('a: read, b: write')
    expect(projectsLine({})).toBe('no projects')
  })
})

describe('the Access calls', () => {
  const calls = () => {
    const fetch = vi.fn(async () => reply(200, { admin: 'owner', members: [{ login: 'alice', role: 'read' }] }))
    vi.stubGlobal('fetch', fetch)
    return fetch
  }
  const window_ = () => {
    const w = new AccessWindow({ pid: 'p1', token: 't', onClose() {}, onChanged: vi.fn() })
    w.setState = (patch) => { w.state = { ...w.state, ...patch } }
    return w
  }

  it('reads the members', async () => {
    const fetch = calls()
    await loadMembers('t', 'p1')
    expect(fetch.mock.calls[0][0]).toBe('/api/v1/projects/p1/members')
    expect(fetch.mock.calls[0][1].method).toBe('GET')
  })

  it('changes a role at once with a POST', async () => {
    const fetch = calls()
    const w = window_()
    await w.setRole('alice', 'write')
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe('/api/v1/projects/p1/members/alice')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ role: 'write' })
    expect(init.headers['X-Hammerola-Token']).toBe('t')
    expect(fetch.mock.calls[1][0]).toBe('/api/v1/projects/p1/members')
  })

  it('removes with a DELETE', async () => {
    const fetch = calls()
    await removeMember('t', 'p1', 'a+b')
    expect(fetch.mock.calls[0][0]).toBe('/api/v1/projects/p1/members/a%2Bb')
    expect(fetch.mock.calls[0][1].method).toBe('DELETE')
  })

  it('adds the login typed with the role chosen, and clears the field', async () => {
    const fetch = calls()
    const w = window_()
    w.state = { ...w.state, login: ' bob ', role: 'write' }
    await w.add()
    expect(fetch.mock.calls[0][0]).toBe('/api/v1/projects/p1/members/bob')
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ role: 'write' })
    expect(w.state.login).toBe('')
  })

  it('says no such account in the owner\'s words for the 404 of Add, and the hub\'s sentence otherwise', async () => {
    expect(accessTrouble(new AccountRefused('no such account', 404, null), true)).toBe(NO_SUCH_ACCOUNT)
    expect(accessTrouble(new AccountRefused('the hub\'s admin has access to every project', 422, null), true))
      .toBe('the hub\'s admin has access to every project')
    expect(accessTrouble(new TypeError('offline'), true)).toMatch(/Could not reach the hub/)
    vi.stubGlobal('fetch', vi.fn(async () => reply(404, { error: 'no such account' })))
    const w = window_()
    w.state = { ...w.state, login: 'nobody' }
    await w.add()
    expect(w.state.failed).toBe(NO_SUCH_ACCOUNT)
    expect(w.state.login).toBe('nobody')
  })

  it('says no such account only for the hub\'s own text, not for any 404', () => {
    expect(NO_SUCH_ACCOUNT_ERROR).toBe('no such account')
    expect(accessTrouble(new AccountRefused('not found', 404, null), true)).toBe('not found')
  })

  /** A window whose own row is gone or lowered: the change answers 200, the list then `refusal`. */
  const losing = async (refusal, act) => {
    vi.stubGlobal('fetch', vi.fn(async (url, init) => (url.endsWith('/members') && init.method === 'GET'
      ? refusal : reply(200, {}))))
    const w = window_()
    w.state = { ...w.state, list: { admin: 'owner', members: [{ login: 'me', role: 'write' }] } }
    await act(w)
    return w
  }

  it.each([
    ['removing one\'s own row', reply(404, { error: 'not found' }), (w) => w.remove('me')],
    ['lowering oneself to Read', reply(403, { error: READ_ONLY_ERROR }), (w) => w.setRole('me', 'read')],
  ])('says so in one line and asks the page to read its role again after %s', async (_name, refusal, act) => {
    const w = await losing(refusal, act)
    expect(w.state).toMatchObject({ list: null, failed: '', lost: true })
    expect(w.props.onChanged).toHaveBeenCalledTimes(1)
    expect(LOST_ACCESS).toBe('You no longer manage access to this project')
  })

  it('shows a failed list as the hub\'s sentence when no change of this window preceded it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(403, { error: READ_ONLY_ERROR })))
    const w = window_()
    await w.load()
    expect(w.state).toMatchObject({ failed: READ_ONLY_ERROR, lost: false })
    expect(w.props.onChanged).not.toHaveBeenCalled()
  })
})

describe('the Accounts window', () => {
  const win = () => {
    const w = new AccountsWindow({ token: 't', admin: 'owner', onClose() {} })
    w.setState = (patch) => { w.state = { ...w.state, ...patch } }
    return w
  }

  it('shows the one-time password of a new account and posts the login', async () => {
    const fetch = vi.fn(async (url, init) => (init.method === 'POST'
      ? reply(200, { login: 'alice', password: 'aabbccdd11223344' }) : reply(200, [])))
    vi.stubGlobal('fetch', fetch)
    const w = win()
    w.state = { ...w.state, login: ' alice ' }
    await w.create()
    expect(fetch.mock.calls[0][0]).toBe('/api/v1/accounts')
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ login: 'alice' })
    expect(w.state.issued).toEqual({ login: 'alice', password: 'aabbccdd11223344' })
  })

  it('deletes only once the login is typed back, and not the admin\'s own row', async () => {
    const fetch = vi.fn(async () => reply(200, []))
    vi.stubGlobal('fetch', fetch)
    const w = win()
    w.ask('delete', 'alice')
    await w.proceed()
    expect(fetch).not.toHaveBeenCalled()
    w.state = { ...w.state, typed: 'alice' }
    await w.proceed()
    expect(fetch.mock.calls[0][0]).toBe('/api/v1/accounts/alice')
    expect(fetch.mock.calls[0][1].method).toBe('DELETE')

    const row = win().row({ login: 'owner', one_time: false, has_token: true, projects: {} })
    const labels = JSON.stringify(row.props.children)
    expect(labels).toContain('Reset password')
    expect(labels).not.toContain('Delete')
  })

  it('resets after a confirmation and shows the new password', async () => {
    const fetch = vi.fn(async (url, init) => (init.method === 'POST'
      ? reply(200, { login: 'alice', password: '0011223344556677' }) : reply(200, [])))
    vi.stubGlobal('fetch', fetch)
    const w = win()
    w.ask('reset', 'alice')
    await w.proceed()
    expect(fetch.mock.calls[0][0]).toBe('/api/v1/accounts/alice/password')
    expect(w.state.issued.password).toBe('0011223344556677')
  })
})

describe('the proposal panel for a read account', () => {
  const doc = addNode(emptyProposal(), {
    id: 'n1', name: 'box1', op: 'box', role: 'solid', at: [0, 0, 0], rot: [0, 0, 0], size: [20, 20, 20],
  })
  const panel = (readOnly) => {
    const c = makeComponent(HammerolaViewer, {
      props: { readOnly },
      state: { proposal: doc, proposalOff: false, proposalError: null, proposalDraft: null, sel: 'n1' },
    })
    c.removeProposal = vi.fn(async () => {})
    c.setProposal = vi.fn()
    const v = c.computed()
    return { c, v, row: v.proposalRows[0] }
  }
  const click = { stopPropagation() {}, preventDefault() {} }

  it('has no handler on remove-all, skip-all, a row\'s ×, tick and role, and each is grey with the reason', () => {
    const { c, v, row } = panel(true)
    expect([v.proposalRemove, v.proposalSkipAll, row.onRemove, row.onSkip, row.onRole]).toEqual(Array(5).fill(undefined))
    for (const title of [v.proposalRemoveTitle, v.proposalSkipTitle, row.removeTitle, row.skipTitle, row.roleTitle]) {
      expect(title).toBe(READ_ONLY)
    }
    for (const style of [v.proposalRemoveStyle, v.proposalSkipStyle, row.removeStyle, row.skipStyle, row.roleStyle]) {
      expect(style).toContain(LOCKED)
    }
    expect(c.removeProposal).not.toHaveBeenCalled()
  })

  it('keeps the eyes working', () => {
    const { row, v } = panel(true)
    expect(v.proposalEyeClick).toBeTypeOf('function')
    expect(row.onVis).toBeTypeOf('function')
  })

  it('makes every field read-only, with the reason and no handler that could commit a draft', () => {
    const { row } = panel(true)
    const fields = [row.nameField, ...row.groups.flatMap((g) => g.fields)].filter((f) => f.key !== 'n1.step')
    expect(fields.length).toBeGreaterThan(5)
    for (const f of fields) {
      expect([f.readOnly, f.title]).toEqual([true, READ_ONLY])
      expect([f.onChange, f.onBlur, f.onKeyDown, f.ref, f.onWheel]).toEqual(Array(5).fill(undefined))
      expect(f.style).toContain(LOCKED)
    }
  })

  it('leaves all of it working for write', () => {
    const { c, v, row } = panel(false)
    v.proposalRemove(click)
    expect(c.removeProposal).toHaveBeenCalled()
    row.onSkip(click)
    expect(c.setProposal).toHaveBeenCalled()
    expect([v.proposalSkipAll, row.onRemove, row.onRole]).toEqual(Array(3).fill(expect.any(Function)))
    expect(row.nameField.readOnly).toBe(false)
    expect(row.nameField.onChange).toBeTypeOf('function')
    expect(v.proposalRemoveStyle).not.toContain(LOCKED)
  })
})

describe('add to comment on the measurement chip for a read account', () => {
  const chip = (readOnly) => makeComponent(HammerolaViewer, { props: { readOnly } }).computed()

  it('stays in place, grey with the reason, and opens no composer', () => {
    const v = chip(true)
    expect(v.measAdd).toBeUndefined()
    expect(v.measAddStyle).toContain(LOCKED)
    expect(v.measAddStyle).not.toContain('display:none')
    expect(v.measAddTitle).toBe(READ_ONLY)
  })

  it('is a working link for write', () => {
    const v = chip(false)
    expect(v.measAdd).toBeTypeOf('function')
    expect(v.measAddStyle).not.toContain(LOCKED)
  })
})

describe('the Share icon of a revision row for a read account', () => {
  const INFO = { has_dev: false, latest: 'a'.repeat(40), builds: [{ commit: 'b'.repeat(40), built: '2026-12-01T10:00:00Z' }] }
  const rows = (readOnly) => revisionView({ cmp: [], tagsOnly: false }, INFO, {
    stop: (fn) => fn, commitOf: (id) => id, toggleCmp() {}, pick() {}, toggleTags() {},
    share: vi.fn(), readOnly,
  }).revRows

  it('stays on every row, grey with the reason, and does not open the window', () => {
    for (const row of rows(true)) {
      expect(row.onShare).toBeUndefined()
      expect(row.shareTitle).toBe(READ_ONLY)
      expect(row.shareIconStyle).toContain(LOCKED)
    }
  })

  it('opens the window for write', () => {
    const [row] = rows(false)
    expect(row.onShare).toBeTypeOf('function')
    expect(row.shareTitle).toBe('Share')
  })

  it('is handed the role by the header', () => {
    const view = (readOnly) => headerView({}, {
      meta: { title: 'x' }, token: 't', readOnly, theme: 'light', builds: INFO,
      parts: { toast() {}, revisions: { commitOf: (id) => id, share: vi.fn() } },
    }, { stop: (fn) => fn, setState() {}, shutPage() {}, onToken() {}, onTheme() {}, onRename() {}, onFiles() {}, onAccess() {} })
    expect(view(true).revRows.map((r) => r.onShare)).toEqual([undefined, undefined])
    expect(view(false).revRows.map((r) => typeof r.onShare)).toEqual(['function', 'function'])
  })
})
