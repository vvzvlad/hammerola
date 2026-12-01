// @vitest-environment node
//
// ui/src/overlaps/engine.js on small synthetic view documents whose overlaps
// are known by arithmetic: boxes, so every expected volume is a product of three
// lengths. Node, not jsdom: the manifold module picks its loader by the
// environment it finds.
import Module from 'manifold-3d'
import { describe, expect, it } from 'vitest'

import { findOverlapsIn, MIN_VOLUME } from '../src/overlaps/engine.js'

const wasm = await Module()

// The six faces of a box as quads of corner indices (corner = x + 2y + 4z of the
// box's two extremes), counter-clockwise seen from outside.
const FACES = {
  bottom: [0, 2, 3, 1], top: [4, 5, 7, 6], front: [0, 1, 5, 4],
  back: [2, 6, 7, 3], left: [0, 4, 6, 2], right: [1, 3, 7, 5],
}
const SIDES = ['front', 'back', 'left', 'right']

/** A leaf: the box `min`..`max`, with `faces` of it (all six by default). */
function box(key, min, max, faces = Object.keys(FACES)) {
  const vertices = []
  for (let corner = 0; corner < 8; corner++) {
    vertices.push(corner & 1 ? max[0] : min[0], corner & 2 ? max[1] : min[1],
      corner & 4 ? max[2] : min[2])
  }
  const triangles = faces.flatMap((face) => {
    const [a, b, c, d] = FACES[face]
    return [a, b, c, a, c, d]
  })
  return { key, shape: { vertices, triangles } }
}

const group = (parts, loc) => ({ parts, ...(loc ? { loc } : {}) })
const kinds = (mock, hardware = []) => ({
  ...Object.fromEntries(mock.map((key) => [key, { kind: 'mock' }])),
  ...Object.fromEntries(hardware.map((key) => [key, { kind: 'hardware' }])),
})
const run = (leaves, parts) => findOverlapsIn(group(leaves), parts, wasm)

/** A board's records: the laminate and the parts as boxes, all in one colour. */
const board = (prefix, laminate, fitted) => [
  box(`${prefix}_pcb`, ...laminate),
  ...fitted.map(([min, max], i) => box(`${prefix}_parts_${'abcdef'[i].repeat(6)}`, min, max)),
]
const MOCK_OF = (prefix, n = 1) => [`${prefix}_mask`, `${prefix}_silk`, `${prefix}_copper`,
  ...Array.from({ length: n }, (_, i) => `${prefix}_parts_${'abcdef'[i].repeat(6)}`)]

const near = (value, expected) => expect(value).toBeCloseTo(expected, 3)
const zoneOf = (result, board, other) =>
  result.zones.filter((z) => z.board === board && JSON.stringify(z.other) === JSON.stringify(other))

describe('overlaps with the case', () => {
  // A case box 20 × 20 × 10 and a board that overhangs its +x wall.
  const leaves = [
    box('case', [0, 0, 0], [20, 20, 10]),
    ...board('a', [[15, 2, 0], [25, 10, 2]], [[[16, 3, 2], [18, 5, 4]]]),
  ]
  const parts = kinds(MOCK_OF('a'), ['case', 'a_pcb'])
  const result = run(leaves, parts)

  it('finds the laminate in the wall and the part wholly inside the case', () => {
    expect(result.zones).toHaveLength(1)
    const [zone] = result.zones
    expect(zone.board).toBe('a')
    expect(zone.other).toEqual({ key: 'case' })
    // 5 × 8 × 2 of the laminate plus 2 × 2 × 2 of the part, touching at z = 2.
    near(zone.volume, 88)
    expect(zone.pieces.map((p) => p.volume).sort((x, y) => x - y).map((v) => Math.round(v)))
      .toEqual([8, 80])
    expect(zone.min).toEqual([15, 2, 0])
    expect(zone.max).toEqual([20, 10, 4])
    near(zone.depth, 2)
  })

  it('names the keys of both sides of the zone', () => {
    expect(result.zones[0].keys).toEqual(['a_pcb', 'a_parts_aaaaaa', 'case'])
  })

  it('hands back a mesh in the document frame', () => {
    const { positions, indices } = result.zones[0].mesh
    expect(positions).toBeInstanceOf(Float32Array)
    expect(indices).toBeInstanceOf(Uint32Array)
    expect(Math.max(...indices)).toBeLessThan(positions.length / 3)
    for (let i = 0; i < positions.length; i += 3) {
      expect(positions[i]).toBeGreaterThanOrEqual(14.999)
      expect(positions[i]).toBeLessThanOrEqual(20.001)
    }
  })

  it('ran the exact boolean for the two pairs the prefilter kept', () => {
    expect(result.pairs).toBe(2)
    expect(result.skipped).toEqual([])
  })
})

