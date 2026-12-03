// <hmr-viewport> — the DIFFING, and nothing that needs a WebGL context.
//
// Every `hmr:state` runs through `setState`, which decides whether a patch is a
// reload, a live swap or an ordinary change — and only an ORDINARY one runs on
// into `reconcile`, which brings the scene in line with `state` while writing as
// little as it can get away with. A PATCH THAT DECIDES ON A LOAD DOES NOT, and
// the test `does not reconcile on the way to a reload` is what pins it:
// `setState` hands off to `load()` and returns before reaching `reconcile()`.
// `reconcile` then comes out of `show` on the way back. State
// arrives far oftener than a reader changes anything — dragging the
// section-plane slider pushes state per step (`setSecOff` in HammerolaViewer
// goes through `set`, which syncs) — which is why what these two DON'T write is
// the subject here.
//
// There is no GPU in a test runner, so the instance below is the prototype with
// exactly the fields these two methods read. `load` is stubbed wherever a test
// only cares that it was reached.
//
// `load` ITSELF IS EXERCISED in one place, and only as far as it gets without
// the library: the view that names no file and the fetch that comes back 404.
// Both are about what the element REMEMBERS afterwards, and
// that memory is what stops the interface's next patch — one arrives on every
// click in the tree — from asking the hub for the same missing file again.
//
// The library calls are mocked, and this is the one file where that is the right
// answer rather than a shortcut: what is being asked is "was `applyHidden`
// called at all", and a real `applyHidden` would answer that only indirectly,
// through a scene. Each of those functions has its own tests in parts.test.js
// and section.test.js, against the real thing.

import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

vi.mock('../src/viewport/parts.js', () => ({
  applyGhost: vi.fn(),
  applyHidden: vi.fn(),
  applySelected: vi.fn(),
  // Like the three above it: what this file asks is whether a re-stage reaches
  // it at all, because that is a decision `show` makes and nothing else can be
  // asked about from here. What it DOES to a scene's groups — re-offsetting
  // every moved part onto the ones `render()` just built — is parts.test.js's
  // subject, against the real module.
  restageMoves: vi.fn(),
  // The same answer for the same reason: what this file asks of `setMoves` is
  // whether the door reaches the module at all and with what. Putting the
  // offsets on real groups — and taking back the ones the document stopped
  // claiming — is parts.test.js's subject.
  reconcileMoves: vi.fn(),
  // A re-stage reaches it after `restageMoves`; this file does not ask what it
  // does to the groups.
  applyJoints: vi.fn(),
  statesOf: vi.fn(() => ({})),
  treeFromShapes: vi.fn(() => ({})),
  // NOT REACHED FROM element.js AT ALL — the two halves of the manipulator ask
  // it whether the selection can be taken hold of, and their loops are woken
  // from here (the hold key releasing the cut). Null is what the real function
  // answers for the empty selection these tests mount with, so the layers stop
  // themselves exactly as they do against the real module; whether it refuses
  // the right selections is parts.test.js's subject.
  grabbable: vi.fn(() => null),
}))

vi.mock('../src/viewport/section.js', () => ({
  applySection: vi.fn(),
  keepSectionCut: vi.fn(),
  suspendSectionCut: vi.fn(),
  // NOT REACHED FROM element.js AT ALL — `live.js` imports these two, and
  // `live.js` is deliberately the real thing here. A LIVE show is what
  // `restage()` performs, so leaving them off the factory makes them
  // `undefined`, `captureLive` throws where nothing catches it but `show`'s own
  // `try`, and every re-stage turns into block 11's error panel. What they DO
  // with a scene is section.test.js's subject, against the real module.
  captureSection: vi.fn(() => null),
  restoreSection: vi.fn(),
}))

// The hatch, mocked for ONE question this file can answer and hatch.test.js
// cannot: is it reached at all, and does the toggle reach it from reconcile.
// What it DOES with a scene, and that a throw from it never leaves it, are
// properties of the module and are tested against the real thing over there.
vi.mock('../src/viewport/hatch.js', () => ({
  safeHatch: vi.fn(() => 0),
  setCutHatch: vi.fn(() => 0),
}))

// The same one question for the coplanar order: is it reached, on the scene
// just rendered. What it does with that scene is coplanar.test.js's subject.
vi.mock('../src/viewport/coplanar.js', async (importOriginal) => ({
  ...(await importOriginal()),
  settleCoplanar: vi.fn(() => new Map()),
}))

// The library's own loader, replaced so `show()` can be driven as far as its
// FAILURE path — which is the only part of it that runs without a GPU. Nothing
// else here reaches it: every other test either stops before `show` or never
// gets past the fetch.
vi.mock('../src/viewport/library.js', () => ({
  loadViewerLibrary: vi.fn(async () => { throw new Error('no library here') }),
}))

// The registration of `<hmr-viewport>`, for the one describe block below that
// really upgrades the element. Importing it is what makes `document.createElement`
// build an HmrViewport rather than an unknown inline box.
import '../src/viewport/index.js'
import { HmrViewport } from '../src/viewport/element.js'
import { EVENT_ERROR, EVENT_MODEL, EVENT_PROGRESS, TAG } from '../src/viewport/events.js'
import { settleCoplanar } from '../src/viewport/coplanar.js'
import { safeHatch, setCutHatch } from '../src/viewport/hatch.js'
import { loadViewerLibrary } from '../src/viewport/library.js'
import {
  applyGhost, applyHidden, applySelected, reconcileMoves, restageMoves,
} from '../src/viewport/parts.js'
import { applySection, suspendSectionCut } from '../src/viewport/section.js'
import { GHOST_OPACITY, STUDIO_GHOST_OPACITY } from '../src/viewport/options.js'
import { RESIZE_MS } from '../src/viewport/sizing.js'
import * as THREE from '../../static/_v/three.module.js'
import {
  boxScene, fakeViewer, orthoCamera, perspectiveCamera, realCamera,
} from './fakes.js'
import { drained, runFrames, stubFrames } from './component.js'

/**
 * The element as `reconcile` and `setState` see it: the real prototype, and the
 * fields `connectedCallback` would have set.
 *
 * `applied` starts exactly as the element starts it, `selected` UNDEFINED rather
 * than an empty list — the sentinel that makes the first reconcile clear a
 * highlight the library may have painted on its own. `state.selected` is a LIST
 * of paths, because a tree row may stand for several copies of one part.
 */
function element(state = {}, viewer = fakeViewer()) {
  const vp = Object.create(HmrViewport.prototype)
  vp.viewer = viewer
  vp.booted = true
  vp.state = {
    hidden: [], ghost: [], selected: [], camera: null,
    cut: false, cutOffset: 0, cutFlip: false, cutHatch: true, pins: [],
    base: null, views: [], view: null, buildKey: null, tool: null, studio: false,
    perspective: false,
    ...state,
  }
  vp.applied = {
    hidden: null, ghost: null, selected: undefined, camera: null,
    cutHatch: null, studio: false, perspective: false,
  }
  vp.sectionSeed = null
  vp.moved = new Map()
  vp.partHome = new Map()
  vp.partPivot = new Map()
  vp.partFacing = new Map()
  // THE FIFTH MAP KEYED BY PATH, and it is here for the four above it: `show()`
  // empties all five on a load, so a helper that left this one off would take
  // every case through this file down at a `.clear()` rather than at whatever
  // it asks about.
  vp.snapSteps = new Map()
  vp.measurePicks = []
  vp.measureLabel = null
  vp.loadToken = 0
  vp.loadFailed = null
  // The two sources a scene is made of, as `connectedCallback` starts them.
  // `payload` is `null` and not `undefined` on purpose: it is the field that
  // says whether there is anything to re-stage, and a helper that left it off
  // would let a test assert the right thing about the wrong absence.
  vp.payload = null
  vp.overlayParts = []
  // The three namespace, which `show()` keeps for the comment tool.
  vp.three = null
  vp.overlay = { refresh: vi.fn() }
  // The comment arrows: a widget in the scene like the three below, handed the
  // pin list on every pass and carried across a scene the library disposes.
  vp.pins = { setPins: vi.fn(), attach: vi.fn(), detach: vi.fn() }
  // The section handle draws itself from `sectionSeed`, placed by the library's
  // own render pass; here it is a stub for the same reason the overlay is one.
  // What `reconcile` owes it is the frame a cut appearing needs, what `show`
  // owes it is the end of a drag — and, because it is a group of meshes in the
  // library's own scene rather than a layer over the canvas, the two halves of
  // the lifecycle that carry it across a scene the library disposes. All four
  // are asked about below.
  vp.handle = {
    refresh: vi.fn(), endDrag: vi.fn(), attach: vi.fn(), detach: vi.fn(),
  }
  // The move tool's axis arrows, plane quads and origin dot are the second
  // widget of that shape: they come and go on their own condition, they keep a
  // drag no other listener can see, and they stand IN the scene — so the
  // element owes them the same four calls, the two halves of the lifecycle
  // included.
  vp.gizmo = {
    refresh: vi.fn(), endDrag: vi.fn(), attach: vi.fn(), detach: vi.fn(),
  }
  // And the turn handles, which are the third widget of that shape: they come
  // and go on the same two conditions, they keep a gesture no other listener
  // can see, and the same things are owed them by the element. Not a tool of
  // their own any more — they are the other half of the widget the line above
  // stubs, and both halves answer to `move` — but a separate WIDGET still, so
  // the element owes each its own call. Four stubs and not two, because these
  // stand IN the scene like the grip: a swap detaches and re-attaches them.
  vp.rings = {
    refresh: vi.fn(), endDrag: vi.fn(), attach: vi.fn(), detach: vi.fn(),
  }
  // The printer's beds, handed the view's meta.json entry on every render and
  // carried across a scene the library disposes like the arrows, and asked
  // how deep the canvas looks (`pointAt`) when the camera turns perspective,
  // and put behind the deepest coplanar step of each scene (`behind`).
  vp.beds = {
    setBeds: vi.fn(), attach: vi.fn(), detach: vi.fn(), pointAt: vi.fn(() => null),
    behind: vi.fn(),
  }
  // The intersections panel's volumes and boxes (zones.js), handed `zones` on
  // every pass and carried across a scene like the beds.
  vp.zones = { setZones: vi.fn(), attach: vi.fn(), detach: vi.fn() }
  // The up-events go through `dispatchEvent`, which is a real DOM method on a
  // real element and refuses to run on an object the DOM never built — the same
  // reason the note above `calledWithViewport` gives about `getAttributeNames`.
  vp.dispatchEvent = vi.fn()
  return vp
}

/** The one up-event a call emitted, or null. */
const emitted = (vp) => (vp.dispatchEvent.mock.calls.length === 1
  ? vp.dispatchEvent.mock.calls[0][0] : null)

/** A viewport that has already been reconciled once, so the next call is a diff. */
function settled(state, viewer) {
  const vp = element(state, viewer)
  vp.reconcile()
  vi.clearAllMocks()
  return vp
}

/** `expect(fn).toHaveBeenCalledWith(vp)` is not available here: a deep compare
 *  of an object whose prototype chain reaches HTMLElement makes the printer walk
 *  it, and jsdom refuses — `getAttributeNames` on something the DOM never built
 *  throws. Identity is what these assertions mean anyway; the argument IS the
 *  viewport.
 */
const calledWithViewport = (fn, vp, times = 1) => {
  expect(fn).toHaveBeenCalledTimes(times)
  for (const call of fn.mock.calls) expect(call[0]).toBe(vp)
}

beforeEach(() => { vi.clearAllMocks() })

