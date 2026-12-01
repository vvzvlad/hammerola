// The Settings card at the right end of the floating toolbar, and the answers it
// holds: whether the model is drawn at the display's full density, whether its
// camera is perspective, whether the face under the cursor is tinted, whether
// it is drawn in Studio, and whether the header draws its strip of projects.
//
// NOTHING IS MOUNTED, this directory's arrangement (viewmenu.test.js): the real
// prototype over a hand-spelled state, the real `computed()` and handlers. `sync`
// is the REAL one, because the answer only matters once it has reached the
// viewport — and that is the `hmr:state` event it puts on the window.

import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import HammerolaViewer from '../src/HammerolaViewer.jsx'
import { STATE } from '../src/events.js'
import { readHoverHighlight, readPerspective, readRetina, readStudio } from '../src/store.js'
import { css } from '../src/style.jsx'
import { headerOn, makeComponent, replaceState } from './component.js'
import { texts } from './eltree.js'

const click = { stopPropagation() {}, preventDefault() {} }

// A storage double for the whole file: this runner has no `localStorage`
// (store.test.js says why), and the toggle remembers its answer there.
beforeEach(() => {
  const cells = new Map()
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k) => (cells.has(k) ? cells.get(k) : null),
      setItem: (k, v) => { cells.set(k, String(v)) },
      removeItem: (k) => { cells.delete(k) },
    },
    configurable: true, writable: true,
  })
})

afterEach(() => {
  delete globalThis.localStorage
  vi.restoreAllMocks()
})

/** The page with the toolbar's menus spelled out, all shut unless asked. */
function component(over = {}) {
  return makeComponent(HammerolaViewer, {
    setState: replaceState,
    state: {
      retina: true, settingsOpen: false, viewsOpen: false, opsOpen: false,
      ...over,
    },
  })
}

/** A row of the card, by its key (`settingsView` in viewlist.jsx). */
const row = (c, key) => c.computed().settingsRows.find((r) => r.key === key)

/** The detail of every `hmr:state` event from here on. */
function listening() {
  const seen = []
  const listen = (event) => seen.push(event.detail)
  window.addEventListener(STATE, listen)
  onTestFinished(() => window.removeEventListener(STATE, listen))
  return seen
}

