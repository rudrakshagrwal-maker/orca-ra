import type { WebglAddon } from '@xterm/addon-webgl'
import type { ManagedPaneInternal } from '../pane-manager-types'
import { recordTerminalWebglDiagnostic } from '../../../../../shared/terminal/diagnostics/terminal-webgl-diagnostics'
import { getLivePaneCensus } from '../pane-manager-registry'
import { safeFit, safeFitAndThen } from '../terminal-fit/pane-fit'
import { setPaneFitWebglAttachHook } from '../terminal-fit/pane-fit-webgl-attach-signal'
import {
  repairPaneWebglCanvasDprMismatch,
  restoreReleasedPaneWebglCanvas
} from './terminal-canvas-dpr-repair'
import {
  paneWebglContextLossRetryDelay,
  recordPaneWebglContextLoss
} from './pane-webgl-context-loss-policy'
import { presentPaneViewport } from './pane-viewport-present'
import { presentEmptiedCanvas } from './terminal-render-pause-release'
import {
  releaseWebglCanvasBackingWhileHidden,
  stopReleasingWebglCanvasBacking
} from './terminal-webgl-hidden-canvas-release'

import {
  getTerminalWebglAddonConstructor,
  primeTerminalWebglAddon,
  rearmTerminalWebglAddonLoad,
  setTerminalWebglAddonLoadHandlers
} from './terminal-webgl-addon-loader'
import { watchTerminalSymbolsFontLoad } from './terminal-symbols-font'

export const ENABLE_WEBGL_RENDERER = true
// Latch attach failures per pane to avoid repeated canvas/getContext allocation and stack warnings on title changes. Retry on rendering resume/GPU settings recovery; a global latch would strand unrelated panes on DOM.

type ReleasableWebglContext = {
  getExtension(name: 'WEBGL_lose_context'): WEBGL_lose_context | null
  isContextLost?: () => boolean
}

type XtermWebglAddonInternals = {
  _renderer?: {
    _gl?: ReleasableWebglContext
    _canvas?: HTMLCanvasElement
    _deviceMaxTextureSize?: number
    _refreshCharAtlas?: () => void
    _charAtlas?: {
      constructor: { maxAtlasPages?: number; maxTextureSize?: number }
    }
  }
}

const panesAwaitingWebglAddon = new Set<ManagedPaneInternal>()
const contextLossRetries = new WeakMap<ManagedPaneInternal, ReturnType<typeof setTimeout>>()
// RA: xterm needs four pages for merging; cap each at 1024px (16 MiB of RGBA pages).
const MAX_WEBGL_ATLAS_PAGES = 4
const MAX_WEBGL_TEXTURE_SIZE = 1024

function capWebglTextureAtlas(addon: WebglAddon): void {
  const renderer = (addon as unknown as XtermWebglAddonInternals)._renderer
  const atlasClass = renderer?._charAtlas?.constructor
  // RA: bound the shared atlas class, retaining xterm's native cache eviction.
  if (atlasClass) {
    atlasClass.maxAtlasPages = Math.min(
      atlasClass.maxAtlasPages ?? MAX_WEBGL_ATLAS_PAGES,
      MAX_WEBGL_ATLAS_PAGES
    )
    atlasClass.maxTextureSize = Math.min(
      atlasClass.maxTextureSize ?? MAX_WEBGL_TEXTURE_SIZE,
      MAX_WEBGL_TEXTURE_SIZE
    )
  }
  // RA: oversized glyph pages otherwise allocate a square at the hardware's full texture limit.
  if (
    renderer &&
    typeof renderer._deviceMaxTextureSize === 'number' &&
    renderer._deviceMaxTextureSize > MAX_WEBGL_TEXTURE_SIZE &&
    renderer._refreshCharAtlas
  ) {
    renderer._deviceMaxTextureSize = MAX_WEBGL_TEXTURE_SIZE
    renderer._refreshCharAtlas()
    // RA: acquireTextureAtlas shares matching font/theme/DPI configs; do not wipe siblings on attach.
  }
}

