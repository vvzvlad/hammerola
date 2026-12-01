// ui/src/overlaps/index.js — the page's side of the overlap computation: start
// the worker (worker.js) on a view, get the result of engine.js back.

import OverlapWorker from './worker.js?worker'

export { boardsOf } from './boards.js'

/** Starts a run on the view document at `viewUrl`, with the catalogue `parts`
 *  (`meta.parts`). Returns `{promise, cancel}`: the promise settles with the
 *  result of `findOverlapsIn` (its typed arrays moved over, not copied) or
 *  rejects with the reason; `cancel()` ends the worker, after which the promise
 *  never settles and the caller drops it.
 */
export function findOverlaps(viewUrl, parts) {
  // The worker resolves a relative address against ITS script, not the page.
  const url = new URL(viewUrl, location.href).href
  const worker = new OverlapWorker()
  const promise = new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      worker.terminate()
      if (data.error !== undefined) reject(new Error(data.error))
      else resolve(data.result)
    }
    worker.onerror = (event) => {
      worker.terminate()
      reject(new Error(event.message || 'the overlap worker failed'))
    }
    worker.postMessage({ viewUrl: url, parts })
  })
  return { promise, cancel: () => worker.terminate() }
}
