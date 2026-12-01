// ui/src/overlaps/engine.js — where the bodies of a view overlap, computed from
// the meshes the viewer already has.
//
// A pure function of (view document, catalogue kinds, manifold module); the
// worker (worker.js) and the tests call it the same way. The module is
// `manifold-3d`'s, passed in so that node and the browser each load their own.
//
// The bodies. A board is one laminate plus its fitted parts, and the parts are
// cut across colour records (a connector's body is one colour, its pins
// another), so ALL the board's `_parts_*` records are welded into one mesh and
// split into connected pieces; welding per record leaves open shells that are
// not solids. A view may place one board several times (one record, several
// leaves), so a board here is an INSTANCE: one laminate leaf, and the fitted
// leaves of its prefix that carry the same `at`. Neither `loc` tells which:
// the hub's groups stand at the identity, the laminate's `loc` adds the board's
// own placement to the view's, and the parts have the view's baked into their
// vertices. The hub writes that view placement on every leaf as `at`, and `at`
// under the leaf's parents is the instance. The other side is every record that
// is not a mock and not a member of a board (case, plate, screws), one solid
// each. Mocks outside boards (labels, stickers, plugs) are not bodies.
//
// The pairs: an instance's pieces and laminate against every other-side solid;
// its pieces against another instance's laminate and, once per pair of
// instances, against that instance's pieces. Never an instance's pieces against
// each other, against its own laminate, or against themselves. A cheap test
// discards the pairs that cannot touch (boxes, then triangle boxes, then a
// ray-parity test for a body wholly inside the other, either way round); an
// exact boolean runs on the rest.
//
// What comes out is documented at `findOverlapsIn`.

import { boardsOf, BOARD_LAMINATE, BOARD_PARTS } from './boards.js'

// Vertices closer than 1/GRID mm are one vertex when a board is welded.
const GRID = 1e4
// The padding of a triangle's box in the prefilter, mm.
const EPS = 2e-4
// The distance up to which two overlap pieces are one zone, mm.
const GAP = 2
// An overlap piece below this volume is a touching surface, not an overlap, mm³;
// the hub's own gate (INTERFERENCE_VOLUME_TOL in src/cadbuild/gate.py) uses the same
// number, and tests/test_ui_source.py keeps the two equal.
export const MIN_VOLUME = 1e-3

// -- the document -------------------------------------------------------------

function rotationOf([x, y, z, w]) {
  const n = Math.hypot(x, y, z, w)
  x /= n; y /= n; z /= n; w /= n
  return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]
}

const compose = (A, B) => {
  const C = new Array(9)
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      C[3 * i + j] = A[3 * i] * B[j] + A[3 * i + 1] * B[3 + j] + A[3 * i + 2] * B[6 + j]
    }
  }
  return C
}

const turn = (A, x, y, z) => [A[0] * x + A[1] * y + A[2] * z,
  A[3] * x + A[4] * y + A[5] * z, A[6] * x + A[7] * y + A[8] * z]

/** Every leaf of the view document with the placement of the whole chain of
 *  parents applied: `{key, shape, R, t, placed}`, `R` a row-major 3×3 and `t`
 *  a shift, so that a vertex `v` of the leaf stands at `R·v + t` in the document
 *  frame; `placed` is `{R, t}` of the leaf's `at` (the view's placement of its
 *  reference) under the same parents.
 */
function leavesOf(doc) {
  const leaves = []
  const under = (R, t, loc) => {
    const [shift, quaternion] = loc || [[0, 0, 0], [0, 0, 0, 1]]
    const moved = turn(R, ...shift)
    return { R: compose(R, rotationOf(quaternion)),
      t: [moved[0] + t[0], moved[1] + t[1], moved[2] + t[2]] }
  }
  const walk = (node, R, t) => {
    const { R: R2, t: t2 } = under(R, t, node.loc)
    if (node.shape) {
      leaves.push({ key: node.key, shape: node.shape, R: R2, t: t2, placed: under(R, t, node.at) })
      return
    }
    for (const child of node.parts || []) walk(child, R2, t2)
  }
  walk(doc, [1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 0, 0])
  return leaves
}

// -- meshes -------------------------------------------------------------------

/** The leaves as one mesh in the document frame, its vertices welded on the
 *  1/GRID mm grid and the triangles that collapsed dropped: `{V, F, nv}`.
 */