describe('what is compared', () => {
  it('never compares the pieces of one board with each other or with its laminate', () => {
    const result = run(board('s', [[200, 0, 0], [210, 10, 1]],
      [[[201, 1, 0.5], [203, 3, 2]], [[202, 2, 1], [204, 4, 3]]]), kinds(MOCK_OF('s', 2), ['s_pcb']))
    expect(result.zones).toEqual([])
    expect(result.pairs).toBe(0)
  })

  it('ignores a mock that is not a member of a board', () => {
    const leaves = [
      box('case', [0, 0, 0], [20, 20, 10]),
      box('label', [1, 1, 1], [5, 5, 5]),
      ...board('a', [[15, 2, 0], [25, 10, 2]], []),
    ]
    const result = run(leaves, kinds(['label', ...MOCK_OF('a', 0)], ['case', 'a_pcb']))
    expect(result.zones.map((z) => z.other)).toEqual([{ key: 'case' }])
  })

  it('counts a part against the laminate of another board', () => {
    const leaves = [
      ...board('p', [[100, 0, 0], [110, 10, 1]], []),
      ...board('r', [[100, 20, 0], [110, 30, 1]], [[[105, 1, 0.5], [107, 3, 2.5]]]),
    ]
    const result = run(leaves, kinds([...MOCK_OF('p', 0), ...MOCK_OF('r')], ['p_pcb', 'r_pcb']))
    expect(result.zones).toHaveLength(1)
    expect(result.zones[0].board).toBe('r')
    expect(result.zones[0].other).toEqual({ board: 'p' })
    near(result.zones[0].volume, 2)
    expect(result.zones[0].keys).toEqual(['r_pcb', 'r_parts_aaaaaa', 'p_pcb'])
  })

  it('counts the parts of two boards against each other, once for the pair', () => {
    const leaves = [
      ...board('p', [[100, 0, 0], [110, 10, 1]], [[[101, 1, 1], [103, 3, 3]]]),
      ...board('q', [[100, 0, 5], [110, 10, 6]], [[[102, 2, 2], [104, 4, 4]]]),
    ]
    const result = run(leaves, kinds([...MOCK_OF('p'), ...MOCK_OF('q')], ['p_pcb', 'q_pcb']))
    expect(result.zones).toHaveLength(1)
    expect(result.zones[0].board).toBe('p')
    expect(result.zones[0].other).toEqual({ board: 'q' })
    near(result.zones[0].volume, 1)
  })

  it('counts a part of one board wholly inside a part of the other, either way round', () => {
    const inner = [[[104, 4, 4], [105, 5, 5]]]
    const outer = [[[102, 2, 2], [108, 8, 8]]]
    for (const [first, second] of [[inner, outer], [outer, inner]]) {
      const leaves = [
        ...board('p', [[100, 0, 0], [110, 10, 1]], first),
        ...board('q', [[100, 20, 0], [110, 30, 1]], second),
      ]
      const result = run(leaves, kinds([...MOCK_OF('p'), ...MOCK_OF('q')], ['p_pcb', 'q_pcb']))
      expect(result.zones).toHaveLength(1)
      near(result.zones[0].volume, 1)
    }
  })

  it('counts hardware wholly inside a board component', () => {
    const leaves = [
      ...board('h', [[0, 0, 0], [50, 50, 1.6]], [[[10, 10, 1.6], [30, 30, 20]]]),
      box('screw', [15, 15, 5], [17, 17, 10]),
    ]
    const result = run(leaves, kinds(MOCK_OF('h'), ['h_pcb', 'screw']))
    expect(result.zones).toHaveLength(1)
    expect(result.zones[0].other).toEqual({ key: 'screw' })
    near(result.zones[0].volume, 20)
  })

  it('keeps a laminate placed on its own with the parts of its board', () => {
    // As a board record comes from the hub: the laminate leaf carries the
    // board's placement, the fitted parts stand in the board's frame as they are.
    const laminate = { ...box('k_pcb', [0, 0, 0], [50, 50, 1.6]), loc: [[0, 0, -1.6], [0, 0, 0, 1]] }
    const doc = group([group([laminate, box('k_parts_aaaaaa', [10, 10, 0], [30, 30, 20])]),
      box('lid', [15, 15, 15], [25, 25, 25])])
    const result = findOverlapsIn(doc, kinds(MOCK_OF('k'), ['k_pcb', 'lid']), wasm)
    expect(result.zones).toHaveLength(1)
    expect(result.zones[0].other).toEqual({ key: 'lid' })
    near(result.zones[0].volume, 500)
  })

  it('does not compare a board placed twice with itself', () => {
    // The hub's layout: groups do not move anything; the laminate's `loc` is
    // the view's placement after the board's own records placement (here a
    // shift by 10, 10), the parts have that view placement baked into their
    // vertices and stand at the identity; every leaf carries the view's
    // placement as `at`. The part passes through its laminate; the lid touches
    // the first placement's part only.
    const IDENTITY = [[0, 0, 0], [0, 0, 0, 1]]
    const placed = (dx) => {
      const at = [[dx, 0, 5], [0, 0, 0, 1]]
      return group([
        { ...box('w_pcb', [0, 0, 0], [50, 50, 1.6]), loc: [[dx + 10, 10, 5], [0, 0, 0, 1]], at },
        { ...box('w_parts_aaaaaa', [dx + 20, 20, 3], [dx + 30, 30, 17]), loc: IDENTITY, at },
      ], IDENTITY)
    }
    const doc = group([placed(0), placed(100), box('lid', [15, 15, 15], [35, 35, 20])], IDENTITY)
    const result = findOverlapsIn(doc, kinds(MOCK_OF('w'), ['w_pcb', 'lid']), wasm)
    expect(result.zones.filter((zone) => zone.other.board)).toEqual([])
    expect(result.zones).toHaveLength(1)
    expect(result.zones[0]).toMatchObject({ board: 'w', other: { key: 'lid' } })
    near(result.zones[0].volume, 200)
    near(result.zones[0].min[0], 20)
  })

  it('does not count the laminates of two boards against each other', () => {
    const leaves = [
      ...board('p', [[0, 0, 0], [10, 10, 2]], []),
      ...board('q', [[5, 5, 1], [15, 15, 3]], []),
    ]
    expect(run(leaves, kinds([...MOCK_OF('p', 0), ...MOCK_OF('q', 0)], ['p_pcb', 'q_pcb'])).zones)
      .toEqual([])
  })

  it('welds a body cut across two colour records', () => {
    // The box's sides are one record and its lids another: each is an open
    // shell on its own, and together they are the solid.
    const sides = box('a_parts_aaaaaa', [16, 3, 2], [18, 5, 4], SIDES)
    const lids = box('a_parts_bbbbbb', [16, 3, 2], [18, 5, 4], ['top', 'bottom'])
    const result = run([box('case', [0, 0, 0], [20, 20, 10]), box('a_pcb', [30, 0, 0], [40, 5, 1]),
      sides, lids], kinds([...MOCK_OF('a', 2)], ['case', 'a_pcb']))
    expect(result.skipped).toEqual([])
    near(result.zones[0].volume, 8)
  })

  it('applies the placement of every parent', () => {
    // A 2 × 2 × 2 box at (0, 5, 0) in a group turned 90° about z and moved to
    // x = 100 stands at x 93..95, y 0..2.
    const turned = group([{ ...box('plate', [0, 0, 0], [2, 2, 2]), loc: [[0, 5, 0], [0, 0, 0, 1]] }],
      [[100, 0, 0], [0, 0, Math.SQRT1_2, Math.SQRT1_2]])
    const doc = group([turned, ...board('u', [[94, 0, 0], [96, 5, 1]], [])])
    const result = findOverlapsIn(doc, kinds(MOCK_OF('u', 0), ['plate', 'u_pcb']), wasm)
    expect(result.zones).toHaveLength(1)
    near(result.zones[0].volume, 2)
    result.zones[0].min.forEach((x, i) => near(x, [94, 0, 0][i]))
    result.zones[0].max.forEach((x, i) => near(x, [95, 2, 1][i]))
  })
})