describe('reconcile', () => {
  it('does nothing at all before there is a viewer', () => {
    const vp = element()
    vp.viewer = null
    vp.reconcile()
    expect(applyHidden).not.toHaveBeenCalled()
    expect(vp.pins.setPins).not.toHaveBeenCalled()
  })

  it('applies everything on the first pass, because nothing is applied yet', () => {
    const vp = element({ hidden: ['/Group/a'], ghost: ['/Group/b'] })
    vp.reconcile()
    expect(applyHidden).toHaveBeenCalledWith(vp.viewer, ['/Group/a'])
    expect(applyGhost).toHaveBeenCalledWith(vp.viewer, ['/Group/b'], GHOST_OPACITY)
    // Even though nothing is selected: `applied.selected` is `undefined` until
    // the first pass, so this is the call that clears whatever the library
    // highlighted on its own.
    expect(applySelected).toHaveBeenCalledWith(vp.viewer, [])
  })

  it('writes nothing on a second pass with the same state', () => {
    const vp = settled({ hidden: ['/Group/a'], selected: ['/Group/b'] })
    vp.reconcile()
    expect(applyHidden).not.toHaveBeenCalled()
    expect(applyGhost).not.toHaveBeenCalled()
    expect(applySelected).not.toHaveBeenCalled()
  })

  it('touches only the list that changed', () => {
    const vp = settled({ hidden: ['/Group/a'], ghost: ['/Group/b'] })
    vp.state = { ...vp.state, hidden: ['/Group/a', '/Group/c'] }
    vp.reconcile()
    expect(applyHidden).toHaveBeenCalledTimes(1)
    expect(applyGhost).not.toHaveBeenCalled()
    expect(applySelected).not.toHaveBeenCalled()
  })

  it('compares lists BY VALUE, which is what makes it safe under React', () => {
    // React hands a fresh array on every render; identity would make every
    // render a re-apply, and re-applying `hidden` is a `setStates` and a
    // re-render of the scene.
    const vp = settled({ hidden: ['/Group/a'] })
    vp.state = { ...vp.state, hidden: ['/Group/a'] }   // equal, not identical
    vp.reconcile()
    expect(applyHidden).not.toHaveBeenCalled()
  })

  it('notices a reordered list, because order is not a set here', () => {
    const vp = settled({ hidden: ['/Group/a', '/Group/b'] })
    vp.state = { ...vp.state, hidden: ['/Group/b', '/Group/a'] }
    vp.reconcile()
    expect(applyHidden).toHaveBeenCalledTimes(1)
  })

  it('applies a selection change, including back to nothing', () => {
    const vp = settled({ selected: ['/Group/a'] })
    vp.state = { ...vp.state, selected: [] }
    vp.reconcile()
    expect(applySelected).toHaveBeenCalledWith(vp.viewer, [])
  })

  it('compares the SELECTION by value too, which React makes necessary', () => {
    // `selectedPaths` in HammerolaViewer mints a fresh array on EVERY push (all
    // three of its branches build a new one), so an identity check here would
    // re-paint the highlight on every `hmr:state`, one per step of the
    // section-plane slider — while `hidden` and `ghost` beside it are handed
    // straight out of state by `sync` and do keep their identity.
    const vp = settled({ selected: ['/Group/a'] })
    vp.state = { ...vp.state, selected: ['/Group/a'] }   // equal, not identical
    vp.reconcile()
    expect(applySelected).not.toHaveBeenCalled()

    // …and a copy MORE is a change, so the guard is not simply always silent.
    vp.state = { ...vp.state, selected: ['/Group/a', '/Group/b'] }
    vp.reconcile()
    expect(applySelected).toHaveBeenCalledWith(vp.viewer, ['/Group/a', '/Group/b'])
  })

  describe('the camera', () => {
    const frame = { position: [1, 2, 3], target: [0, 0, 0], zoom: 2 }

    it('is written when the interface names one', () => {
      const vp = element({ camera: frame })
      vp.reconcile()
      const [call] = vp.viewer.locationCalls
      expect(call.position).toEqual(frame.position)
      expect(call.zoom).toBe(2)
      // `notify: false` — this is the interface restoring a frame, not the
      // reader moving the camera, and a notification would come straight back
      // as another state patch.
      expect(call.notify).toBe(false)
    })

    it('is not re-written for a frame equal to the one already applied', () => {
      // The reader is dragging the trackball; a re-applied frame would snap the
      // camera back under their hand.
      const vp = settled({ camera: frame })
      vp.state = { ...vp.state, camera: { ...frame } }
      vp.reconcile()
      expect(vp.viewer.setCameraLocationSettings).not.toHaveBeenCalled()
    })

    it('is left alone when the interface names none', () => {
      const vp = element({ camera: null })
      vp.reconcile()
      expect(vp.viewer.setCameraLocationSettings).not.toHaveBeenCalled()
    })
  })

  describe('the cut', () => {
    it('is asserted when it is on and a plane has been placed', () => {
      const vp = element({ cut: true })
      vp.sectionSeed = { normal: [0, 0, -1], point: [0, 0, 0], placed: true }
      vp.reconcile()
      calledWithViewport(applySection, vp)
      expect(suspendSectionCut).not.toHaveBeenCalled()
    })

    it('is suspended when it is off, which leaves the plane where it was', () => {
      // Off is not "forget it": turning it back on must need no second click.
      const vp = element({ cut: false })
      vp.sectionSeed = { normal: [0, 0, -1], point: [0, 0, 0], placed: true }
      vp.reconcile()
      calledWithViewport(suspendSectionCut, vp)
      expect(applySection).not.toHaveBeenCalled()
    })

    it('does neither when it is on but nothing has been cut yet', () => {
      // Armed and waiting for a face. Suspending here would be harmless and
      // asserting would cut by a number nobody chose.
      const vp = element({ cut: true })
      vp.reconcile()
      expect(applySection).not.toHaveBeenCalled()
      expect(suspendSectionCut).not.toHaveBeenCalled()
    })
  })

  describe('the hatch over the cut', () => {
    it('reaches the scene when cutHatch changes, and only then', () => {
      // The toggle is a uniform write inside the library's materials, not a
      // reload and not a recompile — but it is still work per state event, and
      // one event goes out per section-slider step, so it is memo'd against
      // `applied` like the three fields above it.
      const vp = settled({ cutHatch: true })
      vp.state = { ...vp.state, cutHatch: false }
      vp.reconcile()
      expect(setCutHatch).toHaveBeenCalledTimes(1)
      expect(setCutHatch.mock.calls[0][1]).toBe(false)
      expect(vp.applied.cutHatch).toBe(false)
      vp.reconcile()
      expect(setCutHatch).toHaveBeenCalledTimes(1)   // equal again: nothing written
    })

    it('re-asserts itself after a render has rebuilt the caps', () => {
      // `show()` patches fresh materials with the current answer and resets
      // `applied`; the first reconcile afterwards asserts the same value once,
      // the same way `hidden` and `ghost` do.
      const vp = settled({ cutHatch: false })
      vp.applied.cutHatch = null
      vp.reconcile()
      expect(setCutHatch).toHaveBeenCalledTimes(1)
      expect(setCutHatch.mock.calls[0][1]).toBe(false)
    })
  })

  describe('the pixel ratio', () => {
    /** A 2x display, set BEFORE the fake viewer is built so its renderer starts
     *  where the library's constructor would leave it. */
    const retinaScreen = () => {
      vi.stubGlobal('devicePixelRatio', 2)
      onTestFinished(() => vi.unstubAllGlobals())
    }

    it('drops to 1 with retina off, re-tells the hatch and asks for a frame', () => {
      retinaScreen()
      const vp = element({ retina: false, cutHatch: false })
      vp.reconcile()
      expect(vp.viewer.renderer.setPixelRatio).toHaveBeenCalledTimes(1)
      expect(vp.viewer.renderer.getPixelRatio()).toBe(1)
      expect(vp.viewer.update).toHaveBeenCalledWith(true, true)
      // The pitch is counted in framebuffer pixels, so the live caps are told
      // the new ratio — once for `applied`'s first pass and once for this.
      expect(setCutHatch).toHaveBeenCalledTimes(2)
      expect(setCutHatch.mock.calls[1][1]).toBe(false)
    })

    it('goes back to the display\'s own density with retina on', () => {
      retinaScreen()
      const vp = settled({ retina: false })
      vp.state = { ...vp.state, retina: true }
      vp.reconcile()
      expect(vp.viewer.renderer.setPixelRatio).toHaveBeenCalledWith(2)
      expect(vp.viewer.update).toHaveBeenCalledWith(true, true)
    })

    it('leaves the renderer alone while the ratio is already right', () => {
      // `setPixelRatio` re-sizes the canvas and reallocates its drawing buffer,
      // and a reconcile runs on every step of the section slider.
      retinaScreen()
      const off = settled({ retina: false })
      const on = settled({ retina: true })
      off.reconcile()
      on.reconcile()
      for (const each of [off, on]) {
        expect(each.viewer.renderer.setPixelRatio).not.toHaveBeenCalled()
        expect(each.viewer.update).not.toHaveBeenCalled()
      }
    })
  })

  it('hands the viewer the Hover highlight setting, off unless the state turns it on', () => {
    const vp = element()
    vp.box = document.createElement('div')
    vp.reconcile()
    expect(vp.viewer.setHoverHighlight).toHaveBeenLastCalledWith(false)
    vp.state = { ...vp.state, hoverHighlight: true }
    vp.reconcile()
    expect(vp.viewer.setHoverHighlight).toHaveBeenLastCalledWith(true)
  })

  describe('Studio', () => {
    /** A settled viewport with the box its canvas colour is written on. */
    const studio = (state) => {
      const vp = element(state)
      vp.box = document.createElement('div')
      vp.reconcile()
      vi.clearAllMocks()
      return vp
    }
    const turn = (vp, on) => {
      vp.state = { ...vp.state, studio: on }
      vp.reconcile()
    }

    it('reaches the viewer once per turn, and not on a pass that changes something else', () => {
      // `setStudio` swaps lights and edge visibility and asks for a frame, and a
      // reconcile runs on every step of the section slider.
      const vp = studio()
      turn(vp, true)
      vp.state = { ...vp.state, hidden: ['/Group/a'] }
      vp.reconcile()
      turn(vp, true)
      turn(vp, false)
      vp.reconcile()
      expect(vp.viewer.setStudio.mock.calls).toEqual([[true], [false]])
    })

    it('gives the canvas Studio`s colour while on, and the palette`s back after', () => {
      // Inline on the box: the palette's rule writes `--tcv-bg-color` there too.
      const vp = studio()
      const canvas = () => vp.box.style.getPropertyValue('--tcv-bg-color')
      turn(vp, true)
      expect(canvas()).toBe('var(--studio-bg)')
      turn(vp, false)
      expect(canvas()).toBe('')
    })

    it('re-applies the ghosts at Studio`s opacity and back, with the list unchanged', () => {
      const vp = studio({ ghost: ['/Group/b'] })
      turn(vp, true)
      expect(applyGhost).toHaveBeenCalledTimes(1)
      expect(applyGhost).toHaveBeenLastCalledWith(vp.viewer, ['/Group/b'], STUDIO_GHOST_OPACITY)
      turn(vp, false)
      expect(applyGhost).toHaveBeenCalledTimes(2)
      expect(applyGhost).toHaveBeenLastCalledWith(vp.viewer, ['/Group/b'], GHOST_OPACITY)
    })
  })

  it('hands the pins to the comment arrows on every pass', () => {
    // No diffing here on purpose: the arrows reconcile against the list
    // themselves, as the other widgets answer `refresh` on every pass.
    const vp = element({ pins: [{ id: 1 }] })
    vp.reconcile()
    vp.reconcile()
    expect(vp.pins.setPins).toHaveBeenCalledTimes(2)
    expect(vp.pins.setPins).toHaveBeenLastCalledWith(vp.state.pins)
  })

  it('asks for a frame for the section handle on every pass', () => {
    // THE ONLY CALLER OF `refresh` ANYWHERE. The grip is placed from inside the
    // library's render pass (`scene3d.js`), and a cut APPEARING is the one
    // change to it that reaches no library setter of its own — delete this line
    // and the grip waits for whatever the reader happens to touch next, with the
    // whole suite still green. Every pass, and not only when the cut changed:
    // what the cut is doing is this method's other half, and a pass that has
    // already moved the plane is a pass the library was going to redraw anyway.
    const vp = element({ cut: true })
    vp.reconcile()
    vp.reconcile()
    expect(vp.handle.refresh).toHaveBeenCalledTimes(2)
  })

  it('wakes the rotation handles on every pass', () => {
    // Arming the manipulator from a row's menu is one `hmr:state` carrying a
    // tool and a selection at once, and this line is the only thing that draws
    // the handles when it lands; without it they appear only after the hold key
    // has been pressed and let go.
    //
    // `move` and not `turn`: both halves of the widget answer to `move`, and
    // nothing draws under `turn`, so asking about it would pass with the line
    // deleted.
    const vp = element({ tool: 'move', selected: ['/Group/plate'] })
    vp.reconcile()
    vp.reconcile()
    expect(vp.rings.refresh).toHaveBeenCalledTimes(2)
  })

  it('wakes the axis arrows on every pass', () => {
    // THE SAME HOLE ONE WIDGET OVER, and it is wider here: the gizmo's loop
    // stops itself whenever the Move tool is down or nothing is selected, which
    // is most of the time, so this line is what brings the arrows back every
    // time a reader arms the tool or picks a part. Delete it and they appear
    // only after the hold key has been pressed and let go — the one other
    // wake-up there is — with the whole suite still green.
    const vp = element({ tool: 'move', selected: ['/Group/plate'] })
    vp.reconcile()
    vp.reconcile()
    expect(vp.gizmo.refresh).toHaveBeenCalledTimes(2)
  })
})

