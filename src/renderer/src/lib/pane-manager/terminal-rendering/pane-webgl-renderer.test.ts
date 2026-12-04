// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import type { ManagedPaneInternal } from '../pane-manager-types'
import { resumePaneRendering, suspendPaneRendering } from './pane-rendering-control'
import { attachWebgl, disposeWebgl } from './pane-webgl-renderer'

let loseContext: () => void
vi.mock('./terminal-webgl-addon-loader', () => ({
  setTerminalWebglAddonLoadHandlers: () => {},
  getTerminalWebglAddonConstructor: () =>
    class {
      onContextLoss(listener: () => void) {
        loseContext = listener
      }
      dispose() {}
    }
}))
vi.mock('../terminal-fit/pane-fit', () => ({ safeFit: vi.fn(), safeFitAndThen: vi.fn() }))

it('recovers visible panes within the loss cap and stops retrying hidden or disposed panes', () => {
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the mocked fit needs no pane DOM.
  const pane = {
    id: 1,
    gpuRenderingEnabled: true,
    webglAttachmentDeferred: false,
    webglDisabledAfterContextLoss: false,
    webglAddon: null,
    terminal: { blur: vi.fn(), loadAddon: vi.fn(), refresh: vi.fn(), rows: 24 }
  } as unknown as ManagedPaneInternal
  try {
    attachWebgl(pane)
    loseContext()
    suspendPaneRendering([pane])
    vi.advanceTimersByTime(10)
    expect(pane.webglAddon).toBeNull()

    resumePaneRendering([pane])
    loseContext()
    vi.advanceTimersByTime(10)
    expect(pane.webglAddon).not.toBeNull()

    loseContext()
    vi.advanceTimersByTime(10)
    expect(pane.webglAddon).toBeNull()
    vi.advanceTimersByTime(60_000)
    expect(pane.webglAddon).not.toBeNull()

    loseContext()
    disposeWebgl(pane)
    vi.advanceTimersByTime(60_000)
    expect(pane.webglAddon).toBeNull()
  } finally {
    disposeWebgl(pane)
    vi.restoreAllMocks()
    vi.useRealTimers()
  }
})
