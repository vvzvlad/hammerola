// ui/src/overlaps/worker.js — the worker that computes a view's overlaps (see
// engine.js), started by `findOverlaps` in index.js.
//
// It fetches the view document itself, so nothing big crosses between threads,
// and from the address the page hands it: the revision's own, which names one
// build for good where a pointer can name a newer one. The `.wasm`
// is the one `manifold-3d` ships, emitted beside the worker (ui/vite.config.mjs).

import Module from 'manifold-3d'
import wasmUrl from 'manifold-3d/manifold.wasm?url'

import { findOverlapsIn } from './engine.js'

async function run({ viewUrl, parts }) {
  const [wasm, response] = await Promise.all([
    Module({ locateFile: () => wasmUrl }),
    fetch(viewUrl),
  ])
  if (!response.ok) throw new Error(`${viewUrl}: HTTP ${response.status}`)
  const result = findOverlapsIn(await response.json(), parts, wasm)
  const buffers = result.zones.flatMap(({ mesh }) => [mesh.positions.buffer, mesh.indices.buffer])
  self.postMessage({ result }, buffers)
}

self.onmessage = ({ data }) => {
  run(data).catch((error) => self.postMessage({ error: error?.message ?? String(error) }))
}