describe('setState', () => {
  it('ignores a patch that is not an object', () => {
    const vp = element({ hidden: ['/Group/a'] })
    vp.setState(null)
    vp.setState('hidden')
    expect(vp.state.hidden).toEqual(['/Group/a'])
  })

  it('merges rather than replaces', () => {
    const vp = element({ hidden: ['/Group/a'], ghost: ['/Group/b'] })
    vp.setState({ hidden: [] })
    expect(vp.state.hidden).toEqual([])
    expect(vp.state.ghost).toEqual(['/Group/b'])
  })

  describe('the imperative flags', () => {
    it('drops the plane and the offset on __resetCut', () => {
      const vp = element({ cutOffset: 12 })
      vp.sectionSeed = { normal: [0, 0, -1], point: [0, 0, 0], placed: true }
      vp.setState({ __resetCut: true })
      expect(vp.sectionSeed).toBeNull()
      expect(vp.state.cutOffset).toBe(0)
      // Twice, and that is the design rather than a slip: the flag parks the
      // slider, and the reconcile that follows finds `cut: false` and parks it
      // again. Suspending is idempotent — it writes the value the library's own
      // reset writes — so the second call costs nothing and the alternative is a
      // special case in `reconcile` for "somebody already did this".
      calledWithViewport(suspendSectionCut, vp, 2)
      expect('__resetCut' in vp.state).toBe(false)
    })

    it('clears the tape and redraws on __clearMeasure', () => {
      const vp = element()
      vp.measurePicks = [{ point: [0, 0, 0] }]
      vp.measureLabel = 'something'
      vp.setState({ __clearMeasure: true })
      expect(vp.measurePicks).toEqual([])
      expect(vp.measureLabel).toBeNull()
      expect(vp.overlay.refresh).toHaveBeenCalled()
      expect('__clearMeasure' in vp.state).toBe(false)
    })

    it('leaves the flag out even when it is false', () => {
      // Otherwise `state` carries a permanent `__clearMeasure: false`, which is
      // exactly the sort of field somebody later writes a condition against.
      const vp = element()
      vp.measurePicks = [{ point: [0, 0, 0] }]
      vp.setState({ __clearMeasure: false })
      expect(vp.measurePicks).toHaveLength(1)
      expect('__clearMeasure' in vp.state).toBe(false)
    })
  })

  describe('what counts as a reload', () => {
    const views = [{ id: 'a', file: 'a.json' }, { id: 'b', file: 'b.json' }]

    it('a different view reloads, and NOT as a live swap', () => {
      // A different view is a different arrangement of the same parts, whose own
      // extent the camera has to be re-fitted to.
      const vp = element({ views, view: 'a', buildKey: 'k1' })
      vp.load = vi.fn()
      vp.setState({ view: 'b' })
      expect(vp.load).toHaveBeenCalledWith({ live: false })
    })

    it('a new buildKey under the same view is a LIVE swap', () => {
      const vp = element({ views, view: 'a', buildKey: 'k1' })
      vp.load = vi.fn()
      vp.setState({ buildKey: 'k2' })
      expect(vp.load).toHaveBeenCalledWith({ live: true })
    })

    it('both at once is a reload, not a swap: the frame does not survive', () => {
      const vp = element({ views, view: 'a', buildKey: 'k1' })
      vp.load = vi.fn()
      vp.setState({ view: 'b', buildKey: 'k2' })
      expect(vp.load).toHaveBeenCalledWith({ live: false })
    })

    it('the FIRST buildKey is not a swap — there is nothing to keep', () => {
      const vp = element({ views, view: 'a', buildKey: null })
      vp.load = vi.fn()
      vp.setState({ buildKey: 'k1' })
      expect(vp.load).not.toHaveBeenCalled()
    })

    it('a new BASE alone is a live swap too', () => {
      // Choosing another revision in the picker does not reload the page.
      // `base` is where the view file is fetched from, so the same view id
      // under a new base names a DIFFERENT FILE.
      //
      // ALONE, because that really happens: `latest` and the revision it points
      // at carry the SAME commit, so switching between the two moves nothing but
      // the address. Without the base in this rule the element would keep the
      // scene it had and quietly disagree with the URL — a page that says one
      // revision and shows another.
      const vp = element({ views, view: 'a', base: '/project/p/latest/', buildKey: 'k1' })
      vp.load = vi.fn()
      vp.setState({ base: '/project/p/abc/' })
      expect(vp.load).toHaveBeenCalledWith({ live: true })
    })

    it('and with the build key beside it, which is how the swap really arrives', () => {
      // Two revisions of one project differ in both, and the interface sends
      // them in one patch. Still a live swap and NOT a reload: the reader is
      // comparing two builds from one angle, which is the whole reason the frame
      // has to survive.
      const vp = element({ views, view: 'a', base: '/project/p/one/', buildKey: 'k1' })
      vp.load = vi.fn()
      vp.setState({ base: '/project/p/two/', buildKey: 'k2' })
      expect(vp.load).toHaveBeenCalledWith({ live: true })
    })

    it('the FIRST base is not a swap either', () => {
      // The element starts with `base: null` and the interface fills it in
      // beside the first `view`. That is a load with nothing to keep, and it is
      // reached as a first load rather than as a swap.
      const vp = element({ views, view: 'a', base: null, buildKey: null }, null)
      vp.load = vi.fn()
      vp.setState({ base: '/project/p/one/', buildKey: 'k1', view: 'a' })
      expect(vp.load).toHaveBeenCalledWith({ live: false })
    })

    it('loads when a view is named and no scene has been built yet', () => {
      const vp = element({ views, view: 'a' }, null)
      vp.load = vi.fn()
      vp.setState({ hidden: [] })
      expect(vp.load).toHaveBeenCalled()
    })

    it('reconciles instead of reloading for an ordinary patch', () => {
      const vp = element({ views, view: 'a', buildKey: 'k1' })
      vp.load = vi.fn()
      vp.setState({ hidden: ['/Group/a'] })
      expect(vp.load).not.toHaveBeenCalled()
      expect(applyHidden).toHaveBeenCalledWith(vp.viewer, ['/Group/a'])
    })

    it('does not reconcile on the way to a reload', () => {
      // The scene is about to be rebuilt and `applied` reset with it; applying
      // the new state to the OLD scene is work thrown away.
      const vp = element({ views, view: 'a', buildKey: 'k1' })
      vp.load = vi.fn()
      vp.setState({ view: 'b', hidden: ['/Group/a'] })
      expect(applyHidden).not.toHaveBeenCalled()
    })
  })
})

describe('load', () => {
  const views = [{ id: 'a', file: 'a.json' }, { id: 'b', file: 'b.json' }]

  describe('the exits that never reach the library', () => {
    it('says so when the chosen view names no file', async () => {
      // Reachable with a perfectly ordinary `views` list — one entry of it
      // simply carries no file. Nothing is fetched, so the scene stays empty;
      // without an event the interface's `viewError` stays null and block 11's
      // panel is not drawn, which leaves the reader looking at a frame around a
      // hole with nothing anywhere saying why.
      const vp = element({ views: [{ id: 'a' }], view: 'a' }, null)
      await vp.load()
      const event = emitted(vp)
      expect(event.type).toBe(EVENT_ERROR)
      expect(event.detail.stage).toBe('load')
      expect(event.detail.view).toBe('a')
    })

    it('says so when the build lists no views at all', async () => {
      const vp = element({ views: [], view: 'a' }, null)
      await vp.load()
      expect(emitted(vp).type).toBe(EVENT_ERROR)
    })
  })

  describe('the token a guarded document wants', () => {
    // One view file on this site needs a token — the scene of a
    // comparison — and this element is what fetches it, because it
    // fetches every view file it renders and there is deliberately no second
    // entrance. So the secret arrives in `hmr:state` like everything else, and
    // what these two pin is that it is spent on exactly the fetch that wants it.
    afterEach(() => {
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    })

    const refusing = () => {
      const fetching = vi.fn(async () => ({ ok: false, status: 500 }))
      vi.stubGlobal('fetch', fetching)
      vi.spyOn(console, 'error').mockImplementation(() => {})
      return fetching
    }

    it('sends the header where the interface put a token in the state', async () => {
      const fetching = refusing()
      const vp = element({ views,
                           view: 'a',
                           base: '/project/p/aaa/compare/bbb/',
                           token: 'sekrit' }, null)

      await vp.load()

      expect(fetching).toHaveBeenCalledWith('/project/p/aaa/compare/bbb/a.json',
                                            { headers: { 'X-Hammerola-Token': 'sekrit' } })
    })

    it('sends none for a build\'s own view file, which is public', async () => {
      // Sending the secret that publishes with every two-megabyte view fetch
      // would be this element deciding on its own that a public document is a
      // guarded one.
      const fetching = refusing()
      const vp = element({ views, view: 'a', base: '/project/p/dev/' }, null)

      await vp.load()

      expect(fetching).toHaveBeenCalledWith('/project/p/dev/a.json', undefined)
    })
  })

  describe('a failure the element remembers', () => {
    it('is not fetched a second time by an ordinary patch', async () => {
      // The storm this closes: the interface sends `hmr:state` on every `set()`
      // — a node opened in the tree, a view tab, a pin — and the first-load
      // branch fires on `view && !viewer`, which a failed load leaves true.
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const fetching = vi.fn(async () => ({ ok: false, status: 404 }))
      vi.stubGlobal('fetch', fetching)

      const vp = element({ views, view: 'a', base: '/project/p/dev/' }, null)
      await vp.load()
      expect(fetching).toHaveBeenCalledTimes(1)
      expect(vp.loadFailed).toBe('a.json')

      vp.setState({ hidden: ['/Group/a'] })
      vp.setState({ selected: ['/Group/a'] })
      expect(fetching).toHaveBeenCalledTimes(1)

      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    })

    it('stops counting when the reader asks for a different view', () => {
      const vp = element({ views, view: 'a', buildKey: 'k1' }, null)
      vp.loadFailed = 'a.json'
      vp.load = vi.fn()
      vp.setState({ view: 'b' })
      expect(vp.load).toHaveBeenCalledWith({ live: false })
      expect(vp.loadFailed).toBeNull()
    })

    it('stops counting when a new build lands', () => {
      // The likeliest recovery of all: the push that failed to produce a view
      // file is followed by one that did.
      const vp = element({ views, view: 'a', buildKey: 'k1' }, null)
      vp.loadFailed = 'a.json'
      vp.load = vi.fn()
      vp.setState({ buildKey: 'k2' })
      expect(vp.load).toHaveBeenCalledWith({ live: true })
      expect(vp.loadFailed).toBeNull()
    })

    it('stops counting when the reader asks for it again', () => {
      // The deliberate repeat must still fetch. Choosing a revision is a whole
      // navigation and `showView` returns at once for the id already on screen,
      // so on a build with a single view a failed fetch would have no way back
      // short of reloading the page. `__retry` is the interface's Retry button.
      const vp = element({ views, view: 'a', buildKey: 'k1' }, null)
      vp.loadFailed = 'a.json'
      vp.load = vi.fn()
      vp.setState({ __retry: true })
      expect(vp.loadFailed).toBeNull()
      expect(vp.load).toHaveBeenCalledWith({ live: false })
      // Acted on and taken back out, like the other three imperative flags: left
      // in `state` it would read as a viewport permanently retrying.
      expect('__retry' in vp.state).toBe(false)
    })

    it('keeps the frame on a retry of the view that is on screen', () => {
      // A LIVE SWAP WHOSE FETCH FAILED: the previous build is still standing
      // under the reader's camera, and the retry is the same view again, so
      // there is a frame worth carrying across.
      const vp = element({ views, view: 'a', buildKey: 'k2' })
      vp.view = 'a'
      vp.loadFailed = 'a.json'
      vp.load = vi.fn()
      vp.setState({ __retry: true })
      expect(vp.load).toHaveBeenCalledWith({ live: true })
    })

    it('does not, when what is on screen is a different view', () => {
      // A view SWITCH whose fetch failed. Keeping that camera would put the new
      // arrangement under a frame fitted to the old one, which is exactly what
      // an ordinary view change refuses to do.
      const vp = element({ views, view: 'b', buildKey: 'k1' })
      vp.view = 'a'
      vp.loadFailed = 'b.json'
      vp.load = vi.fn()
      vp.setState({ __retry: true })
      expect(vp.load).toHaveBeenCalledWith({ live: false })
    })
  })

  describe('the count the interface draws its bar from', () => {
    // The view file comes in as a body the test feeds chunk by chunk, and
    // animation frames run only when the test runs them.
    let feed
    beforeEach(() => {
      stubFrames()
      const body = new ReadableStream({ start(controller) { feed = controller } })
      vi.stubGlobal('fetch', vi.fn(async () => new Response(body)))
    })
    afterEach(() => {
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    })

    const send = (text) => feed.enqueue(new TextEncoder().encode(text))
    const said = (vp) => vp.dispatchEvent.mock.calls.map(([event]) => [event.type, event.detail])
    const loading = () => {
      const vp = element({ views: [{ id: 'a', file: 'a.json', bytes: 9 }], view: 'a', base: '/p/' }, null)
      vp.show = vi.fn(async () => {})
      return vp
    }

    it('tells the running total once a frame, and that every byte is in two painted frames before the parse', async () => {
      const parse = vi.spyOn(JSON, 'parse')
      const vp = loading()
      const loaded = vp.load()
      send('{"a":')
      send('[1]')
      await drained()
      expect(said(vp)).toEqual([])
      runFrames()
      // The last chunk asks for a frame of its own, which the end of the body
      // takes back: `done` is told at once.
      send('}')
      feed.close()
      await drained()
      expect(said(vp)).toEqual([
        [EVENT_PROGRESS, { view: 'a', received: 8, total: 9, done: false }],
        [EVENT_PROGRESS, { view: 'a', received: 9, total: 9, done: true }],
      ])
      runFrames()
      await drained()
      expect(parse).not.toHaveBeenCalledWith('{"a":[1]}')
      runFrames()
      await loaded
      expect(parse).toHaveBeenCalledWith('{"a":[1]}')
      expect(vp.show.mock.calls[0][0]).toEqual({ a: [1] })
      expect(said(vp)).toHaveLength(2)
    })

    it('is not started again by an ordinary patch while it comes in', async () => {
      // Every `set()` of the interface sends `hmr:state`, and with no scene yet
      // the first-load branch would fetch the same file again from its first
      // byte, the bar going back to nothing.
      const vp = loading()
      const loaded = vp.load()
      send('{"a":')
      await drained()
      vp.setState({ hidden: ['/Group/a'] })
      expect(fetch).toHaveBeenCalledTimes(1)
      send('[1]}')
      feed.close()
      await drained()
      runFrames()
      await drained()
      runFrames()
      await loaded
      expect(vp.fetching).toBe(0)
    })

    it('is held by the load started last, which an overtaken one does not let go', async () => {
      // A view chosen while the first one comes in: when the first ends, the
      // second is still on its way and a patch must not start it again.
      const feeds = []
      vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream({ start(c) { feeds.push(c) } }))))
      const vp = element({ views: [{ id: 'a', file: 'a.json', bytes: 2 }, { id: 'b', file: 'b.json', bytes: 2 }],
                           view: 'a', base: '/p/' }, null)
      vp.show = vi.fn(async () => {})
      const first = vp.load()
      await drained()
      vp.setState({ view: 'b' })
      await drained()
      feeds[0].enqueue(new TextEncoder().encode('{}'))
      feeds[0].close()
      await drained()
      runFrames()
      await drained()
      runFrames()
      await first
      vp.setState({ hidden: ['/Group/a'] })
      expect(fetch).toHaveBeenCalledTimes(2)
    })

    it('says nothing for a load a newer one has overtaken', async () => {
      const vp = loading()
      const loaded = vp.load()
      send('{"a":[1]}')
      await drained()
      // A newer load took the token while this one's frame was pending.
      vp.loadToken += 1
      runFrames()
      feed.close()
      await drained()
      runFrames()
      await drained()
      runFrames()
      await loaded
      expect(vp.dispatchEvent).not.toHaveBeenCalled()
    })
  })
})

