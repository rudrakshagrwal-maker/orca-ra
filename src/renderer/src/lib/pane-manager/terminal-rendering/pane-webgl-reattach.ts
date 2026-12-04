import type { ManagedPaneInternal } from '../pane-manager-types'
import {
  attachWebgl,
  clearTerminalWebglAttachBackoff,
  disposeWebgl,
  recoverLostPaneWebglContext,
  retryPaneWebglAfterContextLoss
} from './pane-webgl-renderer'

export function reattachWebglIfNeeded(pane: ManagedPaneInternal): void {
  if (pane.webglAddon) {
    recoverLostPaneWebglContext(pane)
  } else if (pane.webglDisabledAfterContextLoss) {
    retryPaneWebglAfterContextLoss(pane)
  } else if (pane.gpuRenderingEnabled && !pane.webglAttachmentDeferred) {
    attachWebgl(pane)
  }
}

function reattachDetachedWebgl(pane: ManagedPaneInternal): void {
  // A live addon proves context creation works; clear stale attach backoff instead of downgrading to DOM.
  clearTerminalWebglAttachBackoff(pane)
  attachWebgl(pane)
}

export function rebuildAttachedWebgl(pane: ManagedPaneInternal): void {
  if (!pane.webglAddon || pane.webglDisabledAfterContextLoss) {
    return
  }
  if (pane.webglAttachmentDeferred) {
    pane.webglRebuildDeferred = true
    return
  }
  pane.webglRebuildDeferred = false
  if (recoverLostPaneWebglContext(pane)) {
    return
  }
  disposeWebgl(pane)
  reattachDetachedWebgl(pane)
}

/** Detaches every renderer and returns the reattach step, so no pane can keep a shared atlas alive. */
export function detachPanesWebglForRebuild(panes: Iterable<ManagedPaneInternal>): () => void {
  const reattach: ManagedPaneInternal[] = []
  for (const pane of panes) {
    if (!pane.webglAddon || pane.webglDisabledAfterContextLoss) {
      continue
    }
    if (recoverLostPaneWebglContext(pane)) {
      continue
    }
    disposeWebgl(pane)
    // Retained hidden panes must drop their atlas too; resume reattaches them.
    if (!pane.webglAttachmentDeferred) {
      reattach.push(pane)
    }
  }
  return () => reattach.forEach(reattachDetachedWebgl)
}
