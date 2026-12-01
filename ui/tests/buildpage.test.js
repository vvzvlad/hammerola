// The build page's root (BuildPage.jsx): the header over the page the build
// has, and what belongs to neither handed down to both as props.
//
// Read off the element tree `render()` returns (`eltree.js`), on an instance
// whose state is written in place: nothing is mounted. A prop BuildPage does
// not hand down reaches nobody, and a page drawn without it still renders.

import { describe, expect, it, onTestFinished, vi } from 'vitest'

vi.mock('../src/hub.js', async (importOriginal) => ({
  ...(await importOriginal()),
  loadBuilds: vi.fn(),
}))

import { PANE_NAME } from '../src/address.js'
import BuildPage from '../src/BuildPage.jsx'
import DocShell from '../src/DocShell.jsx'
import HammerolaViewer from '../src/HammerolaViewer.jsx'
import Header from '../src/Header.jsx'
import { DEFAULT_VARIANT, loadBuilds } from '../src/hub.js'
import { guardSubscribers } from './addressguard.js'
import { collect } from './eltree.js'

guardSubscribers()

const MODEL = { project: 'fixture', title: 'Fixture', commit: 'abc1234', parts: {}, views: [] }
const DOCUMENTS = { ...MODEL, kind: 'documents', documents: [] }
const LIST = { has_dev: false, latest: null, builds: [] }

/** BuildPage over `meta`, holding a token, the dark theme and the variant's
 *  list, and what it drew: the header and the page. */
function drawn(meta) {
  const b = new BuildPage({ meta })
  Object.assign(b.state, { token: 'sekrit', theme: 'dark', builds: LIST })
  const [header, page] = collect(b.render(),
    (el) => ([Header, DocShell, HammerolaViewer].includes(el.type) ? el : undefined))
  return { b, header, page }
}

describe('the build page', () => {
  it('draws the documents page for `kind: documents` and the model\'s page otherwise, under one header', () => {
    for (const [meta, Page] of [[DOCUMENTS, DocShell], [MODEL, HammerolaViewer]]) {
      const { header, page } = drawn(meta)
      expect([header.type, page.type]).toEqual([Header, Page])
    }
  })

  it('hands either page the build, the token, the theme, the list and its doors', () => {
    for (const meta of [MODEL, DOCUMENTS]) {
      const { b, page } = drawn(meta)
      expect([page.props.meta, page.props.token, page.props.theme, page.props.builds])
        .toEqual([meta, 'sekrit', 'dark', LIST])
      for (const door of ['onBuild', 'onHeader', 'shutHeader', 'onRename']) {
        expect(page.props[door], door).toBe(b[door])
      }
    }
  })

  it('hands the header the same, the page to read and the page\'s menus to shut', () => {
    for (const meta of [MODEL, DOCUMENTS]) {
      const { b, header } = drawn(meta)
      expect([header.props.meta, header.props.token, header.props.theme, header.props.builds])
        .toEqual([meta, 'sekrit', 'dark', LIST])
      for (const door of ['parts', 'shutPage', 'onToken', 'onTheme', 'onRename', 'onFiles']) {
        expect(header.props[door], door).toBe(b[door])
      }
    }
  })

  it('hands both whether the strip of projects is drawn, as this browser chose it, and stores the page\'s flip', () => {
    // One answer for the header that draws the strip and the Settings row that
    // ticks it, read from storage and written back there. The storage double is
    // required: this runner has no `localStorage`, and store.js reads its
    // absence as "nothing chosen", which is the very answer under test.
    const cells = new Map([['hammerola.tab_strip', 'on']])
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k) => (cells.has(k) ? cells.get(k) : null),
        setItem: (k, v) => { cells.set(k, String(v)) },
        removeItem: (k) => { cells.delete(k) },
      },
      configurable: true, writable: true,
    })
    onTestFinished(() => { delete globalThis.localStorage })

    const { b, header, page } = drawn(MODEL)
    expect([header.props.tabStrip, page.props.tabStrip]).toEqual([true, true])
    expect(page.props.onTabStrip).toBe(b.onTabStrip)

    b.setState = (patch) => Object.assign(b.state, patch)
    b.onTabStrip(false)
    expect(cells.get('hammerola.tab_strip')).toBe('off')
    const [after, pageAfter] = collect(b.render(),
      (el) => ([Header, HammerolaViewer].includes(el.type) ? el : undefined))
    expect([after.props.tabStrip, pageAfter.props.tabStrip]).toEqual([false, false])
  })

  it('reads the variant\'s list with the token on mount, and redraws the header over the page now there', async () => {
    loadBuilds.mockReset()
    loadBuilds.mockResolvedValue(LIST)
    const b = new BuildPage({ meta: MODEL })
    b.state.token = 'sekrit'
    b.setState = (patch) => Object.assign(b.state, patch)
    b.header = { current: { forceUpdate: vi.fn() } }
    b.componentDidMount()
    onTestFinished(() => b.componentWillUnmount())
    await new Promise((resolve) => { setTimeout(resolve, 0) })
    expect(loadBuilds).toHaveBeenCalledWith('sekrit', DEFAULT_VARIANT)
    expect(b.state.builds).toBe(LIST)
    expect(b.header.current.forceUpdate).toHaveBeenCalled()
  })
})