setTerminalWebglAddonLoadHandlers({
  onLoaded: () => {
    // Panes opened before lazy resolution retain DOM-measured grids; pair late attach with refit. attachWebgl removes its current Set entry safely during iteration.
    for (const pane of panesAwaitingWebglAddon) {
      attachWebglAndRefit(pane, 'webgl-deferred-attach')
    }
  },
  onFailed: () => {
    // Latch loader failures like construction failures; retry at recovery boundaries, never every frame.
    for (const pane of panesAwaitingWebglAddon) {
      pane.webglAttachFailedSinceRecovery = true
    }
    panesAwaitingWebglAddon.clear()
  }
})

export function resetTerminalWebglSuggestion(): void {
  // GPU settings changes let auto retry after failure; pane-iterating callers clear per-pane latches.
  // Rearm failed addon loading at the same recovery boundary or panes stay on DOM.
  rearmTerminalWebglAddonLoad()
}

export function clearTerminalWebglAttachBackoff(pane: ManagedPaneInternal): void {
  pane.webglAttachFailedSinceRecovery = false
}

export function shouldUseTerminalWebgl(_pane: ManagedPaneInternal): boolean {
  // RA: use WebGL on every device; per-pane creation/context failures alone allow DOM.
  return true
}

function refreshTerminalAfterWebglAttach(pane: ManagedPaneInternal): void {
  try {
    // New WebGL canvases are empty; repaint immediately so resume/reparent/settings do not look frozen until output.
    if (!presentEmptiedCanvas(pane.terminal)) {
      pane.terminal.refresh(0, pane.terminal.rows - 1)
    }
  } catch {}
}

export function cancelPendingWebglRefresh(pane: ManagedPaneInternal): void {
  if (pane.pendingWebglRefreshRafId == null) {
    return
  }
  if (typeof globalThis.cancelAnimationFrame === 'function') {
    globalThis.cancelAnimationFrame(pane.pendingWebglRefreshRafId)
  }
  pane.pendingWebglRefreshRafId = null
}

function isPaneWebglContextLost(pane: ManagedPaneInternal): boolean {
  try {
    const renderer = (pane.webglAddon as unknown as XtermWebglAddonInternals | null)?._renderer
    return renderer?._gl?.isContextLost?.() === true
  } catch {
    return true
  }
}

export function cancelPaneWebglContextLossRetry(pane: ManagedPaneInternal): void {
  clearTimeout(contextLossRetries.get(pane))
  contextLossRetries.delete(pane)
}

function schedulePaneWebglContextLossRetry(pane: ManagedPaneInternal): void {
  if (!pane.gpuRenderingEnabled || pane.webglAttachmentDeferred || contextLossRetries.has(pane)) {
    return
  }
  const retry = setTimeout(() => {
    contextLossRetries.delete(pane)
    retryPaneWebglAfterContextLoss(pane)
  }, paneWebglContextLossRetryDelay(pane))
  contextLossRetries.set(pane, retry)
}

export function retryPaneWebglAfterContextLoss(pane: ManagedPaneInternal): void {
  if (
    !pane.webglDisabledAfterContextLoss ||
    !pane.gpuRenderingEnabled ||
    pane.webglAttachmentDeferred
  ) {
    return
  }
  if (paneWebglContextLossRetryDelay(pane) > 0) {
    schedulePaneWebglContextLossRetry(pane)
    return
  }
  pane.webglDisabledAfterContextLoss = false
  const fallbackRefitPending = pane.pendingWebglRefreshRafId != null
  attachWebglAndRefit(pane, 'webgl-context-loss-reattach')
  if (!pane.webglAddon && fallbackRefitPending) {
    refitAfterWebglFallback(pane)
  }
}