describe('the Settings card', () => {
  it('opens on its button and shuts the other popovers, token or not', () => {
    // Unlike `Add primitive` it is drawn for a reader with no token: what it
    // holds is about this screen, not about the model.
    const c = component({ token: null, viewsOpen: true, opsOpen: true })
    // and the header's, over the page
    const header = headerOn(c, { state: { revOpen: true, tokenPop: true } })
    expect(css(c.computed().settingsMenuStyle).display).toBe('none')

    c.computed().tSettings(click)
    expect(c.state.settingsOpen).toBe(true)
    for (const other of ['viewsOpen', 'opsOpen']) expect(c.state[other], other).toBe(false)
    for (const other of ['revOpen', 'tokenPop']) expect(header.state[other], other).toBe(false)
    expect(css(c.computed().settingsMenuStyle).display).toBe('block')
    expect(texts(c.render())).toContain('Settings')
    expect(texts(c.render())).toContain('Retina resolution')

    c.computed().tSettings(click)
    expect(css(c.computed().settingsMenuStyle).display).toBe('none')
  })

  it('shuts when either of the other two toolbar menus opens', () => {
    // Three cards open upwards from buttons a few pixels apart; two at once
    // would overlap.
    const views = component({ settingsOpen: true })
    views.computed().viewsToggle(click)
    expect(views.state.settingsOpen).toBe(false)

    const ops = component({ settingsOpen: true })
    ops.computed().tProposal(click)
    expect(ops.state.settingsOpen).toBe(false)
  })

  it('goes away on a click anywhere else on the page', () => {
    const c = component({ settingsOpen: true })
    c.computed().rootClick()
    expect(c.state.settingsOpen).toBe(false)
  })

  it('raises the whole toolbar while it is open, and puts it back after', () => {
    // The same layer the other two menus of this toolbar raise it to, and for
    // the same reason (viewmenu.test.js): the card opens INSIDE the toolbar.
    const c = component()
    expect(css(c.computed().toolbarStyle).zIndex).toBe('12')

    c.computed().tSettings(click)
    expect(css(c.computed().toolbarStyle).zIndex).toBe('17')

    c.computed().tSettings(click)
    expect(css(c.computed().toolbarStyle).zIndex).toBe('12')
  })

  it('flips Retina resolution on its row, remembers it and tells the viewport', () => {
    const seen = listening()
    const c = component({ settingsOpen: true })
    expect(row(c, 'retina').mark).toBe('✓')

    row(c, 'retina').onClick(click)
    expect(c.state.retina).toBe(false)
    expect(seen.at(-1).retina).toBe(false)
    expect(readRetina()).toBe(false)
    expect(row(c, 'retina').mark).toBe('')

    row(c, 'retina').onClick(click)
    expect(c.state.retina).toBe(true)
    expect(seen.at(-1).retina).toBe(true)
    expect(readRetina()).toBe(true)
  })

  it('flips Perspective on its row, remembers it and tells the viewport', () => {
    // Off where nothing was stored: the orthographic camera the page had.
    const seen = listening()
    const c = component({ settingsOpen: true, perspective: false })
    expect(texts(c.render())).toContain('Perspective')
    expect(row(c, 'perspective').mark).toBe('')

    row(c, 'perspective').onClick(click)
    expect(c.state.perspective).toBe(true)
    expect(seen.at(-1).perspective).toBe(true)
    expect(readPerspective()).toBe(true)
    expect(row(c, 'perspective').mark).toBe('✓')
    expect(new HammerolaViewer({}).state.perspective).toBe(true)

    row(c, 'perspective').onClick(click)
    expect(seen.at(-1).perspective).toBe(false)
    expect(readPerspective()).toBe(false)
  })

  it('flips Hover highlight on its row, remembers it and tells the viewport', () => {
    // Off where nothing was stored: the owner asked the tint off.
    const seen = listening()
    const c = component({ settingsOpen: true, hoverHighlight: false })
    expect(texts(c.render())).toContain('Hover highlight')
    expect(row(c, 'hover').mark).toBe('')

    row(c, 'hover').onClick(click)
    expect(c.state.hoverHighlight).toBe(true)
    expect(seen.at(-1).hoverHighlight).toBe(true)
    expect(readHoverHighlight()).toBe(true)
    expect(row(c, 'hover').mark).toBe('✓')
    expect(new HammerolaViewer({}).state.hoverHighlight).toBe(true)

    row(c, 'hover').onClick(click)
    expect(seen.at(-1).hoverHighlight).toBe(false)
    expect(readHoverHighlight()).toBe(false)
  })

  it('flips Studio mode on its row, remembers it and tells the viewport', () => {
    // Off where nothing was stored: the usual drawing, edges and all. The
    // owner asked it kept between projects, so a page built later starts in it.
    const seen = listening()
    const c = component({ settingsOpen: true, studio: false })
    expect(texts(c.render())).toContain('Studio mode')
    expect(row(c, 'studio').mark).toBe('')

    row(c, 'studio').onClick(click)
    expect(c.state.studio).toBe(true)
    expect(seen.at(-1).studio).toBe(true)
    expect(readStudio()).toBe(true)
    expect(row(c, 'studio').mark).toBe('✓')
    expect(new HammerolaViewer({}).state.studio).toBe(true)

    row(c, 'studio').onClick(click)
    expect(seen.at(-1).studio).toBe(false)
    expect(readStudio()).toBe(false)
  })

  it('greys Studio mode where no model view is on screen: none declared, or one under a document', () => {
    const meta = { project: 'fixture', title: 'Fixture', commit: 'abc1234', parts: {}, views: [] }
    const NOTES = { id: 'notes.md', name: 'notes.md', type: 'markdown', file: 'notes.md', bytes: 9 }
    const viewed = component().state.meta
    for (const c of [component({ meta, studio: true }),
      component({ meta: { ...viewed, documents: [NOTES] }, doc: NOTES.id, studio: true })]) {
      expect(css(row(c, 'studio').style).pointerEvents).toBe('none')
      expect(row(c, 'studio').onClick).toBeUndefined()
      expect(row(c, 'studio').mark).toBe('✓')
    }
  })

  it('hands the flip of Project tabs up to BuildPage, which owns the answer', () => {
    // The header is not this page's, so the row writes nothing here: it calls
    // BuildPage's door, and its tick is the prop that comes back down.
    const onTabStrip = vi.fn()
    const off = makeComponent(HammerolaViewer, { props: { tabStrip: false, onTabStrip } })
    expect(texts(off.render())).toContain('Project tabs')
    expect(row(off, 'tabs').mark).toBe('')
    row(off, 'tabs').onClick(click)
    expect(onTabStrip).toHaveBeenLastCalledWith(true)

    const on = makeComponent(HammerolaViewer, { props: { tabStrip: true, onTabStrip } })
    expect(row(on, 'tabs').mark).toBe('✓')
    row(on, 'tabs').onClick(click)
    expect(onTabStrip).toHaveBeenLastCalledWith(false)
  })

  it('puts Project tabs out of service on a narrow window, where the header draws no strip', () => {
    // Settings stays in the bar on a phone, and a row whose tick changes
    // nothing on screen is drawn grey there, as a button that does not apply is.
    const onTabStrip = vi.fn()
    const c = makeComponent(HammerolaViewer, { props: { tabStrip: false, onTabStrip }, state: { narrow: true } })
    expect(css(row(c, 'tabs').style).pointerEvents).toBe('none')
    expect(row(c, 'tabs').onClick).toBeUndefined()
  })

  it('hands Split up to BuildPage, which owns the toggle, and greys it with no door', () => {
    const onSplit = vi.fn()
    const lit = makeComponent(HammerolaViewer, { props: { split: true, onSplit } }).computed()
    lit.tSplit()
    expect(onSplit).toHaveBeenCalledTimes(1)
    expect(lit.splitTitle).toBe('two views side by side — click for one')
    const bare = makeComponent(HammerolaViewer, { props: {} }).computed()
    expect([bare.tSplit, bare.splitTitle, css(bare.splitBtnStyle).pointerEvents])
      .toEqual([undefined, 'open a second view beside this one', 'none'])
  })

  it('stays in service over a document, its rows about the model out of service there', () => {
    // The owner asked why the project tabs could not be switched over a
    // document: they are about the whole site. Retina, Perspective, Hover
    // highlight and Studio mode are about the model's canvas, which the
    // document covers, so their rows are grey.
    const DOC = { id: 'notes.md', name: 'notes.md', type: 'markdown', file: 'notes.md', bytes: 10 }
    const meta = { project: 'fixture', title: 'Fixture', commit: 'abc1234', parts: {}, views: [], documents: [DOC] }
    const onTabStrip = vi.fn()
    const c = makeComponent(HammerolaViewer, {
      setState: replaceState, props: { tabStrip: false, onTabStrip },
      state: { meta, doc: DOC.id, retina: true, settingsOpen: false, viewsOpen: false, opsOpen: false },
    })
    expect(css(c.computed().settingsBtnStyle).pointerEvents).toBeUndefined()
    c.computed().tSettings(click)
    expect(css(c.computed().settingsMenuStyle).display).toBe('block')
    for (const key of ['retina', 'perspective', 'hover', 'studio']) {
      expect(css(row(c, key).style).pointerEvents).toBe('none')
      expect(row(c, key).onClick).toBeUndefined()
    }
    row(c, 'tabs').onClick(click)
    expect(onTabStrip).toHaveBeenLastCalledWith(true)
  })

  it('comes up with the answer this browser remembered', () => {
    // The last link of "remembered": a page built after the reader turned it
    // off must start off, or the model is drawn at 2x under an unticked box.
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(new HammerolaViewer({}).state.retina).toBe(true)

    localStorage.setItem('hammerola.retina', 'off')
    expect(new HammerolaViewer({}).state.retina).toBe(false)
  })
})
