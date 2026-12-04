// The intersections panel (ui/src/overlapsview.js and its half of
// HammerolaViewer.jsx): the row that opens it, the analysis it starts, what a
// picked zone leaves on screen, and the way back out. The analysis itself is
// stubbed; ui/tests/overlaps.test.js is about what it finds.
import { describe, expect, it, onTestFinished, vi } from 'vitest'

vi.mock('../src/overlaps/index.js', async (importOriginal) => ({
  ...(await importOriginal()),
  findOverlaps: vi.fn(),
}))

import HammerolaViewer from '../src/HammerolaViewer.jsx'
import { STATE } from '../src/events.js'
import { indexTree } from '../src/hub.js'
import { css } from '../src/style.jsx'
import { findOverlaps } from '../src/overlaps/index.js'
import { zoneLook } from '../src/overlapsview.js'
import { makeComponent, replaceState } from './component.js'
import { collect, texts } from './eltree.js'

const click = { stopPropagation() {}, preventDefault() {} }

const PARTS = {
  case: { kind: 'printable' }, lid: { kind: 'printable' },
  b_pcb: { kind: 'hardware' }, b_parts_aaaaaa: { kind: 'hardware' },
}
const META = {
  project: 'fixture', commit: 'abc1234', built: '', parts: PARTS,
  views: [
    { id: 'assembled', name: 'assembled', file: 'assembled.json', parts: Object.keys(PARTS) },
    { id: 'print', name: 'print', file: 'print.json', parts: ['case', 'lid'] },
  ],
}
const TREE = { id: '/model', name: 'model', children: [
  { id: '/model/case', name: 'case', key: 'case' },
  { id: '/model/lid', name: 'lid', key: 'lid' },
  { id: '/model/board', name: 'board', children: [
    { id: '/model/board/pcb', name: 'pcb', key: 'b_pcb' },
    { id: '/model/board/parts', name: 'parts', key: 'b_parts_aaaaaa' },
  ] },
] }

const zone = (volume, min, max) => ({
  board: 'b', other: { key: 'case' }, keys: ['b_pcb', 'b_parts_aaaaaa', 'case'],
  volume, depth: 1.5, min, max,
  pieces: [{ min, max, volume }],
  mesh: { positions: new Float32Array(9), indices: new Uint32Array([0, 1, 2]) },
})
const RESULT = {
  zones: [zone(97.2, [0, 0, 0], [8, 4, 1.5]), zone(0.21, [20, 0, 0], [21, 0.5, 0.4])],
  skipped: [{ board: 'b', pieces: 2 }],
}
const HINGE = { id: 'hinge', type: 'revolute', limits: [0, 120] }
const FRAME = { position: [0, -100, 0], quaternion: [0, 0, 0, 1], target: [0, 0, 0], zoom: 1 }

/** The page as its reader left it — the case hidden, the lid translucent —
 *  over a viewport that answers for its camera. */
function page(state = {}) {
  const el = { getCamera: vi.fn(() => FRAME), setCamera: vi.fn(), frameBox: vi.fn() }
  const c = makeComponent(HammerolaViewer, {
    setState: replaceState, host: { current: el },
    state: { meta: META, tree: indexTree(TREE), hidden: ['/model/case'], ghost: ['/model/lid'],
             ...state },
  })
  return { c, el }
}

/** The detail of every `hmr:state` from here on. */
function listening() {
  const seen = []
  const listen = (event) => seen.push(event.detail)
  window.addEventListener(STATE, listen)
  onTestFinished(() => window.removeEventListener(STATE, listen))
  return seen
}

/** The analysis, answering `RESULT`. */
function answering() {
  const cancel = vi.fn()
  findOverlaps.mockReset()
  findOverlaps.mockReturnValue({ promise: Promise.resolve(RESULT), cancel })
  return cancel
}

/** The page with the panel open and the analysis's answer in. */
async function opened(state) {
  const cancel = answering()
  const { c, el } = page(state)
  c.computed().openOverlaps(click)
  await Promise.resolve()
  return { c, el, cancel }
}

