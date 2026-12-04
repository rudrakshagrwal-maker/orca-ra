import { afterEach, expect, it, vi } from 'vitest'
import { AgentAwakeStatusLease, type AgentAwakeStatus } from './agent-awake-status-lease'

afterEach(() => vi.useRealTimers())

it('keeps only verified quiet turns awake and releases them when input is needed or they exit', () => {
  vi.useFakeTimers()
  const workingPanes = new Set(['terminal-pane', 'native-session'])
  const statuses: AgentAwakeStatus[] = ['terminal-pane', 'native-session', 'stale-pane'].map(
    (paneKey) => ({
      paneKey,
      state: 'working',
      receivedAt: Date.now(),
      observedInCurrentRuntime: true
    })
  )
  const lease = new AgentAwakeStatusLease(Date.now, () => {}, ({ paneKey }) =>
    workingPanes.has(paneKey)
  )
  try {
    lease.replace(statuses)
    expect(lease.countEligible()).toBe(3)

    vi.advanceTimersByTime(2 * 60 * 60 * 1000 + 1)
    expect(lease.countEligible()).toBe(2)

    lease.replace(
      statuses.map((status) =>
        status.paneKey === 'terminal-pane' ? { ...status, state: 'waiting' } : { ...status }
      )
    )
    expect(lease.countEligible()).toBe(1)

    workingPanes.delete('native-session')
    vi.advanceTimersByTime(2 * 60 * 1000)
    expect(lease.countEligible()).toBe(0)
  } finally {
    lease.dispose()
  }
})