function weld(leaves) {
  let count = 0
  let triangles = 0
  for (const { shape } of leaves) {
    count += shape.vertices.length / 3
    triangles += shape.triangles.length / 3
  }
  let size = 1
  while (size < count * 2) size <<= 1
  const mask = size - 1
  const table = new Int32Array(size).fill(-1)
  const qx = new Int32Array(count)
  const qy = new Int32Array(count)
  const qz = new Int32Array(count)
  const remap = new Int32Array(count)
  const F = new Uint32Array(3 * triangles)
  let unique = 0
  let base = 0
  let used = 0
  for (const { shape, R, t } of leaves) {
    const vertices = shape.vertices
    const n = vertices.length / 3
    for (let i = 0; i < n; i++) {
      const [wx, wy, wz] = turn(R, vertices[3 * i], vertices[3 * i + 1], vertices[3 * i + 2])
      const x = Math.round((wx + t[0]) * GRID)
      const y = Math.round((wy + t[1]) * GRID)
      const z = Math.round((wz + t[2]) * GRID)
      let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask
      for (;;) {
        const j = table[h]
        if (j < 0) {
          table[h] = unique
          qx[unique] = x; qy[unique] = y; qz[unique] = z
          remap[base + i] = unique++
          break
        }
        if (qx[j] === x && qy[j] === y && qz[j] === z) { remap[base + i] = j; break }
        h = (h + 1) & mask
      }
    }
    const tris = shape.triangles
    for (let i = 0; i < tris.length; i += 3) {
      const a = remap[base + tris[i]]
      const b = remap[base + tris[i + 1]]
      const c = remap[base + tris[i + 2]]
      if (a === b || b === c || a === c) continue
      F[used++] = a; F[used++] = b; F[used++] = c
    }
    base += n
  }
  const V = new Float64Array(3 * unique)
  for (let i = 0; i < unique; i++) {
    V[3 * i] = qx[i] / GRID; V[3 * i + 1] = qy[i] / GRID; V[3 * i + 2] = qz[i] / GRID
  }
  return { V, F: F.subarray(0, used), nv: unique }
}

/** The connected pieces of a welded mesh (triangles that share a vertex), each
 *  as its own compact `{V, F}`.
 */
function split({ V, F, nv }) {
  const parent = new Int32Array(nv)
  for (let i = 0; i < nv; i++) parent[i] = i
  const find = (i) => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i] }
    return i
  }
  const nt = F.length / 3
  for (let i = 0; i < nt; i++) {
    const a = find(F[3 * i])
    const b = find(F[3 * i + 1])
    const c = find(F[3 * i + 2])
    if (a !== b) parent[b] = a
    const root = find(a)
    if (root !== c) parent[c] = root
  }
  const label = new Int32Array(nt)
  const ids = new Map()
  for (let i = 0; i < nt; i++) {
    const root = find(F[3 * i])
    let id = ids.get(root)
    if (id === undefined) { id = ids.size; ids.set(root, id) }
    label[i] = id
  }
  // Triangles ordered by piece (a counting sort).
  const n = ids.size
  const start = new Int32Array(n + 1)
  for (let i = 0; i < nt; i++) start[label[i] + 1]++
  for (let i = 0; i < n; i++) start[i + 1] += start[i]
  const order = new Int32Array(nt)
  const fill = start.slice(0, n)
  for (let i = 0; i < nt; i++) order[fill[label[i]]++] = i

  const pieces = []
  const slot = new Int32Array(nv).fill(-1)
  for (let p = 0; p < n; p++) {
    const tris = order.subarray(start[p], start[p + 1])
    const used = []
    const f = new Uint32Array(3 * tris.length)
    for (let k = 0; k < tris.length; k++) {
      for (let j = 0; j < 3; j++) {
        const v = F[3 * tris[k] + j]
        if (slot[v] < 0) { slot[v] = used.length; used.push(v) }
        f[3 * k + j] = slot[v]
      }
    }
    const v = new Float64Array(3 * used.length)
    for (let i = 0; i < used.length; i++) {
      v[3 * i] = V[3 * used[i]]; v[3 * i + 1] = V[3 * used[i] + 1]; v[3 * i + 2] = V[3 * used[i] + 2]
      slot[used[i]] = -1
    }
    pieces.push({ V: v, F: f })
  }
  return pieces
}

function boxOf(V) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < V.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const x = V[i + j]
      if (x < min[j]) min[j] = x
      if (x > max[j]) max[j] = x
    }
  }
  return { min, max }
}