describe('the intersections row', () => {
  it('is offered on the assembled view of a build with a board in it, and nowhere else', () => {
    const shown = (state) => {
      const { c } = page(state)
      return [c.computed().ovRowShown, texts(c.render()).includes('intersections')]
    }
    expect(shown()).toEqual([true, true])
    expect(shown({ view: 'print' })).toEqual([false, false])
    const boardless = { ...META, views: [{ ...META.views[0], parts: ['case', 'lid'] }] }
    expect(shown({ meta: boardless })).toEqual([false, false])
    expect(shown({ compare: true })).toEqual([false, false])
  })

  it('is not offered while the parts stand away from the document\'s pose', () => {
    const offered = (state) => page(state).c.computed().ovRowShown
    const motion = (hinge) => ({ joints: [HINGE], values: { hinge }, poses: [] })
    expect(offered({ motion: motion(30) })).toBe(false)
    expect(offered({ motion: motion(0) })).toBe(true)
    const moved = { version: 1, units: 'mm',
                    nodes: [{ id: 'm1', role: 'move', name: 'lid', paths: ['/model/lid'], delta: [5, 0, 0], turn: [0, 0, 0] }] }
    expect(offered({ proposal: moved })).toBe(false)
    expect(offered({ proposal: moved, proposalOff: true })).toBe(true)
  })
})

