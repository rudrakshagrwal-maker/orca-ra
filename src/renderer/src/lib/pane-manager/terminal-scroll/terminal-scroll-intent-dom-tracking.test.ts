// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { getTerminalScrollIntentKind } from './terminal-scroll-intent'
import { attachTerminalScrollIntentTracking } from './terminal-scroll-intent-dom-tracking'

it('keeps the latest wheel gesture pinned until the viewport settles', () => {
  vi.useFakeTimers()
  const host = document.createElement('div')
  const viewport = { baseY: 10, viewportY: 10 }
  const terminal = { buffer: { active: viewport } }
  const tracking = attachTerminalScrollIntentTracking(terminal, host)
  const wheel = () => host.dispatchEvent(new WheelEvent('wheel', { deltaY: -1 }))
  try {
    wheel()
    vi.advanceTimersByTime(40)
    wheel()
    vi.advanceTimersByTime(45)
    expect(getTerminalScrollIntentKind(terminal)).toBe('pinnedViewport')

    vi.advanceTimersByTime(36)
    expect(getTerminalScrollIntentKind(terminal)).toBe('followOutput')

    wheel()
    viewport.viewportY = 7
    vi.advanceTimersByTime(100)
    expect(getTerminalScrollIntentKind(terminal)).toBe('pinnedViewport')
  } finally {
    tracking.dispose()
    vi.useRealTimers()
  }
})