describe('show', () => {
  const views = [{ id: 'a', file: 'a.json' }]


  /** A `show()` that runs to the END, and the only one in this file.
   *
   * Every other test here stops at one of the early exits, because the loader is
   * mocked into throwing — right for them, and useless for the one question
   * below: IS THE HATCH REACHED AT ALL. Nothing else can ask it. The hatch is
   * applied on exactly one line, on the far side of `render()`, and a viewport
   * that stopped calling it renders a perfect page with a flat fill where the
   * cut should be hatched — no error, no warning, nothing to notice.
   *
   * `new Viewer(...)` handing back a prepared object is not a trick: a
   * constructor that returns an object returns that object, which is what lets
   * the real pipeline run against `fakeViewer()` — the same fake `internals()`,
   * `reconcile()` and the whole section suite already drive. Only the two
   * methods `show()` itself calls are added on top of it.
   *
   * `THREE` is the namespace the library brings, absent unless a case asks
   * where it goes: every widget it is handed to is a stub here.
   */
  function rendering(THREE = undefined) {
    const viewer = fakeViewer()
    viewer.render = vi.fn()
    viewer.resizeCadView = vi.fn()
    // THE UNDO IS REGISTERED BY THE FUNCTION THAT FILLS THE QUEUE, before it
    // fills it. `vi.clearAllMocks` (the beforeEach at the top of this file)
    // clears CALLS and not queued implementations, so a `mockImplementationOnce`
    // that nothing consumed — a test that failed before reaching `show`, or one
    // added later that stops calling it — is taken by whichever test runs NEXT,
    // which then silently drives a library that loads instead of one that
    // throws. `onTestFinished` runs per test at the point of use, so the cleanup
    // cannot be separated from what it cleans up and no test's safety depends on
    // which test sits after it in the file. An `afterEach` elsewhere in the
    // describe would do the same job while being exactly that: positional.
    onTestFinished(() => loadViewerLibrary.mockReset())
    loadViewerLibrary.mockImplementationOnce(async () => ({
      Viewer: function Viewer() { return viewer },
      Display: function Display() {},
      THREE,
    }))
    const vp = element({ views, view: 'a' }, null)
    // What `connectedCallback` would have set. The box carries no
    // `.tcv_cad_viewer`, so `measureChrome` returns before touching a layout
    // jsdom does not compute.
    vp.box = document.createElement('div')
    vp.chrome = [0, 0]
    return { vp, viewer }
  }

  it('hatches the cut faces of the scene it has just rendered', async () => {
    const { vp, viewer } = rendering()
    await vp.show({ parts: [] }, { view: 'a', token: 0 })

    // It really reached the end — the model event, not the error panel. Without
    // this the assertions below could all hold on a `show()` that threw before
    // the hatch and told the reader so.
    const types = vp.dispatchEvent.mock.calls.map(([event]) => event.type)
    expect(types).toContain(EVENT_MODEL)
    expect(types).not.toContain(EVENT_ERROR)
    expect(vp.loadFailed).toBeNull()

    // The guarded entry point, once, on THIS scene's internals — carrying the
    // checkbox's current answer, so a scene never renders hatched against the
    // reader's setting.
    expect(safeHatch).toHaveBeenCalledTimes(1)
    expect(safeHatch.mock.calls[0][0].clipping).toBe(viewer.clipping)
    expect(safeHatch.mock.calls[0][1]).toBe(vp.state.cutHatch)
    // ...and AFTER `render()`, which is the whole of when it is possible: the
    // library builds the cap meshes in there and throws them away on `clear()`,
    // so the same call one line earlier would patch nothing and say nothing.
    expect(safeHatch.mock.invocationCallOrder[0])
      .toBeGreaterThan(viewer.render.mock.invocationCallOrder[0])
  })

  it('draws the model once on the next frame, however many renders were asked for in this one', async () => {
    // One wheel zoom to the cursor alone asks for two (`frames.js`).
    stubFrames()
    onTestFinished(() => vi.unstubAllGlobals())
    const { vp, viewer } = rendering()
    const render = viewer.update
    await vp.show({ parts: [] }, { view: 'a', token: 0 })
    runFrames()
    render.mockClear()
    viewer.update(true, false)
    viewer.update(false, true)
    viewer.update(false, false)
    expect(render).not.toHaveBeenCalled()
    runFrames()
    expect(render.mock.calls).toEqual([[true, true]])
  })

  it('fences the renders on the renderer\'s own context', async () => {
    stubFrames()
    onTestFinished(() => vi.unstubAllGlobals())
    const { vp, viewer } = rendering()
    const gl = { SYNC_GPU_COMMANDS_COMPLETE: 1, fenceSync: vi.fn(() => ({})), flush() {}, deleteSync() {} }
    viewer.renderer.getContext = () => gl
    await vp.show({ parts: [] }, { view: 'a', token: 0 })
    viewer.update(true, true)
    runFrames()
    expect(gl.fenceSync).toHaveBeenCalled()
  })

  it('draws a refit in the same task, with no frame run', async () => {
    // A resize resets the drawing buffer, which shows blank until drawn.
    stubFrames()
    onTestFinished(() => vi.unstubAllGlobals())
    const { vp, viewer } = rendering()
    const render = viewer.update
    viewer.resizeCadView = vi.fn(() => viewer.update(true))
    await vp.show({ parts: [] }, { view: 'a', token: 0 })
    runFrames()
    render.mockClear()
    vp.refit()
    expect(render.mock.calls).toEqual([[true, true]])
  })

  it('draws a pending render before a pick reads the pick buffer', async () => {
    stubFrames()
    onTestFinished(() => vi.unstubAllGlobals())
    const { vp, viewer } = rendering()
    const render = viewer.update
    const pickAt = viewer.idPicker.pickAt = vi.fn(() => null)
    await vp.show({ parts: [] }, { view: 'a', token: 0 })
    runFrames()
    render.mockClear()
    viewer.update(true, false)
    viewer.idPicker.pickAt(10, 20)
    expect(render).toHaveBeenCalledTimes(1)
    expect(render.mock.invocationCallOrder[0]).toBeLessThan(pickAt.mock.invocationCallOrder[0])
  })

  it('builds the camera the reader chose, and switches it on the standing scene', async () => {
    // The Settings card's Perspective: passed to `render()`, which makes a new
    // camera every time, and switched without a reload when it changes after.
    const { vp, viewer } = rendering()
    vp.state.perspective = true
    await vp.show({ parts: [] }, { view: 'a', token: 0 })
    expect(viewer.render.mock.calls[0][2].ortho).toBe(false)
    expect(viewer.switchCamera).not.toHaveBeenCalled()

    vp.state = { ...vp.state, perspective: false }
    vp.reconcile()
    vp.reconcile()
    expect(viewer.switchCamera.mock.calls).toEqual([[true]])
    vp.state = { ...vp.state, perspective: true }
    vp.reconcile()
    expect(viewer.switchCamera.mock.calls).toEqual([[true], [false]])
    expect(viewer.render).toHaveBeenCalledTimes(1)
  })

  it('leaves the camera to the next render while the viewer has none', async () => {
    // A failed render leaves the library without a camera to switch, and
    // `switchCamera` throws there on every reconcile.
    const { vp, viewer } = rendering()
    viewer.render.mockImplementation(() => {
      viewer.ready = false
      throw new Error('no WebGL')
    })
    await vp.show({ parts: [] }, { view: 'a', token: 0 })
    viewer.switchCamera.mockImplementation(() => { throw new TypeError('rendered is undefined') })
    vp.state = { ...vp.state, perspective: true }
    expect(() => vp.reconcile()).not.toThrow()
    expect(viewer.switchCamera).not.toHaveBeenCalled()
  })

  it('stands the frame on screen again after the switch, as the new camera shows it', async () => {
    // `switchCamera` keeps the eye where it was; an ortho camera wants it
    // `camera_distance` back, or the near plane cuts what a close perspective
    // eye was looking at.
    const { vp, viewer } = rendering()
    vp.state.perspective = true
    await vp.show({ parts: [] }, { view: 'a', token: 0 })
    viewer.camera.camera_distance = 100
    viewer.getCameraLocationSettings = () => ({
      position: [1, 2, 23], quaternion: [0, 0, 0, 1], target: [1, 2, 3], zoom: 2,
    })
    viewer.locationCalls.length = 0
    vp.state = { ...vp.state, perspective: false }
    vp.reconcile()
    expect(viewer.switchCamera.mock.invocationCallOrder[0])
      .toBeLessThan(viewer.setCameraLocationSettings.mock.invocationCallOrder.at(-1))
    expect(viewer.locationCalls).toEqual([{
      position: [1, 2, 103], quaternion: [0, 0, 0, 1], target: [1, 2, 3], zoom: 2, notify: true,
    }])
  })

  /** An ortho camera at zoom 2 down -Z after a pan, its target 40 behind the
   *  top face of a 20 mm cube and the eye `camera_distance` (60) before the
   *  target, beside the perspective camera the library would switch to: one
   *  that frames at 60 what ortho frames at zoom 1 (`Camera._perspectiveFov`
   *  in the fork). */
  function switching() {
    const ortho = orthoCamera({ eye: [3, 2, 30], halfW: 20, halfH: 15, zoom: 2 })
    realCamera(THREE, ortho)
    const persp = perspectiveCamera(THREE, {
      fov: THREE.MathUtils.radToDeg(2 * Math.atan(15 / 60)), distance: 60,
    })
    const viewer = fakeViewer({ camera: ortho, other: persp, target: [3, 2, -30] })
    boxScene(THREE, viewer, { min: [-10, -10, -10], max: [10, 10, 10] })
    viewer.getCameraLocationSettings = () => {
      const p = viewer.camera.getPosition()
      return { position: [p.x, p.y, p.z], quaternion: null,
               target: viewer.getCameraTarget(), zoom: viewer.getCameraZoom() }
    }
    const vp = element({}, viewer)
    vp.box = document.createElement('div')
    vp.chrome = [0, 0]
    return { vp, viewer, ortho, persp }
  }

  it('keeps the surface in the centre in its place and size into perspective, and the ortho picture back', () => {
    const { vp, viewer, ortho, persp } = switching()
    // Two marks on the top face, off the centre.
    const marks = [[7, 2, 10], [3, -1, 10]]
    const seen = (camera) => marks.map((p) => camera.project(p).slice(0, 2))
    const before = seen(ortho)

    vp.state = { ...vp.state, perspective: true }
    vp.reconcile()
    expect(viewer.switchCamera.mock.calls).toEqual([[false]])
    seen(persp).forEach((at, i) => {
      expect(at[0]).toBeCloseTo(before[i][0], 9)
      expect(at[1]).toBeCloseTo(before[i][1], 9)
    })
    // The switch's own frame, and no other.
    expect(viewer.locationCalls).toHaveLength(0)

    vp.state = { ...vp.state, perspective: false }
    vp.reconcile()
    seen(ortho).forEach((at, i) => {
      expect(at[0]).toBeCloseTo(before[i][0], 9)
      expect(at[1]).toBeCloseTo(before[i][1], 9)
    })
  })

  it('evens the perspective pan out on a canvas taller than wide, on a refit and on a switch', () => {
    const { vp, viewer } = switching()
    viewer.resizeCadView = vi.fn()
    Object.defineProperties(vp.box, {
      clientWidth: { value: 400 }, clientHeight: { value: 800 },
    })
    vp.refit()
    expect(viewer.setPanSpeed).toHaveBeenLastCalledWith(1, false)
    vp.state = { ...vp.state, perspective: true }
    vp.reconcile()
    expect(viewer.setPanSpeed).toHaveBeenLastCalledWith(2, false)
    vp.refit()
    expect(viewer.setPanSpeed).toHaveBeenLastCalledWith(2, false)
    vp.state = { ...vp.state, perspective: false }
    vp.reconcile()
    expect(viewer.setPanSpeed).toHaveBeenLastCalledWith(1, false)
  })

  it('orders the coplanar parts of the scene it has just rendered', async () => {
    // The offsets live on the materials `render()` builds, so a call before it
    // would land on the outgoing scene's materials and change nothing on screen.
    const { vp, viewer } = rendering()
    viewer.nestedGroup = { groups: {} }
    settleCoplanar.mockReturnValueOnce(new Map([['/Group/a', 0], ['/Group/b', 2]]))
    await vp.show({ parts: [] }, { view: 'a', token: 0 })

    const types = vp.dispatchEvent.mock.calls.map(([event]) => event.type)
    expect(types).toContain(EVENT_MODEL)
    // The beds go behind the deepest part it pushed back.
    expect(vp.beds.behind).toHaveBeenLastCalledWith(2)
    expect(settleCoplanar).toHaveBeenCalledTimes(1)
    expect(settleCoplanar.mock.calls[0][0]).toBe(viewer.nestedGroup)
    expect(settleCoplanar.mock.calls[0][1]).toBe(viewer.render.mock.calls[0][0])
    expect(settleCoplanar.mock.invocationCallOrder[0])
      .toBeGreaterThan(viewer.render.mock.invocationCallOrder[0])
  })

  it('puts the section handle into the scene it has just rendered', async () => {
    // The grip is a group of meshes IN the library's scene, so the scene it was
    // standing in has to hand it over to the one that replaces it. On a first
    // render there is nothing to detach from — that half is asked about in the
    // re-stage block below — and this is the half that must happen on every
    // render there is: AFTER `render()`, because the scene the group joins is
    // the one that call builds.
    const { vp, viewer } = rendering()
    await vp.show({ parts: [] }, { view: 'a', token: 0 })

    const types = vp.dispatchEvent.mock.calls.map(([event]) => event.type)
    expect(types).toContain(EVENT_MODEL)
    expect(vp.handle.attach).toHaveBeenCalledTimes(1)
    expect(vp.handle.attach.mock.invocationCallOrder[0])
      .toBeGreaterThan(viewer.render.mock.invocationCallOrder[0])
  })

  it('keeps the three namespace the library brought, for the comment normal', async () => {
    // The comment tool casts its ray at the picked part with `vp.three`
    // (`meshNormalAt` in tools.js). Without it the tool falls back to the probe
    // rings without a word, and a comment on a part a few pixels across stores
    // no normal.
    const THREE = { Raycaster: function Raycaster() {} }
    const { vp } = rendering(THREE)
    await vp.show({ parts: [] }, { view: 'a', token: 0 })

    const types = vp.dispatchEvent.mock.calls.map(([event]) => event.type)
    expect(types).toContain(EVENT_MODEL)
    expect(vp.three).toBe(THREE)
  })

  it('ends a drag of the section handle before it replaces the scene', async () => {
    // The grip's press is taken in a window listener of the viewport's, so
    // neither `endGesture` nor the idle clock that defers this swap ever sees it:
    // without this call a reader holding the arrow when a build lands keeps
    // dragging against a scene that is gone, and the depth the interface prints
    // stops matching the plane. BEFORE `render()` is the whole of it — the
    // gesture has to conclude against the scene it was measured on.
    const { vp, viewer } = rendering()
    await vp.show({ parts: [] }, { view: 'a', token: 0 })

    const types = vp.dispatchEvent.mock.calls.map(([event]) => event.type)
    expect(types).toContain(EVENT_MODEL)
    expect(vp.handle.endDrag).toHaveBeenCalledTimes(1)
    expect(vp.handle.endDrag.mock.invocationCallOrder[0])
      .toBeLessThan(viewer.render.mock.invocationCallOrder[0])
  })

  it('ends a drag of an axis arrow before it replaces the scene', async () => {
    // The same sibling-layer blindness, and what it costs is worse than a
    // printed number: an unconcluded move leaves the part displaced in
    // `vp.moved` with nothing in the document claiming it, so the next push
    // sends it home under the reader's hand — and three capture-phase listeners
    // stay on the window holding a scene that has gone. BEFORE `render()`,
    // because the gesture has to conclude against the scene it was measured on.
    const { vp, viewer } = rendering()
    await vp.show({ parts: [] }, { view: 'a', token: 0 })

    // The same guard both neighbours in this describe take first: without it the
    // assertions below could be resting on a `show()` that threw and put an
    // error panel in front of the reader.
    const types = vp.dispatchEvent.mock.calls.map(([event]) => event.type)
    expect(types).toContain(EVENT_MODEL)
    expect(vp.gizmo.endDrag).toHaveBeenCalledTimes(1)
    expect(vp.gizmo.endDrag.mock.invocationCallOrder[0])
      .toBeLessThan(viewer.render.mock.invocationCallOrder[0])
  })

  it('ends a drag of a turn ring before it replaces the scene', async () => {
    // The fourth gesture that can be live when a build lands, and the one
    // nothing else can see at all: the press was taken in a window listener the
    // rings own, so neither `endGesture` nor the idle clock knows there is a
    // hand down. Unconcluded, the part stands TURNED in `vp.moved` with nothing
    // in the document claiming it, and the next push straightens it.
    const { vp, viewer } = rendering()
    await vp.show({ parts: [] }, { view: 'a', token: 0 })

    const types = vp.dispatchEvent.mock.calls.map(([event]) => event.type)
    expect(types).toContain(EVENT_MODEL)
    expect(vp.rings.endDrag).toHaveBeenCalledTimes(1)
    expect(vp.rings.endDrag.mock.invocationCallOrder[0])
      .toBeLessThan(viewer.render.mock.invocationCallOrder[0])
  })

  it('renders a scene unhatched when the box is unticked', async () => {
    // The flag is the point of the wire: without it the viewport would hatch
    // every cut face whatever the section popover says.
    const { vp, viewer } = rendering()
    vp.state = { ...vp.state, cutHatch: false }
    await vp.show({ parts: [] }, { view: 'a', token: 0 })

    const types = vp.dispatchEvent.mock.calls.map(([event]) => event.type)
    expect(types).toContain(EVENT_MODEL)
    expect(safeHatch).toHaveBeenCalledTimes(1)
    expect(safeHatch.mock.calls[0][0].clipping).toBe(viewer.clipping)
    expect(safeHatch.mock.calls[0][1]).toBe(false)
  })

  it('colours each cut face with the part it cuts', async () => {
    // THE FEATURE, and the only place anything can check it: the flag is handed
    // to the library and everything it does with it is on a GPU. Asserted on the
    // options object that REACHES `render()` rather than on the constant in
    // options.js, so it covers the delivery as well as the value — a `render`
    // that stopped being given `viewerOptions` would pass a pin on the constant.
    //
    // What is lost without it is not subtle. The library's default colours a cap
    // by `PLANE_COLORS[theme][index]` — by WHICH CLIP PLANE cut it — so every
    // cut this viewport makes comes back the same red, and a plate, a post and a
    // cap read as one material, which is the one thing a section drawing is for.
    // The hatch inherits the same loss: its ink is mixed from `diffuse`, which is
    // the cap's colour, so the lines would go red with the fill.
    const { vp, viewer } = rendering()
    await vp.show({ parts: [] }, { view: 'a', token: 0 })

    expect(viewer.render).toHaveBeenCalledTimes(1)
    const [, , options] = viewer.render.mock.calls[0]
    expect(options.clipObjectColors).toBe(true)
  })

  it('turns Studio on for the viewer it builds, and leaves it on for the next scene untold', async () => {
    // A viewer just built starts without Studio and is told once. The library
    // keeps it on across `clear()` and `render()` (`setStudio`), so the next
    // scene on the same viewer asks nothing of it; its ghosts are new, though,
    // and take Studio's opacity.
    const { vp, viewer } = rendering()
    vp.state = { ...vp.state, studio: true, ghost: ['/Group/b'] }
    await vp.show({ parts: [] }, { view: 'a', token: 0 })
    expect(viewer.setStudio.mock.calls).toEqual([[true]])

    // The second scene, on the same viewer; `rendering()`'s undo resets this too.
    viewer.clear = vi.fn()
    loadViewerLibrary.mockImplementationOnce(async () => ({
      Viewer: function Viewer() { return viewer },
      Display: function Display() {},
    }))
    applyGhost.mockClear()
    await vp.show({ parts: [] }, { view: 'a', token: 0 })

    const types = vp.dispatchEvent.mock.calls.map(([event]) => event.type)
    expect(types.filter((type) => type === EVENT_MODEL)).toHaveLength(2)
    expect(types).not.toContain(EVENT_ERROR)
    expect(viewer.clear).toHaveBeenCalledTimes(1)
    expect(viewer.setStudio).toHaveBeenCalledTimes(1)
    expect(vp.box.style.getPropertyValue('--tcv-bg-color')).toBe('var(--studio-bg)')
    expect(applyGhost).toHaveBeenCalledWith(viewer, ['/Group/b'], STUDIO_GHOST_OPACITY)
  })

  it('undoes the loader it queued, with nothing in the test doing it by hand', () => {
    // THE MINE AND ITS UNDO, in one test and without ordering: `rendering()`
    // queues a one-shot implementation, and this deliberately never calls
    // `show()` — exactly what a test that failed early would leave behind.
    //
    // The assertion is registered BEFORE `rendering()` on purpose. Vitest runs
    // `onTestFinished` hooks in REVERSE registration order (verified, not
    // assumed), so the helper's own undo — registered second — runs first, and
    // this then observes whatever it left. That is what makes this test execute
    // the real cleanup instead of a copy of it: calling `mockReset()` here by
    // hand would have proved only that vitest's `mockReset` works.
    //
    // Both failures it catches are silent and both land in an unrelated test: a
    // cleanup that never ran leaves a loader that LOADS, and a `mockClear` in
    // place of `mockReset` leaves the queue untouched while looking like tidying.
    onTestFinished(() => expect(loadViewerLibrary()).rejects.toThrow('no library here'))
    rendering()
  })

  it('says so when the payload is not a model at all', async () => {
    // A view file that parsed into a JSON scalar must not exit silently:
    // without `hmr:error` the interface's panel is never drawn, and without
    // `loadFailed` the next `hmr:state` — one arrives on every click in the
    // tree — fetches it again (both halves of block 11).
    const vp = element({ views, view: 'a' }, null)
    await vp.show(42, { view: 'a', token: 0 })
    const event = emitted(vp)
    expect(event.type).toBe(EVENT_ERROR)
    expect(event.detail.stage).toBe('render')
    expect(event.detail.view).toBe('a')

    vp.load = vi.fn()
    vp.setState({ hidden: ['/Group/a'] })
    expect(vp.load).not.toHaveBeenCalled()
  })

  it('remembers a render failure even for a view with no name', async () => {
    // `loadFailed` is only ever READ as a yes/no, and the name it stores is
    // perfectly able to be null: a build whose views carry no `id`, on an
    // element that has not settled one either. Storing that null switches the
    // guard off at the one moment it is there for — so this stores `true`,
    // exactly as the no-file exit in `load` does.
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const vp = element({ views: [{ id: null, file: 'a.json' }], view: 'a' }, null)
    await vp.show({ parts: [] }, { view: null, token: 0 })
    expect(vp.loadFailed).toBe(true)
    expect(emitted(vp).detail.stage).toBe('render')

    vp.load = vi.fn()
    vp.setState({ hidden: ['/Group/a'] })
    expect(vp.load).not.toHaveBeenCalled()
    vi.restoreAllMocks()
  })
})

