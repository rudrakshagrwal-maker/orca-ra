import type { ManagedPaneInternal } from '../pane-manager-types'
import { safeFit } from '../terminal-fit/pane-fit'
import { holdPaneFits } from '../terminal-fit/pane-fit-hold'

type Box = { x: number; y: number; width: number; height: number }
type SplitEdge = { vertical: boolean; first: boolean }
type PaneMotionChange = {
  enter?: SplitEdge & { pane: ManagedPaneInternal; divider: HTMLElement }
  exit?: SplitEdge & { pane: ManagedPaneInternal; dispose: () => void }
}

const activeMotions = new WeakMap<HTMLElement, () => void>()
const motionOptions = { duration: 220, easing: 'cubic-bezier(0.2, 0, 0, 1)', fill: 'both' } as const

export function finishPaneLayoutMotion(root: HTMLElement): void {
  activeMotions.get(root)?.()
}

function relativeBox(element: HTMLElement, origin: DOMRect): Box {
  const { left, top, width, height } = element.getBoundingClientRect()
  return { x: left - origin.left, y: top - origin.top, width, height }
}

function collapseBox(box: Box, { vertical, first }: SplitEdge): Box {
  return vertical
    ? { ...box, x: box.x + (first ? 0 : box.width), width: 0 }
    : { ...box, y: box.y + (first ? 0 : box.height), height: 0 }
}

function flipFrame(box: Box, base: Box): Keyframe {
  return {
    translate: `${box.x - base.x}px ${box.y - base.y}px`,
    '--pane-motion-scale-x': box.width / base.width,
    '--pane-motion-scale-y': box.height / base.height
  }
}

export function capturePaneLayoutMotion(
  root: HTMLElement,
  panes: Map<number, ManagedPaneInternal>,
  source?: HTMLElement
): ((change?: PaneMotionChange) => void) | undefined {
  const media = root.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)')
  const origin = root.getBoundingClientRect()
  if (media?.matches || typeof root.animate !== 'function' || !origin.width || !origin.height) {
    finishPaneLayoutMotion(root)
    return undefined
  }

  const sourceBox = source && relativeBox(source, origin)
  const boxes = new Map<HTMLElement, Box>()
  const terminalSizes = new Map<ManagedPaneInternal, { width: number; height: number }>()
  for (const pane of panes.values()) {
    boxes.set(pane.container, relativeBox(pane.container, origin))
    terminalSizes.set(pane, {
      width: pane.xtermContainer.offsetWidth,
      height: pane.xtermContainer.offsetHeight
    })
  }
  for (const divider of root.querySelectorAll<HTMLElement>('.pane-divider')) {
    boxes.set(divider, relativeBox(divider, origin))
  }
  // Transfer the fit hold before cancelling the previous move so a rapid split keeps the same grid.
  const releaseFits = holdPaneFits(root)
  finishPaneLayoutMotion(root)

  return ({ enter, exit } = {}) => {
    const animations: Animation[] = []
    const animatedElements: HTMLElement[] = []
    const restoreTerminalSizes: (() => void)[] = []
    const finalOrigin = root.getBoundingClientRect()
    const freezeTerminal = (pane: ManagedPaneInternal): void => {
      const size = terminalSizes.get(pane)
      if (size?.width && size.height) {
        const style = pane.xtermContainer.style
        const { width, height } = style
        style.width = `${size.width}px`
        style.height = `${size.height}px`
        restoreTerminalSizes.push(() => {
          style.width = width
          style.height = height
        })
      }
    }
    const animateBox = (
      element: HTMLElement,
      base: Box,
      from: Box,
      to: Box,
      kind: 'resize' | 'enter' | 'exit' = 'resize'
    ): boolean => {
      if (
        !base.width ||
        !base.height ||
        (from.x === to.x && from.y === to.y && from.width === to.width && from.height === to.height)
      ) {
        return false
      }
      element.dataset.paneLayoutMotion = kind
      animatedElements.push(element)
      animations.push(element.animate([flipFrame(from, base), flipFrame(to, base)], motionOptions))
      if (kind !== 'resize') {
        animations.push(
          element.animate(
            [
              { '--pane-motion-content-opacity': 0 },
              { '--pane-motion-content-opacity': 0, offset: 0.78 },
              { '--pane-motion-content-opacity': 1 }
            ],
            {
              duration: motionOptions.duration,
              fill: 'both',
              direction: kind === 'exit' ? 'reverse' : 'normal'
            }
          )
        )
      }
      return true
    }

    for (const pane of panes.values()) {
      const element = pane.container
      const to = relativeBox(element, finalOrigin)
      if (enter?.pane === pane && sourceBox) {
        freezeTerminal(pane)
        animateBox(element, to, collapseBox(sourceBox, enter), to, 'enter')
        safeFit(pane)
      } else {
        const from = boxes.get(element)
        if (from?.width && from.height && animateBox(element, to, from, to)) {
          freezeTerminal(pane)
          safeFit(pane)
        }
      }
    }
    for (const divider of root.querySelectorAll<HTMLElement>('.pane-divider')) {
      const to = relativeBox(divider, finalOrigin)
      const from =
        enter?.divider === divider && sourceBox ? collapseBox(sourceBox, enter) : boxes.get(divider)
      if (from) {
        animateBox(divider, to, from, to)
      }
    }

    let exitLayer: HTMLElement | undefined
    if (exit) {
      const element = exit.pane.container
      const from = boxes.get(element)
      if (from?.width && from.height) {
        // Keep the departing terminal paint outside the pane tree until the motion completes.
        exitLayer = root.ownerDocument.createElement('div')
        exitLayer.className = 'pane-motion-exit'
        exitLayer.inert = true
        delete element.dataset.paneId
        delete element.dataset.leafId
        Object.assign(element.style, {
          position: 'absolute',
          left: `${from.x}px`,
          top: `${from.y}px`,
          width: `${from.width}px`,
          height: `${from.height}px`
        })
        exitLayer.append(element)
        root.append(exitLayer)
        freezeTerminal(exit.pane)
        animateBox(element, from, from, collapseBox(from, exit), 'exit')
      }
    }

    const onMotionPreferenceChange = (): void => {
      if (media?.matches) {
        finishPaneLayoutMotion(root)
      }
    }
    const finish = (): void => {
      if (activeMotions.get(root) !== finish) {
        return
      }
      activeMotions.delete(root)
      media?.removeEventListener('change', onMotionPreferenceChange)
      for (const animation of animations) {
        animation.cancel()
      }
      for (const element of animatedElements) {
        delete element.dataset.paneLayoutMotion
      }
      for (const restoreSize of restoreTerminalSizes) {
        restoreSize()
      }
      exitLayer?.remove()
      try {
        exit?.dispose()
      } finally {
        releaseFits()
      }
    }
    activeMotions.set(root, finish)
    if (animations.length === 0) {
      finish()
    } else {
      media?.addEventListener('change', onMotionPreferenceChange)
      void Promise.all(animations.map((animation) => animation.finished)).then(finish, finish)
    }
  }
}
