import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ProviderRateLimits } from '../../../../../shared/rate-limit-types'
import { createTerminalUsageLimitMonitor, detectTerminalUsageLimit } from './terminal-usage-limit'

// Claude Code #103591 and Codex #43892 reproduce these notices in the terminal.
const CLAUDE_NOTICE = "You've hit your session limit · resets 3:50am (Europe/Madrid)"
const CODEX_NOTICE = "ERROR: You've hit your usage limit. Please try again at 7:58 PM."
const NOW = Date.UTC(2026, 11, 8, 1)
const CODEX_WINDOWS: ProviderRateLimits = {
  provider: 'codex',
  session: {
    usedPercent: 100,
    windowMinutes: 300,
    resetsAt: NOW + 120_000,
    resetDescription: null
  },
  weekly: {
    usedPercent: 60,
    windowMinutes: 10080,
    resetsAt: NOW + 3600_000,
    resetDescription: null
  },
  status: 'ok',
  updatedAt: NOW,
  error: null
}

afterEach(() => {
  vi.useRealTimers()
})

describe('terminal usage pause', () => {
  it('reads Claude’s timezone from styled terminal output and falls back to exhausted Codex usage windows', () => {
    const claude = detectTerminalUsageLimit(
      'claude',
      `\x1b[17;1H\x1b[31m⎿ ${CLAUDE_NOTICE}\x1b[0m`,
      null,
      NOW,
      false
    )
    expect(claude?.resetsAt).toBe(Date.UTC(2026, 11, 8, 2, 50))
    expect(
      detectTerminalUsageLimit('codex', CODEX_NOTICE, CODEX_WINDOWS, NOW, false)?.resetsAt
    ).toBe(NOW + 120_000)
    const bothExhausted = {
      ...CODEX_WINDOWS,
      weekly: {
        usedPercent: 100,
        windowMinutes: 10080,
        resetsAt: NOW + 3_600_000,
        resetDescription: null
      }
    }
    expect(
      detectTerminalUsageLimit('codex', CODEX_NOTICE, bothExhausted, NOW, false)?.resetsAt
    ).toBe(NOW + 3_600_000)
    expect(detectTerminalUsageLimit('codex', CODEX_NOTICE, null, NOW, false)?.resetsAt).toBeNull()
    expect(
      detectTerminalUsageLimit('claude', 'You are approaching your session limit.', null, NOW, true)
    ).toBeNull()
  })

  it('continues once one minute after reset even when the notice is chunked and redrawn', () => {
    vi.useFakeTimers({ now: NOW })
    const publish = vi.fn()
    const resume = vi.fn()
    const monitor = createTerminalUsageLimitMonitor({ publish, resume })
    monitor.observe('codex', CODEX_NOTICE.slice(0, 18), CODEX_WINDOWS, false)
    expect(publish).not.toHaveBeenCalled()
    monitor.observe('codex', CODEX_NOTICE.slice(18), CODEX_WINDOWS, false)
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ resetsAt: NOW + 120_000 }))
    vi.advanceTimersByTime(179_999)
    expect(resume).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(resume).toHaveBeenCalledTimes(1)
    expect(publish).toHaveBeenLastCalledWith(null)
    monitor.observe('codex', CODEX_NOTICE, CODEX_WINDOWS, false)
    vi.advanceTimersByTime(600_000)
    expect(resume).toHaveBeenCalledTimes(1)
  })

  it('cancels the retry after terminal input and ignores redraws of that limit', () => {
    vi.useFakeTimers({ now: NOW })
    const publish = vi.fn()
    const resume = vi.fn()
    const monitor = createTerminalUsageLimitMonitor({ publish, resume })
    monitor.observe('codex', CODEX_NOTICE, CODEX_WINDOWS, false)
    vi.advanceTimersByTime(30_000)
    monitor.cancel()
    monitor.observe('codex', CODEX_NOTICE, CODEX_WINDOWS, false)
    vi.advanceTimersByTime(180_000)
    expect(resume).not.toHaveBeenCalled()
    expect(publish).toHaveBeenLastCalledWith(null)
  })
})