/** One box per triangle, padded by EPS, six numbers each: min then max. */
function triangleBoxes(V, F) {
  const n = F.length / 3
  const B = new Float64Array(6 * n)
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 3; j++) { B[6 * i + j] = Infinity; B[6 * i + 3 + j] = -Infinity }
    for (let k = 0; k < 3; k++) {
      const v = F[3 * i + k]
      for (let j = 0; j < 3; j++) {
        const x = V[3 * v + j]
        if (x < B[6 * i + j]) B[6 * i + j] = x
        if (x > B[6 * i + 3 + j]) B[6 * i + 3 + j] = x
      }
    }
    for (let j = 0; j < 3; j++) { B[6 * i + j] -= EPS; B[6 * i + 3 + j] += EPS }
  }
  return B
}

// -- the prefilter ------------------------------------------------------------

const boxesMeet = (a, b, pad) =>
  [0, 1, 2].every((j) => a.min[j] - pad <= b.max[j] && b.min[j] <= a.max[j] + pad)

const contains = (a, b) => [0, 1, 2].every((j) => a.min[j] <= b.min[j] && b.max[j] <= a.max[j])

/** The triangles of `B` whose box meets the box `min`..`max`. */
function trianglesNear(B, min, max) {
  const out = []
  for (let i = 0, n = B.length / 6; i < n; i++) {
    const o = 6 * i
    if (B[o] <= max[0] && min[0] <= B[o + 3] && B[o + 1] <= max[1] && min[1] <= B[o + 4]
        && B[o + 2] <= max[2] && min[2] <= B[o + 5]) out.push(i)
  }
  return out
}

/** Does the box of some triangle of `A` meet the box of one of the triangles
 *  `near` of `B`?
 */
function trianglesMeet(A, B, near) {
  for (let i = 0, n = A.length / 6; i < n; i++) {
    const a = 6 * i
    for (const j of near) {
      const o = 6 * j
      if (A[a] <= B[o + 3] && B[o] <= A[a + 3] && A[a + 1] <= B[o + 4] && B[o + 1] <= A[a + 4]
          && A[a + 2] <= B[o + 5] && B[o + 2] <= A[a + 5]) return true
    }
  }
  return false
}

// A ray slightly off the z axis, so it does not run along an edge of a mesh
// whose faces are axis-aligned.
const RAY = (() => {
  const r = [0.0013, 0.0021, 1]
  const n = Math.hypot(...r)
  return r.map((x) => x / n)
})()

/** Is the point `p` inside the closed mesh of `body`: the parity of the
 *  crossings of a ray cast upwards from it (Möller–Trumbore).
 */
function inside(p, body) {
  const { V, F, B } = body
  let top = -Infinity
  for (let i = 5; i < B.length; i += 6) if (B[i] > top) top = B[i]
  if (p[2] > top) return false
  const dx = RAY[0] * (top - p[2] + 1) / RAY[2]
  const dy = RAY[1] * (top - p[2] + 1) / RAY[2]
  let hits = 0
  for (let i = 0, n = F.length / 3; i < n; i++) {
    const o = 6 * i
    if (B[o + 5] < p[2] || B[o] > p[0] + dx || B[o + 3] < p[0]
        || B[o + 1] > p[1] + dy || B[o + 4] < p[1]) continue
    const a = 3 * F[3 * i]
    const b = 3 * F[3 * i + 1]
    const c = 3 * F[3 * i + 2]
    const e1 = [V[b] - V[a], V[b + 1] - V[a + 1], V[b + 2] - V[a + 2]]
    const e2 = [V[c] - V[a], V[c + 1] - V[a + 1], V[c + 2] - V[a + 2]]
    const h = [RAY[1] * e2[2] - RAY[2] * e2[1], RAY[2] * e2[0] - RAY[0] * e2[2],
      RAY[0] * e2[1] - RAY[1] * e2[0]]
    const det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2]
    if (Math.abs(det) < 1e-14) continue
    const inv = 1 / det
    const s = [p[0] - V[a], p[1] - V[a + 1], p[2] - V[a + 2]]
    const u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) * inv
    if (u < 0 || u > 1) continue
    const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]]
    const v = (RAY[0] * q[0] + RAY[1] * q[1] + RAY[2] * q[2]) * inv
    if (v < 0 || u + v > 1) continue
    if ((e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * inv > 0) hits++
  }
  return hits % 2 === 1
}

