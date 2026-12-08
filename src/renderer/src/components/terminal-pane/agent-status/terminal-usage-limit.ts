import { stripTerminalControl } from '../../../../../shared/terminal/protocol/escape/terminal-control-stripping'
import { usageLimitResetsAt } from '../../../../../shared/agent-session/failures/agent-session-usage-limit'
import type { ProviderRateLimits } from '../../../../../shared/rate-limit-types'

export type UsageLimitedAgent = 'claude' | 'codex'
type TerminalUsageLimit = { notice: string; resetsAt: number | null }

const CLAUDE_LIMIT = /^ *(?:[⎿│] *)?You['’]ve hit your (?:(session|5-hour|weekly|7-day) )?limit\b/im
const CODEX_LIMIT = /^ *(?:[│■] *)?(?:ERROR: *)?You['’]ve hit your usage limit\b/im
const RATE_LIMIT =
  /^ *(?:[⎿│■] *)?(?:API Error: *429 +|Error: *)?Rate limit (?:reached|exceeded)\b/im
const CURSOR_LINE_START = new RegExp(`${String.fromCharCode(27)}\\[\\d+;1[Hf]`, 'g')
const RESET_CLOCK =
  /(?:resets|try again at)\s+(?:([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?,?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b\s*(?:\(([^)]+)\))?/i
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MINUTE_MS = 60_000
const DAY_MS = 24 * 60 * MINUTE_MS

function clockReset(
  match: RegExpExecArray | null,
  now: number,
  localClock: boolean
): number | null {
  if (!match) {
    return null
  }
  const [, month, day, year, hour, minute = '0', meridiem, zone] = match
  if ((!zone && !localClock) || Number(hour) < 1 || Number(hour) > 12 || Number(minute) > 59) {
    return null
  }
  try {
    const civil = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23'
    })
    const atCivilTime = (epoch: number) => {
      const parts = Object.fromEntries(
        civil.formatToParts(epoch).map(({ type, value }) => [type, Number(value)])
      )
      return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute)
    }
    const today = new Date(atCivilTime(now))
    const monthIndex = month ? MONTHS.indexOf(month.slice(0, 3).toLowerCase()) : today.getUTCMonth()
    if (monthIndex < 0) {
      return null
    }
    const civilReset = Date.UTC(
      year ? Number(year) : today.getUTCFullYear(),
      monthIndex,
      day ? Number(day) : today.getUTCDate(),
      (Number(hour) % 12) + (meridiem.toLowerCase() === 'pm' ? 12 : 0),
      Number(minute)
    )
    const toEpoch = (time: number) => {
      const candidate = time + (time - atCivilTime(time))
      // Around a clock change, take the later interpretation if the offsets disagree.
      return Math.max(candidate, candidate + (time - atCivilTime(candidate)))
    }
    const candidate = toEpoch(civilReset)
    return !month && candidate + MINUTE_MS <= now ? toEpoch(civilReset + DAY_MS) : candidate
  } catch {
    return null
  }
}

export function detectTerminalUsageLimit(
  agent: UsageLimitedAgent,
  output: string,
  usage: ProviderRateLimits | null,
  now: number,
  localClock: boolean
): TerminalUsageLimit | null {
  const text = stripTerminalControl(output.replace(CURSOR_LINE_START, '\n')).replace(/\r/g, '\n')
  const match =
    (agent === 'claude' ? CLAUDE_LIMIT : CODEX_LIMIT).exec(text) ?? RATE_LIMIT.exec(text)
  if (!match) {
    return null
  }
  const window = agent === 'claude' ? match[1]?.toLowerCase() : undefined
  const resetClock = RESET_CLOCK.exec(text.slice(match.index, match.index + 500))
  const clock = clockReset(resetClock, now, localClock)
  const windows = usage?.status === 'ok' ? [usage.session, usage.weekly] : []
  const namedWindow =
    window && (window === 'session' || window === '5-hour' ? windows[0] : windows[1])
  const resetsAt = Math.max(
    clock ?? 0,
    namedWindow ? (namedWindow.resetsAt ?? 0) : 0,
    ...windows.map((period) => (period && period.usedPercent >= 100 ? (period.resetsAt ?? 0) : 0))
  )
  const knownReset = usageLimitResetsAt(resetsAt, now)
  return {
    notice: `${agent}:${window ?? ''}:${resetClock?.[0].trim().toLowerCase().replace(/\s+/g, ' ') ?? ''}`,
    resetsAt: knownReset && knownReset + MINUTE_MS > now ? knownReset : null
  }
}

export function createTerminalUsageLimitMonitor({
  publish,
  resume
}: {
  publish: (pause: TerminalUsageLimit | null) => void
  resume: () => void
}) {
  let output = ''
  let agent: UsageLimitedAgent | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let last: TerminalUsageLimit | null = null
  let paused = false
  let cancelledUntil = 0

  function clear(): void {
    clearTimeout(timer)
    if (paused) {
      paused = false
      publish(null)
    }
  }

  return {
    observe(
      nextAgent: UsageLimitedAgent,
      data: string,
      usage: ProviderRateLimits | null,
      localClock: boolean
    ) {
      if (nextAgent !== agent) {
        agent = nextAgent
        output = ''
        last = null
        cancelledUntil = 0
        clear()
      }
      const now = Date.now()
      if (now < cancelledUntil) {
        return
      }
      output = (output + data).slice(-4096)
      const next = detectTerminalUsageLimit(agent, output, usage, now, localClock)
      if (
        !next ||
        (last?.notice === next.notice &&
          (!paused || next.resetsAt === null || last.resetsAt === next.resetsAt))
      ) {
        return
      }
      last = next
      paused = true
      clearTimeout(timer)
      publish(next)
      if (next.resetsAt !== null) {
        const due = next.resetsAt + MINUTE_MS
        const wake = (): void => {
          const delay = due - Date.now()
          if (delay > 0) {
            timer = setTimeout(wake, Math.min(delay, 2_147_483_647))
          } else {
            output = ''
            try {
              resume()
            } finally {
              clear()
            }
          }
        }
        wake()
      }
    },
    cancel() {
      if (paused) {
        cancelledUntil = (last?.resetsAt ?? Date.now()) + MINUTE_MS
      }
      output = ''
      clear()
    }
  }
}
