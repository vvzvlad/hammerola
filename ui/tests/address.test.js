// A page's address as ui/src/address.js reads it and spells it back. The cases
// are those of the documents page's `d=` and the front page's `folder=`; what
// the pages write through it is
// in docshell, viewlink, viewdocs, revswitch, kicad, header and entry.

import { describe, expect, it, onTestFinished, vi } from 'vitest'

import { follow, format, fresh, navigate, paneHost, PANE_NAME, parse, respell, subscribe, unsubscribe, watchNarrow } from '../src/address.js'
import { guardSubscribers } from './addressguard.js'

guardSubscribers()

const BASE = '/project/proj1/abc123/'

/** The query `search` turns into once `fields` are spelled anew. */
const query = (search, fields) => format(respell(parse({ pathname: BASE, search, hash: '' }, null), fields))
  .slice(BASE.length)

describe('a document in the address', () => {
  it('is `d=`, none where no document is named, and keeps the rest', () => {
    expect(query('', { doc: 'report.pdf' })).toBe('?d=report.pdf')
    expect(query('?d=report.pdf', { doc: null })).toBe('')
    expect(query('?x=1&d=a', { doc: 'page.html' })).toBe('?x=1&d=page.html')
  })
})

describe('a folder in the address', () => {
  /** The front page's address with folder `folder` open. */
  const front = (folder) => format(respell(parse({ pathname: '/', search: '', hash: '' }, null), { folder }))

  it('is `folder=`, escaped, and reads back as the name it was', () => {
    expect(front('wb')).toBe('/?folder=wb')
    expect(front('Счётчики&co')).toBe(`/?folder=${encodeURIComponent('Счётчики&co')}`)
    for (const name of ['wb', 'Счётчики&co', 'a+b']) {
      expect(parse({ pathname: '/', search: front(name).slice(1), hash: '' }, null).folder).toBe(name)
    }
  })

  it('is none at the root, and leaves the rest standing', () => {
    expect(query('?folder=wb&x=1', { folder: null })).toBe('?x=1')
    expect(parse({ pathname: '/', search: '', hash: '' }, null).folder).toBeNull()
  })
})

describe('the second view in the address', () => {
  it('is `split=`, its query spelled with `=` and `?` bare, and reads back exactly', () => {
    expect(query('?d=sch', { split: '?d=pcb&x=a b' })).toBe('?d=sch&split=?d=pcb%26x=a%20b')
    for (const value of ['?d=pcb', '?', '?v=a&d=b%26c']) {
      const search = query('?d=sch', { split: value })
      expect(parse({ pathname: BASE, search, hash: '' }, null).split).toBe(value)
      expect(new URLSearchParams(search).get('split')).toBe(value)
    }
    expect(query('?d=sch', { split: '?d=pcb' })).toBe('?d=sch&split=?d=pcb')
  })

  it('is none when absent, and taken out by `null`', () => {
    expect(parse({ pathname: BASE, search: '?d=sch', hash: '' }, null).split).toBeNull()
    expect(query('?split=?d=pcb&d=sch', { split: null })).toBe('?d=sch')
  })
})

describe('the second view across addresses', () => {
  it('is carried by an address written whole, unless it names `split` itself', () => {
    window.history.replaceState(null, '', `${BASE}?d=a&split=?d=pcb`)
    onTestFinished(() => window.history.replaceState(null, '', '/'))
    expect(format(fresh('/p/', { view: 'x' }))).toBe('/p/?v=x&split=?d=pcb')
    expect(format(fresh('/p/', { view: 'x', split: null }))).toBe('/p/?v=x')
  })

  it('is told to the page around by a frame named for it, whose layout that page decides', () => {
    expect(paneHost()).toBe(window)
    const parent = { postMessage: vi.fn() }
    vi.stubGlobal('parent', parent)
    window.name = PANE_NAME
    window.history.replaceState(null, '', `${BASE}?d=pcb`)
    onTestFinished(() => { vi.unstubAllGlobals(); window.name = ''; window.history.replaceState(null, '', '/') })
    expect(paneHost()).toBe(parent)
    navigate(respell(parse(), { view: 'x' }))
    expect(parent.postMessage).toHaveBeenCalledWith({ hmrPane: '?d=pcb&v=x' }, window.location.origin)
  })
})

describe('the breakpoint, watched', () => {
  it('follows the frame\'s own resize inside the frame, only where the answer changes, and stops on request', () => {
    let narrow = false
    vi.stubGlobal('parent', { matchMedia: () => ({ matches: narrow }) })
    window.name = PANE_NAME
    onTestFinished(() => { vi.unstubAllGlobals(); window.name = '' })
    const seen = []
    const stop = watchNarrow('(max-width: 720px)', (now) => seen.push(now))
    window.dispatchEvent(new Event('resize'))
    narrow = true
    window.dispatchEvent(new Event('resize'))
    window.dispatchEvent(new Event('resize'))
    expect(seen).toEqual([true])
    stop()
    narrow = false
    window.dispatchEvent(new Event('resize'))
    expect(seen).toEqual([true])
  })

  it('follows the window\'s media query outside a frame', () => {
    const list = new EventTarget()
    vi.stubGlobal('matchMedia', () => list)
    onTestFinished(() => vi.unstubAllGlobals())
    const seen = []
    const stop = watchNarrow('(max-width: 720px)', (now) => seen.push(now))
    list.dispatchEvent(Object.assign(new Event('change'), { matches: true }))
    stop()
    list.dispatchEvent(Object.assign(new Event('change'), { matches: false }))
    expect(seen).toEqual([true])
  })
})

describe('Back and Forward', () => {
  it('reach every subscriber when one throws, and its error is thrown again later', () => {
    // As separate browser listeners are: one throwing does not stop the next.
    const later = []
    vi.stubGlobal('queueMicrotask', (fn) => later.push(fn))
    const boom = new Error('boom')
    const seen = []
    const bad = () => { throw boom }
    const good = (at) => seen.push(at.path)
    subscribe(bad)
    subscribe(good)
    onTestFinished(() => { unsubscribe(bad); unsubscribe(good); vi.unstubAllGlobals() })
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(seen).toEqual([window.location.pathname])
    expect(later).toHaveLength(1)
    expect(() => later[0]()).toThrow(boom)
  })

  it('are how the page follows an address it moves to itself: one new entry, handed to every subscriber', () => {
    window.history.replaceState({ hmr: 'abc123' }, '', `${BASE}?files=k`)
    const push = vi.spyOn(window.history, 'pushState')
    const seen = []
    const one = (at) => seen.push([format(at), at.state])
    const two = (at) => seen.push([at.view])
    subscribe(one)
    subscribe(two)
    onTestFinished(() => {
      unsubscribe(one)
      unsubscribe(two)
      push.mockRestore()
      window.history.replaceState(null, '', '/')
    })
    follow(respell(parse(), { view: 'open' }))
    expect(push).toHaveBeenCalledTimes(1)
    expect(seen).toEqual([[`${BASE}?files=k&v=open`, { hmr: 'abc123' }], ['open']])
  })
})