describe('zones', () => {
  // A plate 30 × 10 × 10 with three parts of one board inside it, 2 mm apart,
  // then 2.5 mm apart.
  const leaves = [
    box('plate', [400, 0, 0], [430, 10, 10]),
    ...board('g', [[400, 20, 0], [410, 30, 1]], [
      [[401, 1, 1], [403, 3, 3]], [[405, 1, 1], [407, 3, 3]], [[409.5, 1, 1], [411.5, 3, 3]]]),
  ]
  const result = run(leaves, kinds(MOCK_OF('g', 3), ['plate', 'g_pcb']))

  it('merges overlaps up to 2 mm apart and splits them beyond', () => {
    expect(result.zones.map((z) => [Math.round(z.volume), z.pieces.length])).toEqual([[16, 2], [8, 1]])
    expect(result.zones.map((z) => z.other)).toEqual([{ key: 'plate' }, { key: 'plate' }])
  })

  it('sorts the zones by volume, largest first', () => {
    const volumes = result.zones.map((z) => z.volume)
    expect(volumes).toEqual([...volumes].sort((x, y) => y - x))
  })

  it('reports the zone with the bounds of its pieces', () => {
    expect(result.zones[0].min).toEqual([401, 1, 1])
    expect(result.zones[0].max).toEqual([407, 3, 3])
    near(result.zones[0].depth, 2)
  })
})