const firstVertex = ({ V }) => [V[0], V[1], V[2]]

/** Could `p` and `q` overlap: their boxes meet, and either some triangle of one
 *  is near a triangle of the other, or one is wholly inside the other — either
 *  way round: a screw inside a connector's body as well as a connector inside a
 *  case part.
 */
function mayOverlap(p, q) {
  if (!boxesMeet(p.box, q.box, 2 * EPS)) return false
  const min = p.box.min.map((x) => x - EPS)
  const max = p.box.max.map((x) => x + EPS)
  const near = trianglesNear(q.B, min, max)
  if (near.length && trianglesMeet(p.B, q.B, near)) return true
  if (contains(q.box, p.box) && inside(firstVertex(p), q)) return true
  return contains(p.box, q.box) && inside(firstVertex(q), p)
}

// -- zones --------------------------------------------------------------------

/** The overlap pieces grouped so that the pieces of a group are linked by gaps
 *  of at most GAP mm (the distance between their boxes).
 */
function groupsOf(pieces) {
  const groups = []
  const rest = new Set(pieces.keys())
  while (rest.size) {
    const first = Math.min(...rest)
    rest.delete(first)
    const group = [first]
    for (let at = 0; at < group.length; at++) {
      const a = pieces[group[at]]
      for (const index of [...rest].sort((x, y) => x - y)) {
        const b = pieces[index]
        const gap = Math.hypot(...[0, 1, 2].map(
          (j) => Math.max(0, a.min[j] - b.max[j], b.min[j] - a.max[j])))
        if (gap <= GAP) { group.push(index); rest.delete(index) }
      }
    }
    groups.push(group.map((index) => pieces[index]))
  }
  return groups
}

function zoneOf(board, other, keys, group) {
  const min = [0, 1, 2].map((j) => Math.min(...group.map((p) => p.min[j])))
  const max = [0, 1, 2].map((j) => Math.max(...group.map((p) => p.max[j])))
  let vertices = 0
  let triangles = 0
  for (const p of group) { vertices += p.positions.length; triangles += p.indices.length }
  const positions = new Float32Array(vertices)
  const indices = new Uint32Array(triangles)
  let vo = 0
  let io = 0
  for (const p of group) {
    positions.set(p.positions, vo)
    for (let i = 0; i < p.indices.length; i++) indices[io + i] = p.indices[i] + vo / 3
    vo += p.positions.length
    io += p.indices.length
  }
  return {
    board,
    other,
    keys,
    volume: group.reduce((sum, p) => sum + p.volume, 0),
    // The thinnest side of a piece is how far it reaches into the other body;
    // the zone's depth is the deepest of its pieces.
    depth: Math.max(...group.map((p) => Math.min(...[0, 1, 2].map((j) => p.max[j] - p.min[j])))),
    min,
    max,
    pieces: group.map(({ min: lo, max: hi, volume }) => ({ min: lo, max: hi, volume })),
    mesh: { positions, indices },
  }
}

// -- the whole computation ----------------------------------------------------

/** The overlaps of the bodies of a view document.
 *
 *  `doc` is the parsed view file, `parts` the catalogue (`meta.parts`: key →
 *  `{kind, …}`), `wasm` the module `manifold-3d` makes. Returns
 *
 *    { zones:  [{board, other: {key} | {board}, keys, volume, depth, min, max,
 *                pieces: [{min, max, volume}],
 *                mesh: {positions: Float32Array, indices: Uint32Array}}],
 *      skipped: [{board, pieces}],
 *      pairs }
 *
 *  in millimetres, in the document's frame. `zones` is sorted by volume,
 *  largest first; `board` and `other.board` are prefixes (two instances of one
 *  board are both named by it); `keys` of a zone are the catalogue keys of both
 *  its sides;
 *  `skipped` counts the bodies that did not make a closed solid after welding
 *  (`board` is null for a solid on the other side, which names its `key`);
 *  `pairs` is how many exact booleans ran.
 */
export function findOverlapsIn(doc, parts, wasm) {
  wasm.setup()
  const { Manifold, Mesh } = wasm
  const owned = []
  try {
    return compute(doc, parts, { Manifold, Mesh }, owned)
  } finally {
    for (const manifold of owned) manifold.delete()
  }
}

// Two placements closer than this are one: the laminate and the parts of one
// instance of a board carry the same `at` (the author gives every record of a
// board the same one).
const SAME_PLACE = 1e-6