function fallbackFromWebglContextLoss(pane: ManagedPaneInternal): void {
  console.warn('[terminal] WebGL context lost for pane', pane.id, 'falling back to DOM renderer')
  const census = getLivePaneCensus()
  const lossesInWindow = recordPaneWebglContextLoss(pane)
  recordTerminalWebglDiagnostic('webgl-context-loss', {
    paneId: pane.id,
    lossesInWindow,
    livePanes: census.panes,
    livePaneManagers: census.managers
  })
  pane.webglDisabledAfterContextLoss = true
  disposeWebgl(pane, { refreshDimensions: true })
  schedulePaneWebglContextLossRetry(pane)
}

export function recoverLostPaneWebglContext(pane: ManagedPaneInternal): boolean {
  if (!pane.webglAddon || !isPaneWebglContextLost(pane)) {
    return false
  }
  fallbackFromWebglContextLoss(pane)
  return true
}

export function disposeWebgl(
  pane: ManagedPaneInternal,
  options?: { refreshDimensions?: boolean }
): void {
  cancelPendingWebglRefresh(pane)
  cancelPaneWebglContextLossRetry(pane)
  panesAwaitingWebglAddon.delete(pane)
  const addon = pane.webglAddon
  if (!addon) {
    return
  }
  pane.webglAddon = null
  releaseXtermWebglContext(addon)
  try {
    addon.dispose()
  } catch {}
  if (options?.refreshDimensions) {
    refitAfterWebglFallback(pane)
  }
}

function refitAfterWebglFallback(pane: ManagedPaneInternal): void {
  // DOM and WebGL cell metrics differ. Refit before presenting, including during snapshot replay.
  pane.pendingWebglRefreshRafId = requestAnimationFrame(() => {
    pane.pendingWebglRefreshRafId = null
    try {
      safeFitAndThen(pane, 'webgl-fallback-refresh', () => presentPaneViewport(pane))
    } catch {}
  })
}

function getXtermWebglCanvas(webglAddon: WebglAddon): HTMLCanvasElement | undefined {
  if (!('_renderer' in webglAddon)) {
    return undefined
  }
  const renderer = webglAddon._renderer
  if (typeof renderer !== 'object' || renderer === null || !('_canvas' in renderer)) {
    return undefined
  }
  const canvas = renderer._canvas
  return typeof HTMLCanvasElement !== 'undefined' && canvas instanceof HTMLCanvasElement
    ? canvas
    : undefined
}

function releaseXtermWebglContext(webglAddon: ManagedPaneInternal['webglAddon']): void {
  try {
    // Windows/ANGLE may retain driver contexts after canvas removal; explicitly lose them to avoid Chromium’s active-context budget on rapid activation (#6874).
    const renderer = (webglAddon as unknown as XtermWebglAddonInternals | null)?._renderer
    if (renderer?._canvas) {
      stopReleasingWebglCanvasBacking(renderer._canvas)
    }
    renderer?._gl?.getExtension('WEBGL_lose_context')?.loseContext()
    if (renderer?._canvas) {
      renderer._canvas.width = 0
      renderer._canvas.height = 0
    }
  } catch {}
}

export function markComplexScriptOutput(pane: ManagedPaneInternal): void {
  pane.hasComplexScriptOutput = true
}

export function clearWebglTextureAtlas(pane: ManagedPaneInternal): void {
  if (pane.webglDisabledAfterContextLoss) {
    return
  }
  try {
    // TUI redraws can corrupt glyph atlases without context loss; clear and repaint on reveal/focus while retaining GPU rendering.
    pane.webglAddon?.clearTextureAtlas()
  } catch {}
}

export function resetWebglTextureAtlas(pane: ManagedPaneInternal): void {
  clearWebglTextureAtlas(pane)
  presentPaneViewport(pane)
}

function refitAfterLateWebglAttach(pane: ManagedPaneInternal): void {
  // DOM-measured grids differ from WebGL’s floored device-cell widths, leaving narrow PTYs/gutters. Refit next frame after renderer remeasurement, never reenter the running fit.
  if (typeof globalThis.requestAnimationFrame !== 'function') {
    return
  }
  pane.pendingWebglRefreshRafId = globalThis.requestAnimationFrame(() => {
    pane.pendingWebglRefreshRafId = null
    try {
      safeFit(pane)
    } catch {}
  })
}

