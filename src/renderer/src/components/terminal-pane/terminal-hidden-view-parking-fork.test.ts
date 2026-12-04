import { describe, expect, it } from 'vitest'
import {
  selectColdParkedTerminalTabs,
  selectColdParkedTerminalWorktrees
} from './parking/retention/terminal-hidden-view-parking'

describe('fork hidden terminal budget', () => {
  it.each([29_999, 30_000])('rechecks default parking after %i ms hidden', (nowMs) => {
    const hidden = { isVisible: false, hasActivityTerminalPortal: false, hiddenSinceMs: 0 }
    const terminalTab = { ...hidden, id: 'tab-1', ptyId: 'wt-1@@session-1' }
    const inputs = { pendingStartupByTabId: {}, parkingEnabled: true, nowMs }
    const parked = nowMs === 30_000
    expect(
      selectColdParkedTerminalTabs({ ...inputs, worktreeId: 'wt-1', terminalTabs: [terminalTab] })
    ).toEqual(new Set(parked ? ['tab-1'] : []))
    expect(
      selectColdParkedTerminalWorktrees({
        ...inputs,
        worktrees: [
          {
            ...hidden,
            worktreeId: 'wt-1',
            terminalTabs: [terminalTab],
            shouldMeasureHiddenWorktree: false
          }
        ]
      })
    ).toEqual(new Set(parked ? ['wt-1'] : []))
  })
})
