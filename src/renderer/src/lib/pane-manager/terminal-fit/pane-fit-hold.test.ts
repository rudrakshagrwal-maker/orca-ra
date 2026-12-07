// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import type { ManagedPane } from '../pane-manager-types'
import { safeFit } from './pane-fit'
import { holdPaneFits, holdPaneFitsUntilWidthTransitionEnds } from './pane-fit-hold'

it.each(['transitionend', 'timeout'])('fits the final grid once after %s', (completion) => {
  vi.useFakeTimers()
  const column = document.createElement('div')
  const root = document.createElement('div')
  const container = document.createElement('div')
  container.getBoundingClientRect = () => new DOMRect(0, 0, 800, 400)
  document.body.append(column, root)
  root.append(container)

  const terminal = { cols: 80, rows: 24 }
  let availableCols = 80
  const fit = vi.fn(() => {
    terminal.cols = availableCols
  })
  const pane = {
    container,
    terminal,
    fitAddon: { fit, proposeDimensions: () => ({ cols: availableCols, rows: 24 }) }
  } as unknown as ManagedPane
  const settled = vi.fn()
  const stopWaiting = holdPaneFitsUntilWidthTransitionEnds(column, root, settled)
  const endSplitDrag = holdPaneFits(container)

  try {
    availableCols = 90
    expect(safeFit(pane)).toBe(false)
    endSplitDrag()
    availableCols = 100
    expect(safeFit(pane)).toBe(false)
    vi.advanceTimersByTime(259)
    expect(terminal.cols).toBe(80)
    expect(fit).not.toHaveBeenCalled()

    if (completion === 'transitionend') {
      const transitionEnd = (target: HTMLElement, propertyName: string): void => {
        target.dispatchEvent(
          Object.assign(new Event('transitionend', { bubbles: true }), { propertyName })
        )
      }
      const child = column.appendChild(document.createElement('div'))
      transitionEnd(child, 'width')
      transitionEnd(column, 'opacity')
      expect(terminal.cols).toBe(80)
      transitionEnd(column, 'width')
    } else {
      vi.advanceTimersByTime(1)
    }

    expect(terminal.cols).toBe(100)
    expect(safeFit(pane)).toBe(true)
    vi.advanceTimersByTime(260)
    expect(fit).toHaveBeenCalledTimes(1)
    expect(settled).toHaveBeenCalledTimes(1)
  } finally {
    endSplitDrag()
    stopWaiting()
    root.remove()
    column.remove()
    vi.useRealTimers()
  }
})