describe('the overlay laid over the model', () => {
  // THE SECOND SOURCE OF PARTS: a rough body the proposal panel assembled in the
  // browser (ui/src/proposalgeom.js), which belongs to no build and is fetched
  // from nowhere. Everything here is about the one property that cannot be read
  // off the source — that the two sources are composed in ONE place, so a
  // rebuild landing under an open panel puts the overlay back without anybody
  // asking it to.
  //
  // The whole pipeline runs, exactly as the `show` block above runs it once: the
  // loader is given a working implementation for the length of the test, because
  // a re-stage is a SECOND render and there is no way to ask about the second
  // one without reaching the first.
  const views = [{ id: 'a', file: 'a.json' }]

  /** A part in the shape `buildProposal` hands over: a name, a colour, a mesh. */
  const body = (name) => ({
    id: `/proposal/${name}`,
    type: 'shapes',
    subtype: 'solid',
    name,
    color: '#9aa3ad',
    alpha: 1,
    state: [1, 1],
    loc: [[0, 0, 0], [0, 0, 0, 1]],
    shape: { vertices: [], triangles: [], normals: [], edges: [], obj_vertices: [] },
  })

  /** A view document in the shape the hub publishes one. */
  const model = (...parts) => ({
    version: 3,
    name: 'Group',
    id: '/Group',
    loc: [[0, 0, 0], [0, 0, 0, 1]],
    bb: { xmin: 0, xmax: 1, ymin: 0, ymax: 1, zmin: 0, zmax: 1 },
    normal_len: 0,
    parts: (parts.length ? parts : ['plate'])
      .map((part) => ({ ...body(part), id: `/Group/${part}` })),
  })

  /**
   * What a `render()` call was given, read at both storeys.
   *
   * `names` and `ids` are the ROOT's own children — where the model's parts sit
   * and where the overlay's group sits beside them — and `proposal` is that group,
   * `undefined` when there is no overlay at all. The bodies hang under a group
   * of their own so that a proposal body named after a real part cannot take
   * that part's path.
   */
  const rendered = (viewer, nth = -1) => {
    const calls = viewer.render.mock.calls
    const [scene] = calls.at(nth)
    const proposal = scene.parts.find((part) => Array.isArray(part.parts))
    return {
      scene,
      proposal,
      names: scene.parts.map((part) => part.name),
      ids: scene.parts.map((part) => part.id),
      bodies: proposal ? proposal.parts.map((part) => part.name) : [],
      bodyIds: proposal ? proposal.parts.map((part) => part.id) : [],
    }
  }

  /**
   * A viewport whose library LOADS, for as many renders as the test asks for.
   *
   * `rendering()` in the block above queues one implementation because one
   * render is all it needs; here the subject is the second and the third, so the
   * implementation stands for the test and is reset at the end of it — the same
   * `onTestFinished` arrangement, and for the same reason: a queued loader that
   * nothing consumed is a mine for whichever test runs next.
   *
   * `clear` and `getCameraLocationSettings` are added on top of `fakeViewer()`
   * for the two things a re-stage does that a first render does not: it replaces
   * a scene that is already there, and it carries the reader's frame across.
   */
  function staging() {
    const viewer = fakeViewer()
    viewer.render = vi.fn()
    viewer.resizeCadView = vi.fn()
    viewer.clear = vi.fn()
    viewer.getCameraLocationSettings = () => ({
      position: [1, 2, 3], quaternion: [0, 0, 0, 1], target: [0, 0, 0], zoom: 2,
    })
    onTestFinished(() => loadViewerLibrary.mockReset())
    loadViewerLibrary.mockImplementation(async () => ({
      Viewer: function Viewer() { return viewer },
      Display: function Display() {},
    }))
    const vp = element({ views, view: 'a', base: '/project/p/dev/' }, null)
    vp.box = document.createElement('div')
    vp.chrome = [0, 0]
    return { vp, viewer }
  }

  it('lays its parts beside the model\'s own, in one document', async () => {
    const { vp, viewer } = staging()
    await vp.show(model(), { view: 'a', token: 0 })
    expect(rendered(viewer).names).toEqual(['plate'])

    await vp.setOverlay([body('result'), body('krepezh1')])

    expect(viewer.render).toHaveBeenCalledTimes(2)
    // UNDER A GROUP OF THEIR OWN, which is the one storey between them and the
    // model's parts. The library descends into anything carrying `parts`
    // (`isShapeTree`), so this is the shape a pushed view file already uses for
    // the model's own groups — and it is what makes a name collision below
    // impossible rather than unlikely.
    expect(rendered(viewer).names).toEqual(['plate', 'proposal'])
    expect(rendered(viewer).bodies).toEqual(['result', 'krepezh1'])
    // A group answers for no catalogue record, which is the rule
    // `treeFromShapes` keeps and the reason it puts a `key` on leaves only.
    expect('key' in rendered(viewer).proposal).toBe(false)
  })

  it('cannot take a model part\'s path, however the bodies are named', async () => {
    // NAMING A MOCK AFTER THE THING IT MOCKS IS THE POINT of the panel — the
    // motor the bracket has to clear, the wall it bolts to — so a body called
    // `post` over a model that has a `post` is the expected case and not an edge
    // one. Flat beside the model's parts the two shared `/Group/post`: one entry
    // in `nestedGroup.groups`, one row in the tree, one path in the measurement
    // backend, and the real part's eye hiding the proposal body instead of it.
    const { vp, viewer } = staging()
    await vp.show(model('post'), { view: 'a', token: 0 })

    await vp.setOverlay([body('post')])

    expect(rendered(viewer).ids).toEqual(['/Group/post', '/Group/proposal'])
    expect(rendered(viewer).bodyIds).toEqual(['/Group/proposal/post'])

    // AND THE TREE SAYS THE SAME, which is the half that decides it: every path
    // the interface sends back in `hidden`, `ghost` and `selected` is spelled by
    // the walk and not by the id. The REAL `treeFromShapes` — this file mocks it
    // for every other question — because agreeing with it is the whole point of
    // the surgery, and a mock cannot disagree with anything.
    const { treeFromShapes: walk } = await vi.importActual('../src/viewport/parts.js')
    const tree = walk(rendered(viewer).scene, null)
    expect(tree.children.map((row) => row.id)).toEqual(['/Group/post', '/Group/proposal'])
    expect(tree.children[1].children.map((row) => row.id))
      .toEqual(['/Group/proposal/post'])
    // The group is a group to the walk as well — no `key`, and children rather
    // than a leaf's `known`.
    expect(tree.children[1].key).toBeUndefined()
  })

  it('steps aside for a model that has published a group of that name', async () => {
    // A model may legitimately call one of its own groups `proposal`. The overlay
    // takes the first free name instead of merging into it — the same "first
    // free" the panel mints body names by — so the collision above stays
    // impossible rather than merely unlikely.
    const { vp, viewer } = staging()
    await vp.show(model('proposal', 'proposal2'), { view: 'a', token: 0 })

    await vp.setOverlay([body('result')])

    expect(rendered(viewer).names).toEqual(['proposal', 'proposal2', 'proposal3'])
    expect(rendered(viewer).bodyIds).toEqual(['/Group/proposal3/result'])
  })

  it('tells its own bodies from the model\'s parts when the interface asks', async () => {
    // WHAT THE INTERFACE CANNOT WORK OUT FOR ITSELF. It refuses the Comment tool
    // a body of the proposal — a task filed in the build's terms about a body
    // that is in no build — and reads the same answer to tell a drag of such a
    // body, which edits the panel's document, from a drag of a part, which files
    // one. All either tool carries is a path. The group's name is minted HERE,
    // against the model's own parts, so a model that publishes a `proposal` of
    // its own is exactly the case a `proposal|proposal2` match over paths would
    // answer wrongly: `/Group/proposal/post` is that model's own part, and the
    // overlay is next door under `proposal2`.
    const { vp } = staging()
    await vp.show(model('proposal'), { view: 'a', token: 0 })

    // Nothing is staged yet, so nothing on screen is the overlay's.
    expect(vp.isOverlay('/Group/proposal2/result')).toBe(false)

    await vp.setOverlay([body('result')])

    expect(vp.isOverlay('/Group/proposal2/result')).toBe(true)
    expect(vp.isOverlay('/Group/proposal/post')).toBe(false)
    expect(vp.isOverlay('/Group/post')).toBe(false)
    // THE GROUP ITSELF COUNTS, and "nothing picks it in the scene" is only half
    // the doors: it is a ROW OF THE TREE, a row is selected with the mouse, and
    // the selection the interface sends is the node's own id. Selected, it heads
    // a measurement's comment `proposal` — the same task about a body in no build
    // that one of its children would be.
    expect(vp.isOverlay('/Group/proposal2')).toBe(true)
    // AND THE BOUNDARY IT SITS ON, because the lazy spelling of the line above
    // — `startsWith(at)`, no separator and no equality — passes every other
    // assertion in this file while claiming a model part honestly called
    // `proposal2x` for the overlay, and dragging it as a body of the proposal.
    expect(vp.isOverlay('/Group/proposal2x')).toBe(false)
  })

  it('names the body a path is, which is what the panel can find a node by', async () => {
    // ONE SEGMENT FURTHER IN than the question above, and the Move tool is what
    // asks it: a drag of one reaches the panel as `hmr:proposalmove` naming the
    // BODY, because the proposal document holds bodies by name and has no paths in
    // it at all. The name is the part's own `name` in the payload the panel
    // built, and the group it hangs under is minted here — so this is the only
    // side that can spell the pair.
    const { vp } = staging()
    await vp.show(model('proposal'), { view: 'a', token: 0 })
    await vp.setOverlay([body('result'), body('bore')])

    expect(vp.overlayBody('/Group/proposal2/result')).toBe('result')
    expect(vp.overlayBody('/Group/proposal2/bore')).toBe('bore')
    // Nothing of the model's is a body of it, whatever it is called.
    expect(vp.overlayBody('/Group/proposal/post')).toBeNull()
    // AND NEITHER IS THE GROUP, which is the decision rather than the edge case:
    // it is a row of the tree and can be selected and dragged from empty space,
    // but it stands for no node — a report naming `proposal2` would move nothing
    // and leave the body displaced with the document saying otherwise. Refused
    // at the press instead (viewport/tools.js).
    expect(vp.overlayBody('/Group/proposal2')).toBeNull()
  })

  it('is holding the NEW document by the time a concluded gesture reports', async () => {
    // WHAT THE DEFERRED REPORT IN `tools.js` LEANS ON, and the reason it is
    // deferred at all. `show()` calls `endGesture()` — the way a drag the reader
    // has not let go of is ended when a build lands under it — AFTER its only
    // `await` and BEFORE `this.payload = shapes`, which is deliberately the last
    // thing a successful render does. A proposal drag's report comes back in
    // through `setOverlay` and `restage()`, and `restage()` renders
    // `this.payload`: raised synchronously from in there it would compose the
    // moved body into the document being REPLACED, wait on its own `await` while
    // this render finished, and then repaint the previous build and write its
    // payload back — under the same load token, so nothing notices, and the
    // reader is left on the old build with no reload coming.
    //
    // So the report is deferred by one microtask: by the time a microtask
    // queued from `endGesture` runs, the payload is the new build's. An `await`
    // added between those two points would take that away silently.
    const { vp } = staging()
    await vp.show(model('plate'), { view: 'a', token: 0 })
    await vp.setOverlay([body('result')])

    let seen = 'nothing ran at all'
    vp.endGesture = () => queueMicrotask(() => { seen = vp.payload })
    const next = model('plate', 'post')

    await vp.show(next, { view: 'a', token: 0 })
    await Promise.resolve()

    expect(seen).toBe(next)
  })

  it('is still on screen after the model under it has been fetched again', async () => {
    // THE ASSERTION THE `load()` DOCSTRING'S WARNING IS ABOUT, and the reason
    // the composition lives inside `show` rather than at its call sites. A `dev`
    // slot rebuilds under a reader with the panel open perhaps once a minute;
    // an overlay re-applied by the CALLER remembering to is an overlay that
    // vanishes on the one event nobody is watching for, with nothing thrown and
    // nothing logged. Driven through the real `load()` — a fetch and all —
    // because that is the path a rebuild takes.
    const { vp, viewer } = staging()
    await vp.show(model(), { view: 'a', token: 0 })
    await vp.setOverlay([body('result')])
    expect(rendered(viewer).bodies).toEqual(['result'])

    const next = model('post')
    const fetching = vi.fn(async () => new Response(JSON.stringify(next)))
    vi.stubGlobal('fetch', fetching)
    onTestFinished(() => vi.unstubAllGlobals())

    await vp.load({ live: true })

    expect(fetching).toHaveBeenCalledWith('/project/p/dev/a.json', undefined)
    expect(rendered(viewer).names).toEqual(['post', 'proposal'])
    expect(rendered(viewer).bodies).toEqual(['result'])
  })

  it('keys each part by where it sits in the tree, not by the id it arrived with', async () => {
    // The library keys `nestedGroup.groups` and the picker's `solidPath` by a
    // part's own `id`; its navigation tree — and so `getStates`, and so every
    // path the interface sends back in `hidden`, `ghost` and `selected` — by
    // where the part sits. In a pushed view file those are the same string. An
    // overlay built elsewhere carries `/proposal/result`, and left alone it
    // renders perfectly while ghosting and selecting it do nothing at all.
    const { vp, viewer } = staging()
    await vp.show(model(), { view: 'a', token: 0 })

    const part = body('result')
    await vp.setOverlay([part])

    expect(rendered(viewer).bodyIds).toEqual(['/Group/proposal/result'])
    // ...and the caller's own object is left as it was: the interface holds the
    // parts it built and hands the same array over on the next commit.
    expect(part.id).toBe('/proposal/result')
  })

  it('composes from the document as it arrived, not from the last thing shown', async () => {
    // A stage that fed its own output back in would grow the scene by one copy
    // of the overlay per edit — the sort of defect that looks like nothing at
    // all for the first few of them.
    const { vp, viewer } = staging()
    await vp.show(model(), { view: 'a', token: 0 })

    await vp.setOverlay([body('result')])
    await vp.setOverlay([body('result'), body('bore')])
    await vp.setOverlay([body('result')])

    expect(rendered(viewer).names).toEqual(['plate', 'proposal'])
    expect(rendered(viewer).bodies).toEqual(['result'])
    expect(vp.payload.parts.map((part) => part.name)).toEqual(['plate'])
  })

  it('does not stage an overlay that is already on the screen', async () => {
    // A STAGE IS A WHOLE SCENE: `clear()` disposes every geometry and every
    // material, `render()` builds them again, and the tree goes up to React
    // behind it. The panel really does ask for this — it sets an empty overlay
    // over an empty one every time it opens on a document nothing has been put
    // in yet, and again every time it closes — so the answer to "the same thing
    // you already have" has to be no work at all rather than a cheap render.
    const { vp, viewer } = staging()
    await vp.show(model(), { view: 'a', token: 0 })
    expect(viewer.render).toHaveBeenCalledTimes(1)

    // Nothing over nothing.
    await vp.setOverlay([])
    await vp.clearOverlay()
    expect(viewer.render).toHaveBeenCalledTimes(1)

    await vp.setOverlay([body('result')])
    expect(viewer.render).toHaveBeenCalledTimes(2)

    // The same bodies again, rebuilt from a document that came out the same —
    // fresh objects, so this is a comparison by VALUE and not by identity.
    await vp.setOverlay([body('result')])
    expect(viewer.render).toHaveBeenCalledTimes(2)

    // ...and a body that really did change is not mistaken for one that did not.
    const moved = body('result')
    moved.loc = [[0, 0, 5], [0, 0, 0, 1]]
    await vp.setOverlay([moved])
    expect(viewer.render).toHaveBeenCalledTimes(3)
  })

  it('hands the whole set of moves to the reconcile, and nothing else', async () => {
    // THE DOOR THE PROPOSAL'S OTHER HALF COMES THROUGH. Where `setOverlay` lays
    // bodies the reader drew over the model, this shifts parts the model already
    // has — and it takes the WHOLE list every time, because a part goes home by
    // having its entry deleted and this call is the only thing that can say so.
    const { vp, viewer } = staging()
    await vp.show(model(), { view: 'a', token: 0 })
    const staged = viewer.render.mock.calls.length

    vp.setMoves([{ paths: ['/Group/plate'], delta: [0, 0, 3], turn: [0, 90, 0] }])

    calledWithViewport(reconcileMoves, vp)
    // THE TURN TRAVELS WITH THE OFFSET, because one node carries both: a part
    // the document says is turned and displaced is one statement, and a door
    // that dropped half of it would leave the scene answering the other half.
    expect(reconcileMoves.mock.calls[0][1])
      .toEqual([{ paths: ['/Group/plate'], delta: [0, 0, 3], turn: [0, 90, 0] }])
    // NOT A RE-STAGE: nothing is composed and no scene is built again, which is
    // what makes this safe to push on every edit of the document.
    expect(viewer.render).toHaveBeenCalledTimes(staged)
  })

  it('keeps the whole set of snap steps, and keeps only what the last push said', async () => {
    // THE THIRD THING THE PROPOSAL PUSHES, and the only one the scene does not
    // move for: a step is read at the next DRAG (viewport/gizmo.js). It is the
    // whole set every time for `setMoves`' reason — a step is given back by
    // being left out of the push, the field having been emptied — so what is
    // asked here is that the second push does not merely add to the first.
    const { vp, viewer } = staging()
    await vp.show(model(), { view: 'a', token: 0 })
    const staged = viewer.render.mock.calls.length

    vp.setSnapSteps([{ path: '/Group/plate', step: 0.5 },
                     { path: '/Group/post', step: 5 }])

    expect(vp.snapSteps.get('/Group/plate')).toBe(0.5)
    expect(vp.snapSteps.get('/Group/post')).toBe(5)

    vp.setSnapSteps([{ path: '/Group/post', step: 2 }])

    expect(vp.snapSteps.get('/Group/post')).toBe(2)
    expect(vp.snapSteps.has('/Group/plate'), 'the one left out went').toBe(false)
    // NOTHING ON SCREEN ANSWERS THIS: no reconcile and no re-stage, which is
    // what makes it safe to push on every edit of the document.
    expect(viewer.render).toHaveBeenCalledTimes(staged)
    expect(reconcileMoves).not.toHaveBeenCalled()
  })

  it('takes a sender with no snap steps to say as an empty set', async () => {
    // Which is the state a document nobody has set a step in pushes, and it has
    // to reach the map rather than being skipped: an empty list is what takes
    // the last override back.
    const { vp } = staging()
    await vp.show(model(), { view: 'a', token: 0 })
    vp.setSnapSteps([{ path: '/Group/plate', step: 0.5 }])

    vp.setSnapSteps(null)

    expect(vp.snapSteps.size).toBe(0)
  })

  it('takes a sender that has nothing to say as an empty list', async () => {
    // Which is the state a document with no moves in it pushes, and it has to
    // reach the reconcile rather than being skipped: an empty list is what puts
    // the last displaced part back.
    const { vp } = staging()
    await vp.show(model(), { view: 'a', token: 0 })

    vp.setMoves(null)

    expect(reconcileMoves.mock.calls[0][1]).toEqual([])
  })

  it('goes away again on clearOverlay, and takes nothing of the model with it', async () => {
    const { vp, viewer } = staging()
    await vp.show(model(), { view: 'a', token: 0 })
    await vp.setOverlay([body('result')])

    await vp.clearOverlay()

    expect(rendered(viewer).names).toEqual(['plate'])
    expect(rendered(viewer).scene).toBe(vp.payload)
  })

  it('remembers nothing of a document that failed to render', async () => {
    // Otherwise `setOverlay` would hand the same unrenderable document back to
    // the library once per keystroke, and every one of those draws block 11's
    // panel over a page that is already showing it. The loader here is the
    // file's default — the one that throws — so this is the real failure path.
    vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => vi.restoreAllMocks())
    const vp = element({ views, view: 'a' }, null)

    await vp.show(model(), { view: 'a', token: 0 })
    expect(vp.payload).toBeNull()
    const said = () => vp.dispatchEvent.mock.calls
      .filter(([event]) => event.type === EVENT_ERROR).length
    expect(said()).toBe(1)

    await vp.setOverlay([body('result')])

    expect(said()).toBe(1)
  })

  it('is remembered when it is set before any view has landed', async () => {
    // The panel is open and the reader picks another revision: the overlay is
    // set against a viewport with nothing in it, and the load that follows is
    // what has to carry it.
    const { vp, viewer } = staging()
    await vp.setOverlay([body('result')])
    expect(viewer.render).not.toHaveBeenCalled()

    await vp.show(model(), { view: 'a', token: 0 })

    expect(rendered(viewer).names).toEqual(['plate', 'proposal'])
    expect(rendered(viewer).bodies).toEqual(['result'])
  })

  it('re-stages live, so the frame and the tree the reader set survive an edit', async () => {
    // An edit to the proposal is not a new view: the reader is looking at one
    // thing from one angle and changing a number. A stage that re-fitted the
    // camera would move the model on every keystroke.
    const { vp, viewer } = staging()
    await vp.show(model(), { view: 'a', token: 0 })
    vi.clearAllMocks()

    await vp.setOverlay([body('result')])

    expect(viewer.setStates).toHaveBeenCalledTimes(1)
    expect(viewer.locationCalls).toEqual([{
      position: [1, 2, 3], quaternion: [0, 0, 0, 1], target: [0, 0, 0],
      zoom: 2, notify: false,
    }])
    const model_ = vp.dispatchEvent.mock.calls
      .map(([event]) => event).find((event) => event.type === EVENT_MODEL)
    expect(model_.detail.live).toBe(true)
    // The view it is a stage OF, so the interface is not told the reader
    // switched tabs every time they commit a digit.
    expect(model_.detail.view).toBe('a')
    // AND IT SAYS IT IS A RE-STAGE, which `live` cannot: a rebuild landing
    // under the reader's camera is live too, and the interface spends the
    // difference — `onModel` drops the measurement and the drag on a model
    // event and must not on this one.
    expect(model_.detail.restage).toBe(true)
  })

  it('does not say re-stage about a load, which is where the chips are right to go', async () => {
    const { vp, viewer } = staging()
    await vp.show(model(), { view: 'a', token: 0 })
    const said = () => vp.dispatchEvent.mock.calls.map(([event]) => event)
      .filter((event) => event.type === EVENT_MODEL).at(-1).detail.restage
    expect(said()).toBe(false)
    expect(viewer.render).toHaveBeenCalledTimes(1)
  })

  it('leaves the measurement and the moved part where the reader put them', async () => {
    // A re-stage runs the whole of `show`, and `show` clears the tape and the
    // offsets on the way through — right for a rebuild, where every part goes
    // back to where the model puts it (ui-brief block 6) and a distance was
    // measured between faces that may be gone, and wrong for a scene composed
    // out of the document already on screen: opening, closing or editing the
    // proposal panel would snap a dragged part home and drop a live
    // measurement, with `partHome` gone so the move could not be undone.
    const { vp } = staging()
    await vp.show(model(), { view: 'a', token: 0 })
    vp.measurePicks = [{ path: '/Group/plate/faces/face_0' }]
    vp.measureLabel = { text: '2.4 mm', point: [0, 0, 0] }
    vp.moved.set('/Group/plate', { delta: [0, 0, 3], turn: [0, 0, 0] })
    vp.partHome.set('/Group/plate', [0, 0, 0])
    vp.partPivot.set('/Group/plate', [1, 1, 1])
    vp.partFacing.set('/Group/plate', [1, 0, 0, 0])
    vp.snapSteps.set('/Group/plate', 0.2)

    await vp.setOverlay([body('result')])

    expect(vp.measurePicks).toHaveLength(1)
    expect(vp.measureLabel.text).toBe('2.4 mm')
    expect([...vp.moved.entries()])
      .toEqual([['/Group/plate', { delta: [0, 0, 3], turn: [0, 0, 0] }]])
    expect(vp.partHome.get('/Group/plate')).toEqual([0, 0, 0])
    // THE PIVOT AND THE POSE KEEP THE HOME'S COMPANY THROUGH BOTH DOORS, here
    // and in the test below: the three are memos about one scene, and a
    // re-stage that kept some and dropped others would leave `restageMoves`
    // re-applying a turn about a centre read off a part that was already
    // turned, composed onto a pose that already had the reader's turn in it.
    expect(vp.partPivot.get('/Group/plate')).toEqual([1, 1, 1])
    expect(vp.partFacing.get('/Group/plate')).toEqual([1, 0, 0, 0])
    // AND SO DOES THE STEP THE READER SET FOR THAT PART. It is a fifth memo
    // about the same scene, and the paths are the same ones: a re-stage that
    // dropped it would coarsen the next drag back to the grid's own step in
    // the middle of an edit, with nothing on screen saying why.
    expect(vp.snapSteps.get('/Group/plate')).toBe(0.2)
    // AND THE OFFSETS ARE PUT BACK ON THE SCENE, which is not the same thing as
    // keeping the map: `clear()` disposed the ObjectGroups the drag was written
    // on and `render()` built new ones at the model's own positions, so a map
    // that survived alone would describe a part standing exactly at home.
    expect(restageMoves).toHaveBeenCalledTimes(1)
    expect(restageMoves.mock.calls[0][0]).toBe(vp)
  })

  it('takes both away on a LOAD, which is a different model underneath', async () => {
    const { vp } = staging()
    await vp.show(model(), { view: 'a', token: 0 })
    vp.measurePicks = [{ path: '/Group/plate/faces/face_0' }]
    vp.measureLabel = { text: '2.4 mm', point: [0, 0, 0] }
    vp.moved.set('/Group/plate', { delta: [0, 0, 3], turn: [0, 0, 0] })
    vp.partHome.set('/Group/plate', [0, 0, 0])
    vp.partPivot.set('/Group/plate', [1, 1, 1])
    vp.partFacing.set('/Group/plate', [1, 0, 0, 0])
    vp.snapSteps.set('/Group/plate', 0.2)

    await vp.show(model(), { view: 'a', token: 0 })

    expect(vp.measurePicks).toEqual([])
    expect(vp.measureLabel).toBeNull()
    expect(vp.moved.size).toBe(0)
    expect(vp.partHome.size).toBe(0)
    expect(vp.partPivot.size).toBe(0)
    expect(vp.partFacing.size).toBe(0)
    // A STEP IS KEYED BY PATH, and a path is only as stable as the build that
    // minted it: the tessellator numbers the copies, so `/Group/pin(2)` can
    // name a different part in the next build. Carried over, the hand would
    // round to a number no row on the page shows and nothing can clear.
    expect(vp.snapSteps.size).toBe(0)
    expect(restageMoves).not.toHaveBeenCalled()
  })

  it('takes the section grip out of the scene before that scene is disposed', async () => {
    // THE ONE ORDERING THE GRIP'S WHOLE LIFECYCLE RESTS ON, and the only render
    // path that can show it: a second render, where `clear()` runs. That call
    // deep-disposes everything still in the scene, so a group left in it comes
    // back with its geometry and its material freed — and since the group is
    // built once and kept, nothing would ever build them again. The failure is
    // silent in the way that matters: the first build looks perfect and the
    // second one shows a grip that is there, is hit-tested, and draws nothing.
    const { vp, viewer } = staging()
    await vp.show(model(), { view: 'a', token: 0 })
    expect(vp.handle.detach, 'nothing to leave on a first render')
      .not.toHaveBeenCalled()

    await vp.show(model(), { view: 'a', token: 0 })

    expect(vp.handle.detach).toHaveBeenCalledTimes(1)
    expect(vp.handle.detach.mock.invocationCallOrder[0])
      .toBeLessThan(viewer.clear.mock.invocationCallOrder[0])
    // And back in afterwards, into the scene `render()` has just built — which
    // is a different object from the one it was taken out of.
    expect(vp.handle.attach).toHaveBeenCalledTimes(2)
    expect(vp.handle.attach.mock.invocationCallOrder[1])
      .toBeGreaterThan(viewer.render.mock.invocationCallOrder[1])
  })

  it('takes the comment arrows out of the scene before that scene is disposed', async () => {
    // The grip's ordering, for the grip's reason: the arrows' shapes and inks
    // are built once and kept, so a `clear()` that found them in the scene
    // would free what nothing builds again, and every arrow after the second
    // render would be drawn from freed geometry.
    const { vp, viewer } = staging()
    await vp.show(model(), { view: 'a', token: 0 })
    expect(vp.pins.detach, 'nothing to leave on a first render').not.toHaveBeenCalled()

    await vp.show(model(), { view: 'a', token: 0 })

    expect(vp.pins.detach).toHaveBeenCalledTimes(1)
    expect(vp.pins.detach.mock.invocationCallOrder[0])
      .toBeLessThan(viewer.clear.mock.invocationCallOrder[0])
    expect(vp.pins.attach).toHaveBeenCalledTimes(2)
    expect(vp.pins.attach.mock.invocationCallOrder[1])
      .toBeGreaterThan(viewer.render.mock.invocationCallOrder[1])
  })

  it('lays down the beds of the view shown, framed with the parts, and takes them out before the scene goes', async () => {
    // The arrows' ordering, for the arrows' reason. The beds are the ones the
    // meta.json entry of the view on screen declares, and the camera is framed
    // on them as well as on the parts.
    const { vp, viewer } = staging()
    const entry = { id: 'a', file: 'a.json', bed: { size_mm: [8, 6], centres: { 1: [0, 0, 0] } } }
    vp.state.views = [entry]
    await vp.show(model(), { view: 'a', token: 0 })
    expect(vp.beds.detach, 'nothing to leave on a first render').not.toHaveBeenCalled()
    expect(vp.beds.setBeds).toHaveBeenLastCalledWith(entry)
    expect(rendered(viewer).scene.bb)
      .toEqual({ xmin: -4, xmax: 4, ymin: -3, ymax: 3, zmin: 0, zmax: 1 })

    await vp.show(model(), { view: 'gone', token: 0 })

    expect(vp.beds.detach).toHaveBeenCalledTimes(1)
    expect(vp.beds.detach.mock.invocationCallOrder[0])
      .toBeLessThan(viewer.clear.mock.invocationCallOrder[0])
    expect(vp.beds.attach).toHaveBeenCalledTimes(2)
    expect(vp.beds.attach.mock.invocationCallOrder[1])
      .toBeGreaterThan(viewer.render.mock.invocationCallOrder[1])
    // A view not in the list declares no beds, and is framed on its parts.
    expect(vp.beds.setBeds).toHaveBeenLastCalledWith(undefined)
    expect(rendered(viewer).scene.bb).toEqual(model().bb)
  })

  it('does not take the load token off a fetch that is already on its way', async () => {
    // A bumped token would make an overlay edit typed during a fetch cancel the
    // build on its way to the screen — `show` refuses any token but the newest,
    // so the arriving model would be dropped with nothing said about it.
    const { vp, viewer } = staging()
    await vp.show(model(), { view: 'a', token: 0 })
    vp.loadToken = 7

    await vp.setOverlay([body('result')])

    expect(vp.loadToken).toBe(7)
    expect(rendered(viewer).bodies).toEqual(['result'])
  })
})

