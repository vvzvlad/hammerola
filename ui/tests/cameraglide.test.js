// The glide of a 2D camera (ecad-viewer/.../base/camera-glide.ts), which the
// board and the schematic plane of the KiCad viewer share: on a fake clock whose
// animation frames the test fires itself. How the motion looks is not tested.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BBox, Camera2, Vec2 } from '../../ecad-viewer/packages/ecad-viewer-app/src/base/math/index.ts'
import { GLIDE_MS, glide_camera, glide_target } from '../../ecad-viewer/packages/ecad-viewer-app/src/base/camera-glide.ts'

let now
let frames
beforeEach(() => {
  now = 1000
  frames = new Map()
  let next = 1
  vi.stubGlobal('performance', { now: () => now })
  vi.stubGlobal('requestAnimationFrame', (fn) => { frames.set(next, fn); return next++ })
  vi.stubGlobal('cancelAnimationFrame', (id) => frames.delete(id))
})
afterEach(() => vi.unstubAllGlobals())

/** Let `ms` pass and fire the frames asked for by then. */
const tick = (ms) => {
  now += ms
  const pending = [...frames.values()]
  frames.clear()
  pending.forEach((fn) => fn(now))
}
const wait = (ms) => { tick(ms / 2); tick(ms / 2) }
const centre = (camera) => [camera.center.x, camera.center.y].map((n) => Math.round(n * 1000) / 1000)
const camera = () => new Camera2(new Vec2(800, 600), new Vec2(0, 0), 2)

describe('glide_camera', () => {
  it('ends with the point in the middle of the viewport at the zoom it had, drawing each frame and telling once at the end', () => {
    const view = camera()
    const draw = vi.fn()
    const done = vi.fn()
    glide_camera(view, new Vec2(100, 50), draw, done)
    tick(GLIDE_MS / 2)
    expect(draw).toHaveBeenCalledTimes(1)
    expect(done).not.toHaveBeenCalled()
    const half = centre(view)
    expect(half[0] > 0 && half[0] < 100).toBe(true)
    tick(GLIDE_MS)
    expect(centre(view)).toEqual([100, 50])
    expect(view.zoom).toBe(2)
    expect(done).toHaveBeenCalledTimes(1)
    expect(frames.size).toBe(0)
  })

  it('puts the point in the middle of what the overlay rails leave', () => {
    const view = camera()
    view.fit_insets = { left: 200 }
    glide_camera(view, new Vec2(100, 50), () => {})
    wait(GLIDE_MS)
    // the unobscured middle is 100 px right of the canvas's, 50 world units at zoom 2:
    // the camera's centre is that far left of the point
    expect(centre(view)).toEqual([50, 50])
  })

  it('is replaced by a glide begun on the same camera, and not by one on another', () => {
    const view = camera()
    const other = camera()
    const first = vi.fn()
    glide_camera(view, new Vec2(100, 0), first)
    glide_camera(other, new Vec2(0, 40), () => {})
    glide_camera(view, new Vec2(-30, 0), () => {})
    wait(GLIDE_MS)
    expect(first).not.toHaveBeenCalled()
    expect(centre(view)).toEqual([-30, 0])
    expect(centre(other)).toEqual([0, 40])
  })

  it('keeps a running glide when asked for the same place again, and restarts for another', () => {
    const view = camera()
    const first = vi.fn()
    const again = vi.fn()
    glide_camera(view, new Vec2(100, 0), () => {}, first)
    tick(GLIDE_MS / 2)
    glide_camera(view, new Vec2(100.1, 0), () => {}, again)
    tick(GLIDE_MS / 2)
    expect(first).toHaveBeenCalledTimes(1)
    expect(again).not.toHaveBeenCalled()
    expect(centre(view)).toEqual([100, 0])
    glide_camera(view, new Vec2(0, 0), () => {})
    glide_camera(view, new Vec2(0, 60), () => {})
    wait(GLIDE_MS)
    expect(centre(view)).toEqual([0, 60])
  })
})

describe('glide_target', () => {
  // an 800x600 canvas at zoom 2 shows 400x300 world units, centred on the camera
  const whole = (w, h) => new BBox(0, 0, w, h)
  const pieces = [new BBox(0, 0, 10, 10), new BBox(990, 0, 10, 10), new BBox(0, 590, 10, 10)]

  it('is the centre of the whole item when it fits at the current zoom', () => {
    const at = glide_target(whole(400, 300), pieces, camera())
    expect([at.x, at.y]).toEqual([200, 150])
  })

  it('is the centre of the piece nearest to the middle of the view when the item does not fit', () => {
    const view = camera()
    view.center.set(900, 20)
    const at = glide_target(whole(1000, 600), pieces, view)
    expect([at.x, at.y]).toEqual([995, 5])
  })

  it('measures from the middle of the unobscured viewport, where a piece around it wins', () => {
    const view = camera()
    view.fit_insets = { left: 200 }
    // the unobscured middle is 50 world units right of the camera's centre: 995
    view.center.set(945, 5)
    const around = [new BBox(940, 0, 10, 10), new BBox(990, 0, 10, 10)]
    const at = glide_target(whole(1000, 600), around, view)
    expect([at.x, at.y]).toEqual([995, 5])
  })
})