/** Pair every late attach with refit to replace DOM-measured dimensions. */
function attachWebglAndRefit(pane: ManagedPaneInternal, diagnosticKind: string): void {
  attachWebgl(pane)
  if (pane.webglAddon) {
    recordTerminalWebglDiagnostic(diagnosticKind, { paneId: pane.id })
    refitAfterLateWebglAttach(pane)
  }
}

export function attachWebglAfterFitIfMissing(pane: ManagedPaneInternal): void {
  // Successful fits let measurable DOM-stuck panes heal after missed reveal or transient fallback; honor actual attach-failure latches until recovery boundaries.
  if (
    !pane.webglAddon &&
    pane.gpuRenderingEnabled &&
    !pane.webglAttachmentDeferred &&
    !pane.webglDisabledAfterContextLoss &&
    !pane.webglAttachFailedSinceRecovery &&
    shouldUseTerminalWebgl(pane)
  ) {
    attachWebglAndRefit(pane, 'webgl-fit-attach')
  }
}

setPaneFitWebglAttachHook((pane) => {
  attachWebglAfterFitIfMissing(pane)
  // A fit proves a live box, the first safe chance to repair canvas DPR after a hidden-time display change.
  repairPaneWebglCanvasDprMismatch(pane)
})

export function attachWebgl(pane: ManagedPaneInternal): void {
  if (
    !ENABLE_WEBGL_RENDERER ||
    !pane.gpuRenderingEnabled ||
    !shouldUseTerminalWebgl(pane) ||
    pane.webglAttachmentDeferred ||
    pane.webglDisabledAfterContextLoss ||
    pane.webglAttachFailedSinceRecovery
  ) {
    // Dispose before nulling; leaked addons paint stale frames while atlas recovery/reattach/diagnostics incorrectly treat them as DOM.
    disposeWebgl(pane, { refreshDimensions: true })
    return
  }
  disposeWebgl(pane)
  // Only WebGL atlases cache glyphs drawn before the face loads; DOM panes repaint on their own.
  watchTerminalSymbolsFontLoad()
  const WebglAddonConstructor = getTerminalWebglAddonConstructor()
  if (!WebglAddonConstructor) {
    // Opening before lazy resolution parks here; the load continuation attaches, with the fit hook as backstop.
    panesAwaitingWebglAddon.add(pane)
    void primeTerminalWebglAddon()
    return
  }
  let webglAddon: WebglAddon | null = null
  try {
    webglAddon = new WebglAddonConstructor()
    const addon = webglAddon
    // RA: late attachment/DPR changes acquire their atlas after construction; cap before the next paint.
    addon.onChangeTextureAtlas?.(() =>
      queueMicrotask(() => {
        if (pane.webglAddon === addon) {
          capWebglTextureAtlas(addon)
        }
      })
    )
    addon.onContextLoss(() => {
      if (pane.webglAddon === addon) {
        fallbackFromWebglContextLoss(pane)
      }
    })
    pane.terminal.loadAddon(addon)
    capWebglTextureAtlas(addon)
    pane.webglAddon = addon
    const canvas = getXtermWebglCanvas(addon)
    if (canvas) {
      // RA: release backing stores even when the containing worktree is hidden.
      releaseWebglCanvasBackingWhileHidden(
        canvas,
        () => true,
        (devicePixelSize) => restoreReleasedPaneWebglCanvas(pane, devicePixelSize)
      )
    }
    refreshTerminalAfterWebglAttach(pane)
  } catch (err) {
    pane.webglAttachFailedSinceRecovery = true
    console.warn('[terminal] WebGL unavailable for pane', pane.id, '— using DOM renderer:', err)
    // RA: release any context allocated before loadAddon threw.
    releaseXtermWebglContext(webglAddon)
    try {
      webglAddon?.dispose()
    } catch {}
    pane.webglAddon = null
  }
}
