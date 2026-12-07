const WIDTH_TRANSITION_FALLBACK_MS = 260
const fitHolds = new Set<readonly HTMLElement[]>()
const pendingFits = new Map<object, { pane: HTMLElement; run: () => void }>()

export function isPaneFitHeld(pane: HTMLElement): boolean {
  for (const roots of fitHolds) {
    if (roots.some((root) => root.contains(pane))) {
      return true
    }
  }
  return false
}

export function deferPaneFitIfHeld(pane: HTMLElement, key: object, run: () => void): boolean {
  if (!isPaneFitHeld(pane)) {
    return false
  }
  pendingFits.set(key, { pane, run })
  return true
}

export function holdPaneFits(...roots: HTMLElement[]): () => void {
  fitHolds.add(roots)
  return () => {
    if (!fitHolds.delete(roots)) {
      return
    }
    for (const [key, { pane, run }] of pendingFits) {
      if (!pane.isConnected) {
        pendingFits.delete(key)
      } else if (!isPaneFitHeld(pane)) {
        pendingFits.delete(key)
        run()
      }
    }
  }
}

export function holdPaneFitsUntilWidthTransitionEnds(
  column: HTMLElement,
  paneRoot: HTMLElement,
  onSettled: () => void
): () => void {
  const release = holdPaneFits(paneRoot)
  const onTransitionEnd = (event: TransitionEvent): void => {
    if (event.target === column && event.propertyName === 'width') {
      settle()
    }
  }
  const cleanup = (): void => {
    clearTimeout(fallback)
    column.removeEventListener('transitionend', onTransitionEnd)
    release()
  }
  const settle = (): void => {
    cleanup()
    onSettled()
  }
  const fallback = setTimeout(settle, WIDTH_TRANSITION_FALLBACK_MS)
  column.addEventListener('transitionend', onTransitionEnd)
  return cleanup
}
