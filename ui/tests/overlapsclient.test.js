// ui/src/overlaps/index.js and boards.js: which records are boards, and the
// page's side of the worker.
import { afterEach, describe, expect, it, vi } from 'vitest'

import { boardsOf, findOverlaps } from '../src/overlaps/index.js'

describe('boardsOf', () => {
  const keys = ['case', 'b_pcb', 'a_pcb', 'a_mask', 'a_silk', 'a_copper', 'a_parts_00ff00',
    'a_parts_xyz', 'a_other', 'b_parts_aaaaaa', 'label']

  it('finds a board by its laminate and sorts them by prefix', () => {
    expect(boardsOf(keys).map((board) => board.prefix)).toEqual(['a', 'b'])
  })

  it('lists the members of a board, and only those, in the order given', () => {
    expect(boardsOf(keys)[0].keys).toEqual(
      ['a_pcb', 'a_mask', 'a_silk', 'a_copper', 'a_parts_00ff00'])
    expect(boardsOf(keys)[1].keys).toEqual(['b_pcb', 'b_parts_aaaaaa'])
  })

  it('finds none in a view that has no laminate', () => {
    expect(boardsOf(['case', 'a_mask', 'a_parts_00ff00'])).toEqual([])
  })
})

describe('findOverlaps', () => {
  const made = []
  class FakeWorker {
    constructor(url, options) {
      this.url = url
      this.options = options
      this.sent = []
      this.terminated = 0
      made.push(this)
    }
    postMessage(message) { this.sent.push(message) }
    terminate() { this.terminated++ }
  }
  afterEach(() => { made.length = 0; vi.unstubAllGlobals() })

  const start = () => {
    vi.stubGlobal('Worker', FakeWorker)
    return findOverlaps('/p/latest/assembled.json', { a_pcb: { kind: 'hardware' } })
  }

  it('sends the worker an absolute address and the catalogue', () => {
    start()
    const [worker] = made
    expect(worker.options).toEqual({ type: 'module' })
    expect(worker.sent).toEqual([{
      viewUrl: new URL('/p/latest/assembled.json', location.href).href,
      parts: { a_pcb: { kind: 'hardware' } },
    }])
  })

  it('resolves with the result and ends the worker', async () => {
    const { promise } = start()
    made[0].onmessage({ data: { result: { zones: [] } } })
    await expect(promise).resolves.toEqual({ zones: [] })
    expect(made[0].terminated).toBe(1)
  })

  it('rejects with the reason the worker gave', async () => {
    const { promise } = start()
    made[0].onmessage({ data: { error: 'HTTP 404' } })
    await expect(promise).rejects.toThrow('HTTP 404')
    expect(made[0].terminated).toBe(1)
  })

  it('rejects when the worker itself fails', async () => {
    const { promise } = start()
    made[0].onerror({ message: 'boom' })
    await expect(promise).rejects.toThrow('boom')
  })

  it('cancel ends the worker', () => {
    const { cancel } = start()
    cancel()
    expect(made[0].terminated).toBe(1)
  })
})