describe('the widgets connectedCallback puts on the page', () => {
  // THE ELEMENT IS REALLY UPGRADED HERE, and this is the only block in the file
  // that does it. Nothing on this path reaches the library: `connectedCallback`
  // builds the container, the overlay and the view cube, and the viewer itself
  // is not constructed until `show()`.
  //
  // Nothing else notices whether the cube is mounted: the module sets no class
  // name on its root, which also opts it out of
  // `test_every_class_the_viewport_sets_is_styled_here`.
  //
  // `ResizeObserver` is the one thing jsdom does not have and the element does
  // use; it is stubbed, exactly as live.test.js stubs it, because what it
  // observes here is a box that never resizes.
  beforeEach(() => {
    // The element reads a remembered pointing device on boot, and there is no
    // localStorage in this environment; the read is guarded, so all that reaches
    // the test is the warning.
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      disconnect() {}
    })
  })

  afterEach(async () => {
    // `disconnectedCallback` defers its teardown by a microtask — it has to,
    // since a React move is a removal followed by an insertion — so the flush is
    // part of the cleanup rather than an optimisation.
    document.body.innerHTML = ''
    await Promise.resolve()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const mount = () => {
    const el = document.createElement(TAG)
    document.body.appendChild(el)
    return el
  }

  /** The cube's root, found the ONE way anything outside the module can find
   *  it: its placement. It carries no class name on purpose — see the comment
   *  at the top of createViewCube — so there is nothing else to match on. */
  const cubeIn = (el) => [...el.children].find(
    (child) => child.style.left === '16px' && child.style.bottom === '14px')

  it('mounts the view cube, after the overlay', () => {
    const el = mount()
    const cube = cubeIn(el)
    expect(cube).toBeTruthy()
    expect(cube.querySelector('svg')).toBeTruthy()
    // AFTER the overlay: the overlay's layer covers the whole canvas, and the
    // later sibling is painted on top, so a measurement label never covers a
    // cell.
    const kids = [...el.children]
    expect(kids.indexOf(cube))
      .toBeGreaterThan(kids.findIndex((c) => c.className === 'hmr_overlay'))
  })

  it('takes it down again when the element leaves the document', () => {
    // Not merely tidiness: the cube owns a rAF loop, and one left running holds
    // the element, its `vp` and the scene behind it for the life of the page.
    const el = mount()
    expect(cubeIn(el)).toBeTruthy()
    el.destroy()
    expect(cubeIn(el)).toBeUndefined()
    expect(el.querySelector('svg')).toBeNull()
  })

  it('creates the section grip, which is no layer at all', () => {
    // Nothing else notices whether the grip is created: it is a group of
    // meshes in the library's scene, with nothing on the page to find it by.
    // What is left to hold is the field and the five calls the element makes on
    // it, two of which exist only because it lives in a scene that is disposed
    // and rebuilt under it.
    const el = mount()
    expect(el.handle).toBeTruthy()
    for (const name of ['refresh', 'attach', 'detach', 'endDrag', 'destroy']) {
      expect(typeof el.handle[name], name).toBe('function')
    }
    // And no root of its own: what `connectedCallback` appends is the container
    // the library renders into plus TWO layers — the measurement label's and the
    // cube.
    expect([...el.children]).toHaveLength(3)
  })

  it('takes the grip down too when the element leaves the document', () => {
    // A page that never had a cut still leaves two capture-phase window
    // listeners — and, once a scene has been rendered, a group holding that
    // scene alive — answering for a viewport that is gone. There is no DOM left
    // to see that in, so the call itself is what this holds.
    const el = mount()
    const gone = vi.spyOn(el.handle, 'destroy')
    el.destroy()
    expect(gone).toHaveBeenCalledTimes(1)
  })

  it('takes the comment arrows down too when the element leaves the document', () => {
    // The same two window listeners every scene widget keeps, and the shapes
    // and inks the arrows share, which nothing else frees.
    const el = mount()
    const gone = vi.spyOn(el.pins, 'destroy')
    el.destroy()
    expect(gone).toHaveBeenCalledTimes(1)
  })

  it('creates the move manipulator, whose two halves are no layers either', () => {
    // Likewise for the gizmo and the rings: both stand in the library's scene,
    // so nothing on the page finds them, and without them the reader is left
    // typing six numbers into the panel. The fields and the five calls the
    // element makes on each are what is left to hold, and the CUBE being the
    // last child says neither of them appends a root.
    const el = mount()
    for (const widget of [el.gizmo, el.rings]) {
      expect(widget).toBeTruthy()
      for (const name of ['refresh', 'attach', 'detach', 'endDrag', 'destroy']) {
        expect(typeof widget[name], name).toBe('function')
      }
    }
    expect([...el.children].at(-1)).toBe(cubeIn(el))
  })

  it('takes the rings down when the element leaves the document', () => {
    // MORE THAN THE OTHER THREE OWE, which is why this is its own case: the
    // rings keep capture-phase listeners on the WINDOW for the whole life of
    // the widget rather than only while a gesture runs — a `pointerdown`,
    // because a press that misses every knob still strands the arrows' drag,
    // and a `pointermove`, which is what lights the knob the cursor is over
    // before it is pressed. Left behind they would answer for a viewport that
    // is gone — on every press and every mouse movement over whatever page came
    // next.
    const el = mount()
    const gone = vi.spyOn(el.rings, 'destroy')
    el.destroy()
    expect(gone).toHaveBeenCalledTimes(1)
  })

  it('wakes the axis arrows when the hold key lets go of the cut', () => {
    // THE ARROWS OTHERWISE NEVER COME BACK. They are drawn while `activeTool` is
    // `move`, so the hold key takes them off — and the library draws ON DEMAND,
    // so nothing puts them back. This release emits `hmr:tool` and nothing else:
    // the interface answers that with a local `setState`, never a push, so no
    // `hmr:state` arrives to reconcile and the arrows stay gone until the reader
    // clicks something in the tree.
    const el = mount()
    el.state = { ...el.state, tool: 'move' }
    const gizmo = { refresh: vi.fn(), endDrag: vi.fn(), destroy: vi.fn() }
    el.gizmo = gizmo
    dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC', key: 'c' }))
    expect(el.activeTool).toBe('cut')
    // Nothing on the way IN, which is the rotation handles' arrangement beside
    // it: the widget stands until the next frame, and the press that places the
    // cut ends in one.
    expect(gizmo.refresh).not.toHaveBeenCalled()
    dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyC', key: 'c' }))
    expect(el.activeTool).toBe('move')
    expect(gizmo.refresh).toHaveBeenCalled()
  })

  it('wakes the rotation handles when the hold key lets go of the cut', () => {
    // THE SAME SILENCE ONE WIDGET OVER. The handles come off on exactly the
    // conditions the arrows do and on the same tool, so the hold key takes the
    // whole widget off and nothing puts this half of it back: the release emits
    // `hmr:tool` alone and the interface answers it with a local `setState`,
    // never a push. Two calls and not one, because two widgets make one
    // manipulator and neither is drawn by the other's frame.
    const el = mount()
    el.state = { ...el.state, tool: 'move' }
    const rings = { refresh: vi.fn(), endDrag: vi.fn(), destroy: vi.fn() }
    el.rings = rings
    dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC', key: 'c' }))
    expect(el.activeTool).toBe('cut')
    expect(rings.refresh).not.toHaveBeenCalled()
    dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyC', key: 'c' }))
    expect(el.activeTool).toBe('move')
    expect(rings.refresh).toHaveBeenCalled()
  })

  it('refits on a resize at once, and once more at the end of the window, at the final size', () => {
    // A window drag ticks the observer on every frame, and each refit
    // reallocates the canvas's multisampled buffer (RESIZE_MS in sizing.js).
    let tick = null
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback) { tick = callback }
      observe() {}
      disconnect() {}
    })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    onTestFinished(() => vi.useRealTimers())
    const el = mount()
    el.viewer = fakeViewer()
    el.viewer.resizeCadView = vi.fn()
    let width = 900
    Object.defineProperties(el.box, {
      clientWidth: { get: () => width }, clientHeight: { value: 600 },
    })
    const widths = () => el.viewer.resizeCadView.mock.calls.map(([w]) => w)
    tick()
    width = 1000
    tick()
    width = 1100
    tick()
    expect(widths()).toEqual([900])
    vi.advanceTimersByTime(RESIZE_MS)
    expect(widths()).toEqual([900, 1100])
  })

  it('follows a resize inside the window with the canvas, the boxes and the camera, refitting nothing', () => {
    // three fixes the canvas's CSS size in px, so between two refits the model
    // would stand still and then jump (`follow` in sizing.js).
    let tick = null
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback) { tick = callback }
      observe() {}
      disconnect() {}
    })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    onTestFinished(() => vi.useRealTimers())
    const el = mount()
    const viewer = el.viewer = fakeViewer()
    viewer.resizeCadView = vi.fn()
    let width = 900
    Object.defineProperties(el.box, {
      clientWidth: { get: () => width }, clientHeight: { value: 600 },
    })
    tick()
    width = 1000
    tick()
    const { style } = viewer.renderer.domElement
    expect(viewer.resizeCadView).toHaveBeenCalledTimes(1)
    expect([style.width, style.height]).toEqual(['1000px', '600px'])
    expect(viewer.display.setSizes.mock.lastCall[0]).toMatchObject({ cadWidth: 1000, height: 600 })
    expect(viewer.camera.changeDimensions.mock.lastCall.slice(1)).toEqual([1000, 600])
    expect(viewer.controls.handleResize).toHaveBeenCalled()
    expect(viewer.idPicker.setSize.mock.lastCall).toEqual([1000, 600])
    expect(viewer.update.mock.lastCall).toEqual([true, false])
  })

  it('lets the remembered view document go with everything else', () => {
    // `show` keeps the fetched document so an overlay edit needs no second
    // fetch, which is a couple of megabytes of buffers with a field of this
    // element pointing at them. A detached element can sit in a React tree for
    // a while, and left standing that is a leak with no symptom short of a
    // heap snapshot.
    const el = mount()
    el.payload = { name: 'Group', parts: [] }
    el.overlayParts = [{ name: 'result' }]
    el.destroy()
    expect(el.payload).toBeNull()
    expect(el.overlayParts).toEqual([])
  })
})

