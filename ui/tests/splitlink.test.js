// The window a link between the halves of a split page goes to and comes from
// (ui/src/splitlink.js).

import { describe, expect, it, onTestFinished, vi } from 'vitest'

import { PANE_NAME } from '../src/address.js'
import { listenPeer, peerWindow, tellPeer } from '../src/splitlink.js'

/** An iframe named for the second half in the document, its window a stub. */
function frame() {
  const el = document.body.appendChild(document.createElement('iframe'))
  el.name = PANE_NAME
  onTestFinished(() => el.remove())
  return el
}

describe('the other half of a split page', () => {
  it('is the frame\'s window on the outer page, none without a frame, and the page around in the frame', () => {
    expect(peerWindow()).toBeNull()
    const el = frame()
    expect(peerWindow()).toBe(el.contentWindow)
    el.remove()
    const parent = { postMessage: vi.fn() }
    vi.stubGlobal('parent', parent)
    window.name = PANE_NAME
    onTestFinished(() => { vi.unstubAllGlobals(); window.name = '' })
    expect(peerWindow()).toBe(parent)
    tellPeer({ kind: 'clear' })
    expect(parent.postMessage).toHaveBeenCalledWith({ hmrLink: { kind: 'clear' } }, window.location.origin)
  })

  it('hands on a link from the peer and drops one from any other window', () => {
    const el = frame()
    const seen = []
    const stop = listenPeer((link) => seen.push(link))
    const send = (source, data) => window.dispatchEvent(new MessageEvent('message', { source, data }))
    send(el.contentWindow, { hmrLink: { kind: 'part' } })
    send(window, { hmrLink: { kind: 'clear' } })
    stop()
    send(el.contentWindow, { hmrLink: { kind: 'net' } })
    expect(seen).toEqual([{ kind: 'part' }])
  })
})
