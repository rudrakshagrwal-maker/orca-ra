// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import type { ManagedPaneInternal } from '../pane-manager-types'
import { resumePaneRendering, suspendPaneRendering } from './pane-rendering-control'
import { attachWebgl, disposeWebgl } from './pane-webgl-renderer'

let loseContext: () => void
let lastAllocatedContextLost = vi.fn()
vi.mock('./terminal-webgl-addon-loader', () => ({
  setTerminalWebglAddonLoadHandlers: () => {},
  getTerminalWebglAddonConstructor: () =>
    class {
      _renderer = {
        _canvas: Object.assign(document.createElement('canvas'), { width: 640, height: 480 }),
        _gl: {
          getExtension: (name: string) =>
            name === 'WEBGL_lose_context' ? { loseContext: lastAllocatedContextLost } : null
        }
      }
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

it('releases an allocated WebGL context when loadAddon throws during attachment', () => {
  lastAllocatedContextLost = vi.fn()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stub exercises attachWebgl failure cleanup only.
  const pane = {
    id: 2,
    gpuRenderingEnabled: true,
    webglAttachmentDeferred: false,
    webglDisabledAfterContextLoss: false,
    webglAddon: null,
    terminal: {
      loadAddon: vi.fn(() => {
        throw new Error('activation failed')
      }),
      refresh: vi.fn(),
      rows: 24
    }
  } as unknown as ManagedPaneInternal
  try {
    attachWebgl(pane)
    expect(lastAllocatedContextLost).toHaveBeenCalledOnce()
    expect(pane.webglAddon).toBeNull()
    expect(pane.webglAttachFailedSinceRecovery).toBe(true)
  } finally {
    vi.restoreAllMocks()
  }
})