describe('the second view', () => {
  /** The body's children of `b`'s render: the page's half, then the frame if any. */
  const body = (b) => collect(b.render(), (el) => (el.props.style && el.props.style.minHeight === '0' ? el : undefined))[0].props.children

  it('is a frame named for it beside the page, which stays the first child either way', () => {
    const b = new BuildPage({ meta: MODEL })
    const [half, none] = [].concat(body(b))
    expect(none).toBeFalsy()
    expect(collect(half, (el) => (el.type === HammerolaViewer ? el : undefined))).toHaveLength(1)
    b.state.pane = '/project/p/abc/?d=pcb'
    const [half2, frame] = body(b)
    expect(collect(half2, (el) => (el.type === HammerolaViewer ? el : undefined))).toHaveLength(1)
    expect([frame.type, frame.props.name, frame.props.src]).toEqual(['iframe', PANE_NAME, '/project/p/abc/?d=pcb'])
  })

  it('hands either page Split: the toggle and whether the pane is open, in the frame a door asking the page around to shut it', () => {
    const pageOf = (b) => collect(b.render(), (el) => ([DocShell, HammerolaViewer].includes(el.type) ? el : undefined))[0]
    for (const meta of [MODEL, DOCUMENTS]) {
      const b = new BuildPage({ meta })
      expect([pageOf(b).props.split, pageOf(b).props.onSplit]).toEqual([false, b.onSplit])
      b.state.pane = '/p/'
      expect(pageOf(b).props.split).toBe(true)
    }
    window.name = PANE_NAME
    onTestFinished(() => { window.name = '' })
    const parent = { postMessage: vi.fn() }
    vi.stubGlobal('parent', parent)
    onTestFinished(() => vi.unstubAllGlobals())
    const p = new BuildPage({ meta: MODEL })
    expect(pageOf(p).props.split).toBe(true)
    pageOf(p).props.onSplit()
    expect(parent.postMessage).toHaveBeenCalledWith({ hmrUnsplit: true }, window.location.origin)
  })

  it('draws no header in the frame and has none to shut', () => {
    window.name = PANE_NAME
    onTestFinished(() => { window.name = '' })
    const p = new BuildPage({ meta: MODEL })
    expect(collect(p.render(), (el) => (el.type === Header ? el : undefined))).toHaveLength(0)
    expect(() => { p.onHeader(); p.shutHeader() }).not.toThrow()
  })

  it('shuts the second view when its frame asks, and not when another window does', () => {
    window.history.replaceState(null, '', '/project/p/abc/?split=?d=pcb')
    onTestFinished(() => window.history.replaceState(null, '', '/'))
    const b = new BuildPage({ meta: MODEL })
    b.setState = (patch) => Object.assign(b.state, patch)
    const frameWindow = {}
    b.paneFrame = { current: { contentWindow: frameWindow } }
    b.onMessage({ source: {}, data: { hmrUnsplit: true } })
    expect(b.state.pane).not.toBeNull()
    b.onMessage({ source: frameWindow, data: { hmrUnsplit: true } })
    expect([b.state.pane, window.location.search]).toEqual([null, ''])
  })

  it('writes and takes out `split=` with Split, and follows its frame\'s address, and no other window\'s', () => {
    window.history.replaceState(null, '', '/project/p/abc/?d=sch')
    onTestFinished(() => window.history.replaceState(null, '', '/'))
    const b = new BuildPage({ meta: MODEL })
    b.setState = (patch) => Object.assign(b.state, patch)
    b.onSplit()
    expect([b.state.pane, window.location.search]).toEqual(['/project/p/abc/?d=sch', '?d=sch&split=?d=sch'])
    const frameWindow = {}
    b.paneFrame = { current: { contentWindow: frameWindow } }
    b.onMessage({ source: {}, data: { hmrPane: '?d=pcb' } })
    expect(window.location.search).toBe('?d=sch&split=?d=sch')
    b.onMessage({ source: frameWindow, data: { hmrPane: '?d=pcb' } })
    expect([window.location.search, b.state.pane]).toEqual(['?d=sch&split=?d=pcb', '/project/p/abc/?d=sch'])
    b.onSplit()
    expect([b.state.pane, window.location.search]).toEqual([null, '?d=sch'])
  })

  /** A page whose second view is open on `?d=pcb`, its frame stubbed. */
  const splitPage = () => {
    const b = new BuildPage({ meta: MODEL })
    b.setState = (patch) => Object.assign(b.state, patch)
    const replace = vi.fn()
    const postMessage = vi.fn()
    b.paneFrame = { current: { contentWindow: { location: { replace }, postMessage } } }
    return { b, replace, postMessage }
  }

  it('sends the frame to a build the page moved to, without changing its `src`', () => {
    window.history.replaceState(null, '', '/project/p/new/')
    onTestFinished(() => window.history.replaceState(null, '', '/'))
    const { b, replace } = splitPage()
    b.state.pane = '/project/p/old/?d=pcb'
    b.paneQuery = '?d=pcb'
    b.takeBuild({ ...MODEL, commit: 'def5678' })
    expect(replace).toHaveBeenCalledWith('/project/p/new/?d=pcb')
    expect(b.state.pane).toBe('/project/p/old/?d=pcb')
    const alone = splitPage()
    alone.b.takeBuild({ ...MODEL, commit: 'def5678' })
    expect(alone.replace).not.toHaveBeenCalled()
  })

  it('hands the frame the theme and the token when either changes', () => {
    const { b, postMessage } = splitPage()
    Object.assign(b.state, { theme: 'dark', token: 'sekrit' })
    b.componentDidUpdate({}, { theme: 'light', token: 'sekrit' })
    expect(postMessage).toHaveBeenCalledWith({ hmrSettings: { theme: 'dark', token: 'sekrit' } }, window.location.origin)
  })

  it('takes the theme and the token from the page around it, and from nobody else', () => {
    window.name = PANE_NAME
    onTestFinished(() => { window.name = '' })
    const b = new BuildPage({ meta: MODEL })
    b.setState = (patch) => Object.assign(b.state, patch)
    b.onTheme = vi.fn()
    const data = { hmrSettings: { theme: 'dark', token: 'sekrit' } }
    b.onMessage({ source: {}, data })
    expect(b.onTheme).not.toHaveBeenCalled()
    expect(b.state.token).not.toBe('sekrit')
    b.onMessage({ source: window.parent, data })
    expect(b.onTheme).toHaveBeenCalledWith('dark')
    expect(b.state.token).toBe('sekrit')
  })

  it('opens and shuts the second view as Back and Forward bring `split=` and take it away', () => {
    const { b } = splitPage()
    b.onPop({ path: '/project/p/abc/', split: '?d=pcb' })
    expect([b.state.pane, b.paneQuery]).toEqual(['/project/p/abc/?d=pcb', '?d=pcb'])
    b.onPop({ path: '/project/p/abc/', split: '?v=x' })
    expect(b.state.pane).toBe('/project/p/abc/?d=pcb')
    b.onPop({ path: '/project/p/abc/', split: null })
    expect(b.state.pane).toBeNull()
  })
})