describe('the intersections panel', () => {
  it('runs the analysis on the assembled view and lists its zones, largest first', async () => {
    answering()
    const { c } = page()
    c.computed().openOverlaps(click)
    expect(findOverlaps).toHaveBeenCalledTimes(1)
    // The revision's own address, which no newer build can answer under.
    expect(findOverlaps.mock.calls[0][0]).toMatch(/\/abc1234\/assembled\.json$/)
    expect(findOverlaps.mock.calls[0][1]).toBe(PARTS)
    expect(texts(c.render())).toContain('Computing intersections…')

    await Promise.resolve()
    const v = c.computed()
    expect(v.ovRows.map((row) => [row.title, row.detail])).toEqual([
      ['b × case', '97 mm³ · depth 1.5 mm'], ['b × case', '0.21 mm³ · depth 1.5 mm']])
    expect(v.ovSkipped).toMatch(/^2 bodies/)
    // The tree gives the panel its place.
    expect(collect(c.render(), (el) => (el.props.title === 'expand all' ? el : undefined)))
      .toEqual([])
  })

  it('opens again on the answer it has, and ends a run it is closed under', async () => {
    const { c } = await opened()
    c.computed().exitOverlaps(click)
    c.computed().openOverlaps(click)
    expect(findOverlaps).toHaveBeenCalledTimes(1)
    expect(c.state.ovStage).toBe('ready')

    const cancel = vi.fn()
    findOverlaps.mockReset()
    findOverlaps.mockReturnValue({ promise: new Promise(() => {}), cancel })
    const other = page().c
    other.computed().openOverlaps(click)
    other.computed().exitOverlaps(click)
    expect(cancel).toHaveBeenCalledTimes(1)
  })

  it('draws every zone with nothing picked, over the reader\'s own parts', async () => {
    const seen = listening()
    await opened()
    const last = seen.at(-1)
    expect([last.hidden, last.ghost]).toEqual([['/model/case'], ['/model/lid']])
    expect(last.zones.meshes).toEqual(RESULT.zones.map((one) => one.mesh))
    expect(last.zones.boxes).toEqual([])
  })

  it('leaves two boards that meet both translucent, so neither hides the volume', () => {
    const tree = indexTree({ id: '/m', name: 'm', children: [
      { id: '/m/case', name: 'case', key: 'case' },
      { id: '/m/b', name: 'b', key: 'b_pcb' },
      { id: '/m/d', name: 'd', key: 'd_pcb' },
    ] })
    const look = zoneLook(tree, { board: 'b', other: { board: 'd' }, keys: ['b_pcb', 'd_pcb'] })
    expect([look.hidden, look.ghost.sort()]).toEqual([['/m/case'], ['/m/b', '/m/d']])
  })

  it('leaves a picked zone\'s two sides alone on screen, the case translucent, and aims at it', async () => {
    const seen = listening()
    const { c, el } = await opened()
    c.computed().ovRows[1].onSelect(click)
    const last = seen.at(-1)
    expect(last.hidden).toEqual(['/model/lid'])
    expect(last.ghost).toEqual(['/model/case'])
    expect(last.zones).toEqual({ meshes: [RESULT.zones[1].mesh],
                                 boxes: [{ min: [20, 0, 0], max: [21, 0.5, 0.4] }] })
    expect(el.frameBox).toHaveBeenLastCalledWith([20, 0, 0], [21, 0.5, 0.4])
    // An override, not the reader's lists or a step to undo.
    expect([c.state.hidden, c.state.ghost, c.history]).toEqual([['/model/case'], ['/model/lid'], []])

    // The switches take their halves away; the stepper walks the list round.
    c.computed().toggleFill()
    c.computed().toggleBoxes()
    expect(seen.at(-1).zones).toEqual({ meshes: [], boxes: [] })
    c.computed().ovNext(click)
    expect(c.state.ovSel).toBe(0)

    // The part menu offers no visibility of its own over the zone's.
    c.setState({ menu: { id: '/model/lid', x: 0, y: 0 } })
    const labels = c.computed().menuItems.map((item) => item.label)
    for (const gone of ['Isolate', 'Hide', 'Translucent']) expect(labels).not.toContain(gone)
  })

  it('folds the list away under a picked zone on a narrow window, and opens it on a tap', async () => {
    const { c } = await opened({ narrow: true })
    c.computed().ovRows[0].onSelect(click)
    expect(c.computed().ovFolded).toBe(true)
    const shut = (v) => [css(v.ovControlsStyle).display, css(v.ovListStyle).display]
    expect(shut(c.computed())).toEqual(['none', 'none'])
    expect(texts(c.render())).toContain('b × case')
    c.computed().unfoldOverlaps(click)
    expect(c.computed().ovFolded).toBe(false)
    expect(shut(c.computed())).toEqual(['flex', 'block'])
  })

  it('closes, the camera where the new scene put it, on another view, another build or a pose', async () => {
    const tree = TREE
    for (const arrive of [
      (c) => c.onModel({ view: 'print', tree, live: false }),
      (c) => {
        c.state.meta = { ...META, commit: 'def5678' }
        c.onModel({ view: 'assembled', tree, live: true })
      },
      (c) => c.setJointValues({ hinge: 20 }),
    ]) {
      const { c, el } = await opened({ motion: { joints: [HINGE], values: { hinge: 0 }, poses: [] } })
      c.computed().ovRows[0].onSelect(click)
      arrive(c)
      expect(c.state.ovOpen).toBe(false)
      expect(el.setCamera).not.toHaveBeenCalled()
    }
  })

  it('closes when a comparison takes its place', async () => {
    const { c } = await opened()
    Object.assign(c, { commitOf: (name) => name, moveAddress: vi.fn(), runCompare: vi.fn(async () => {}) })
    c.compareRevisions(['abc1234', 'def5678'])
    expect([c.state.ovOpen, c.state.compare]).toEqual([false, true])
  })

  it('takes no answer that arrives after it was closed', async () => {
    let answer = null
    findOverlaps.mockReset()
    findOverlaps.mockReturnValue({ promise: new Promise((done) => { answer = done }), cancel: vi.fn() })
    const seen = listening()
    const { c } = page()
    c.computed().openOverlaps(click)
    c.computed().exitOverlaps(click)
    const sent = seen.length
    answer(RESULT)
    await Promise.resolve()
    expect([c.state.ovOpen, c.state.ovResult, seen.length]).toEqual([false, null, sent])
    c.computed().openOverlaps(click)
    expect(findOverlaps).toHaveBeenCalledTimes(2)
  })

  it('puts the reader\'s parts and frame back on the way out, by the button or by Escape', async () => {
    const seen = listening()
    const { c, el } = await opened()
    c.computed().ovRows[0].onSelect(click)
    c.computed().exitOverlaps(click)
    const last = seen.at(-1)
    expect([last.hidden, last.ghost, last.zones]).toEqual([['/model/case'], ['/model/lid'], null])
    expect(el.setCamera).toHaveBeenLastCalledWith(FRAME)
    expect(texts(c.render())).toContain('intersections')

    vi.spyOn(console, 'warn').mockImplementation(() => {})
    c.load = vi.fn(async () => {})
    c.loadFeed = vi.fn(async () => {})
    c.loadProposal = vi.fn(async () => {})
    c.componentDidMount()
    onTestFinished(() => {
      c.componentWillUnmount()
      vi.restoreAllMocks()
    })
    c.computed().openOverlaps(click)
    c.computed().ovRows[0].onSelect(click)
    // An Escape that shuts something else leaves the panel open.
    c.setState({ settingsOpen: true })
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect([c.state.settingsOpen, c.state.ovOpen]).toEqual([false, true])
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(c.state.ovOpen).toBe(false)
    expect(seen.at(-1).hidden).toEqual(['/model/case'])
    expect(el.setCamera).toHaveBeenCalledTimes(2)
  })
})