const samePlace = (a, b) => a.R.every((x, i) => Math.abs(x - b.R[i]) <= SAME_PLACE)
  && a.t.every((x, i) => Math.abs(x - b.t[i]) <= SAME_PLACE)

function compute(doc, parts, { Manifold, Mesh }, owned) {
  const leaves = leavesOf(doc)
  const boards = boardsOf([...new Set(leaves.map((leaf) => leaf.key))])
  const members = new Set(boards.flatMap((board) => board.keys))
  const skipped = []

  // A body, or null when its mesh is not a closed solid.
  const solid = ({ V, F }) => {
    let M
    try {
      M = new Manifold(new Mesh({ numProp: 3, vertProperties: Float32Array.from(V), triVerts: F }))
    } catch {
      return null
    }
    owned.push(M)
    return { M, V, F, box: boxOf(V), B: triangleBoxes(V, F) }
  }

  // One side per laminate leaf: the instance, its laminate and its pieces.
  const sides = []
  for (const board of boards) {
    const fitted = leaves.filter((leaf) => leaf.key.startsWith(board.prefix)
      && BOARD_PARTS.test(leaf.key.slice(board.prefix.length)))
    for (const leaf of leaves.filter((one) => one.key === board.prefix + BOARD_LAMINATE)) {
      const laminate = solid(weld([leaf]))
      const own = fitted.filter((one) => samePlace(one.placed, leaf.placed))
      const made = own.length ? split(weld(own)).map(solid) : []
      const failed = made.filter((piece) => piece === null).length + (laminate ? 0 : 1)
      if (failed) skipped.push({ board: board.prefix, pieces: failed })
      sides.push({ board, laminate, pieces: made.filter((piece) => piece !== null) })
    }
  }

  const others = []
  for (const leaf of leaves) {
    if (members.has(leaf.key) || parts[leaf.key]?.kind === 'mock') continue
    const body = solid(weld([leaf]))
    if (body) others.push({ ...body, key: leaf.key })
    else skipped.push({ board: null, key: leaf.key, pieces: 1 })
  }

  // The candidate pairs: the instance `a`, what it meets (`other`, as in a zone,
  // and `b`, the other instance, where it is one), and the two bodies `p` (of
  // `a`) and `q` to run the exact boolean on.
  const pairs = []
  const add = (a, other, b, p, q) => {
    if (mayOverlap(p, q)) pairs.push({ a, other, b, p, q })
  }
  for (const a of sides) {
    for (const p of [...a.pieces, ...(a.laminate ? [a.laminate] : [])]) {
      for (const o of others) add(a, { key: o.key }, null, p, o)
    }
    for (const b of sides) {
      if (b === a || !b.laminate) continue
      for (const p of a.pieces) add(a, { board: b.board.prefix }, b, p, b.laminate)
    }
  }
  for (let i = 0; i < sides.length; i++) {
    for (let j = i + 1; j < sides.length; j++) {
      for (const p of sides[i].pieces) {
        for (const q of sides[j].pieces) {
          add(sides[i], { board: sides[j].board.prefix }, sides[j], p, q)
        }
      }
    }
  }

  // The exact overlaps, as pieces per (instance, other side).
  const index = new Map(sides.map((side, at) => [side, at]))
  const found = new Map()
  for (const { a, other, b, p, q } of pairs) {
    const common = p.M.intersect(q.M)
    const bodies = common.isEmpty() ? [] : common.decompose()
    for (const body of bodies) {
      const volume = body.volume()
      if (volume > MIN_VOLUME) {
        const { min, max } = body.boundingBox()
        const mesh = body.getMesh()
        // Catalogue keys hold no '|', so this names the (instance, other side) once.
        const id = `${index.get(a)}|${b ? 'board:' + index.get(b) : 'key:' + other.key}`
        if (!found.has(id)) found.set(id, { a, other, b, pieces: [] })
        found.get(id).pieces.push({
          min, max, volume, positions: mesh.vertProperties, indices: mesh.triVerts,
        })
      }
      body.delete()
    }
    common.delete()
  }

  const zones = []
  for (const { a, other, b, pieces } of found.values()) {
    const keys = [...new Set([...a.board.keys, ...(b ? b.board.keys : [other.key])])]
    for (const group of groupsOf(pieces)) zones.push(zoneOf(a.board.prefix, other, keys, group))
  }
  zones.sort((x, y) => y.volume - x.volume)

  return { zones, skipped, pairs: pairs.length }
}