describe('the volume threshold', () => {
  const at = (side) => run([
    box('plate', [300, 0, 0], [330, 10, 10]),
    ...board('t', [[300, 20, 0], [310, 30, 1]], [[[301, 1, 1], [301 + side, 1 + side, 1.05]]]),
  ], kinds(MOCK_OF('t'), ['plate', 't_pcb']))

  it('drops an overlap below MIN_VOLUME and keeps one above', () => {
    expect(MIN_VOLUME).toBe(1e-3)
    expect(at(0.1).zones).toEqual([])
    expect(at(0.2).zones).toHaveLength(1)
  })
})

describe('what cannot be made a solid', () => {
  it('counts the pieces of a board that are not closed, and goes on', () => {
    const open = box('a_parts_aaaaaa', [16, 3, 2], [18, 5, 4], ['top', ...SIDES])
    const result = run([box('case', [0, 0, 0], [20, 20, 10]), box('a_pcb', [15, 2, 0], [25, 10, 2]), open],
      kinds(MOCK_OF('a'), ['case', 'a_pcb']))
    expect(result.skipped).toEqual([{ board: 'a', pieces: 1 }])
    near(result.zones[0].volume, 80)
  })

  it('counts a solid of the other side that is not closed', () => {
    const result = run([box('case', [0, 0, 0], [20, 20, 10], ['top', ...SIDES]),
      ...board('a', [[15, 2, 0], [25, 10, 2]], [])], kinds(MOCK_OF('a', 0), ['case', 'a_pcb']))
    expect(result.skipped).toEqual([{ board: null, key: 'case', pieces: 1 }])
    expect(result.zones).toEqual([])
  })
})

describe('a view without boards', () => {
  it('has none to report', () => {
    const result = run([box('case', [0, 0, 0], [20, 20, 10]), box('lid', [5, 5, 5], [25, 25, 15])],
      kinds([], ['case', 'lid']))
    expect(result).toEqual({ zones: [], skipped: [], pairs: 0 })
  })
})
