// The frame the intersections panel aims at a zone with (`zoneFrame` in
// ui/src/viewport/zones.js): the turn kept, the target on the zone, and the
// canvas's shorter side showing the zone with a margin, never under 30 mm.
import { describe, expect, it } from 'vitest'

import { zoneFrame } from '../src/viewport/zones.js'

const D = 500
const FRAME = { position: [0, -D, 0], quaternion: [0.5, 0.5, 0.5, 0.5], target: [0, 0, 0], zoom: 1 }
// 200 × 120 mm across the canvas at zoom 1.
const ORTHO = { cam: { isOrthographicCamera: true, left: -100, right: 100, top: 60, bottom: -60 },
                camera: { camera_distance: D } }
// The field of view that frames 120 mm at `camera_distance` on a canvas of the
// same shape, as the fork sets it.
const PERSPECTIVE = { cam: { isOrthographicCamera: false, fov: (2 * Math.atan(60 / D) * 180) / Math.PI,
                             aspect: 200 / 120, zoom: 1 },
                      camera: { camera_distance: D } }

/** What the canvas's shorter side shows at the target under `frame`. */
function across(g, frame) {
  if (g.cam.isOrthographicCamera) {
    return Math.min(g.cam.top - g.cam.bottom, g.cam.right - g.cam.left) / frame.zoom
  }
  const high = 2 * (D / frame.zoom) * Math.tan((g.cam.fov * Math.PI) / 360)
  return Math.min(high, high * g.cam.aspect)
}

describe('zoneFrame', () => {
  for (const [name, g] of [['ortho', ORTHO], ['perspective', PERSPECTIVE]]) {
    it(`keeps the turn and stands the target on the zone (${name})`, () => {
      const frame = zoneFrame(g, FRAME, [10, 20, 30], [12, 24, 31])
      expect(frame.target).toEqual([11, 22, 30.5])
      expect(frame.quaternion).toEqual(FRAME.quaternion)
      expect(frame.position).toEqual([11, 22 - D, 30.5])
    })

    it(`shows a small zone 30 mm across, and a big one with a margin (${name})`, () => {
      expect(across(g, zoneFrame(g, FRAME, [0, 0, 0], [1, 1, 0.05]))).toBeCloseTo(30, 6)
      // A 30 × 40 mm zone: its 50 mm diagonal, half as much again.
      expect(across(g, zoneFrame(g, FRAME, [0, 0, 0], [30, 40, 0]))).toBeCloseTo(75, 6)
    })
  }

  it('measures a portrait canvas by its width', () => {
    const g = { ...PERSPECTIVE, cam: { ...PERSPECTIVE.cam, aspect: 0.5 } }
    expect(across(g, zoneFrame(g, FRAME, [0, 0, 0], [1, 1, 1]))).toBeCloseTo(30, 6)
  })

  it('answers nothing without a camera or a box', () => {
    expect(zoneFrame(null, FRAME, [0, 0, 0], [1, 1, 1])).toBeNull()
    expect(zoneFrame(ORTHO, null, [0, 0, 0], [1, 1, 1])).toBeNull()
    expect(zoneFrame(ORTHO, FRAME, [0, 0, 0], null)).toBeNull()
  })
})