describe('activeTool', () => {
  it('is the hold key while it is down, whatever the interface asked for', () => {
    const vp = element({ tool: 'measure' })
    vp.holdActive = true
    expect(vp.activeTool).toBe('cut')
  })

  it('falls back to the interface\'s tool, and to null rather than to ""', () => {
    const vp = element({ tool: 'measure' })
    vp.holdActive = false
    expect(vp.activeTool).toBe('measure')
    vp.state = { ...vp.state, tool: '' }
    expect(vp.activeTool).toBeNull()
  })
})

// -- a comment's point, in the frame of the part it was left on ----------------
//
// A view moves a part and keeps its vertices, so a point in the part's own frame
// is a place on the part in every view: out of the world through the part's
// placement at the click, back into it through the placement on screen. The
// scene is real three, because what is asked is the arithmetic of its matrices.

describe('fromPart and toPart', () => {
  const S = Math.SQRT1_2
  const PATH = '/Group/glass/back_right'
  const STILL = { position: [0, 0, 0], quaternion: [0, 0, 0, 1] }
  // Where the glass view of the owner's build lays `back_right` flat: a quarter
  // turn about -x, then a shift.
  const GLASS = { position: [-672.5, -603.5, 495], quaternion: [-S, 0, 0, S] }
  // One point of the part in its own frame, and the face normal there.
  const LOCAL = [12, 34, 5]
  const LOCAL_N = [0, -1, 0]
  // The same point and normal as the glass view shows them: (x, y, z) turns to
  // (x, z, -y), then the shift.
  const IN_GLASS = [-660.5, -598.5, 461]
  const IN_GLASS_N = [0, 0, 1]
  // The glass placement split between the part's parent group (the shift) and
  // its own (the turn): the world matrix composes both, as the document's locs
  // nest.
  const NESTED = {
    parent: { position: GLASS.position, quaternion: STILL.quaternion },
    leaf: { position: STILL.position, quaternion: GLASS.quaternion },
  }

  /** A viewport drawing one solid at PATH: its group at `leaf` under a parent
   *  group at `parent`, the matrices composed as a render leaves them. */
  function scene({ parent = STILL, leaf = STILL } = {}) {
    const root = new THREE.Group()
    root.position.set(...parent.position)
    root.quaternion.set(...parent.quaternion)
    const group = new THREE.Group()
    group.position.set(...leaf.position)
    group.quaternion.set(...leaf.quaternion)
    group.front = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial())
    group.add(group.front)
    root.add(group)
    root.updateMatrixWorld()
    const vp = element({}, fakeViewer({ groups: { [PATH]: group } }))
    vp.three = THREE
    return { vp, group }
  }

  const near = (actual, expected) => {
    expect(actual).toHaveLength(3)
    expected.forEach((v, i) => expect(actual[i]).toBeCloseTo(v, 9))
  }

  it('puts a point and its normal where the part stands, its parent group included', () => {
    const { vp } = scene(NESTED)
    const at = vp.fromPart(PATH, LOCAL, LOCAL_N)
    near(at.p, IN_GLASS)
    near(at.n, IN_GLASS_N)
  })

  it('takes a world point and its normal back into the part\'s frame', () => {
    const { vp } = scene(NESTED)
    const at = vp.toPart(PATH, IN_GLASS, IN_GLASS_N)
    near(at.p, LOCAL)
    near(at.n, LOCAL_N)
  })

  it('reads the part where a move left it, before the next render', () => {
    // As `partCentre` does: a drag writes the group's position, and the matrix
    // is composed by the next frame.
    const { vp, group } = scene()
    group.position.x = 100
    near(vp.fromPart(PATH, LOCAL, null).p, [LOCAL[0] + 100, LOCAL[1], LOCAL[2]])
    near(vp.toPart(PATH, [LOCAL[0] + 100, LOCAL[1], LOCAL[2]], null).p, LOCAL)
  })

  it('turns no normal when none is given', () => {
    const { vp } = scene(NESTED)
    expect(vp.fromPart(PATH, LOCAL, null).n).toBeNull()
    expect(vp.toPart(PATH, IN_GLASS, null).n).toBeNull()
  })

  it('answers null for a part the scene does not draw, or without three', () => {
    const { vp } = scene()
    expect(vp.fromPart('/Group/glass/riser', LOCAL, LOCAL_N)).toBeNull()
    expect(vp.toPart('/Group/glass/riser', IN_GLASS, IN_GLASS_N)).toBeNull()
    vp.three = null
    expect(vp.fromPart(PATH, LOCAL, LOCAL_N)).toBeNull()
    expect(vp.toPart(PATH, IN_GLASS, IN_GLASS_N)).toBeNull()
  })
})
