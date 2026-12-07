import type { AgentStatusState } from '../../shared/agent-status/contracts/agent-status-types'

export const AGENT_AWAKE_STATUS_STALE_AFTER_MS = 2 * 60 * 60 * 1000
const VERIFIED_TURN_RECHECK_MS = 60_000

export type AgentAwakeStatus = {
  paneKey: string
  state: AgentStatusState
  receivedAt: number
  observedInCurrentRuntime: boolean
}

type LeasedStatus = {
  status: AgentAwakeStatus
  expiresAt: number | null
}

export class AgentAwakeStatusLease {
  private statuses = new Map<string, LeasedStatus>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private timerExpiresAt: number | null = null

  constructor(
    private readonly now: () => number,
    private readonly onExpiry: () => void,
    private readonly isLiveTurnWorking: (status: AgentAwakeStatus) => boolean = () => false
  ) {}

  replace(statuses: AgentAwakeStatus[]): void {
    const next = new Map<string, LeasedStatus>()
    for (const status of statuses) {
      const prior = this.statuses.get(status.paneKey)
      const expiresAt = this.initialExpiry(status)
      next.set(status.paneKey, {
        status,
        expiresAt:
          expiresAt !== null &&
          prior?.status.receivedAt === status.receivedAt &&
          prior.status.state === 'working' &&
          prior.status.observedInCurrentRuntime
            ? prior.expiresAt
            : expiresAt
      })
    }
    this.statuses = next
    this.scheduleNextExpiry()
  }

  /** Returns whether the renewal changed the number of wake-eligible agents. */
  renew(status: AgentAwakeStatus): boolean {
    const now = this.now()
    const previousExpiry = this.statuses.get(status.paneKey)?.expiresAt
    const expiresAt = this.initialExpiry(status)
    this.statuses.set(status.paneKey, { status, expiresAt })
    if (expiresAt !== null) {
      this.scheduleAt(Math.max(expiresAt, now + 1), now)
    }
    const wasEligible = previousExpiry != null && previousExpiry > now
    const isEligible = expiresAt !== null && expiresAt > now
    return wasEligible !== isEligible
  }

  countEligible(): number {
    const now = this.now()
    let count = 0
    for (const { expiresAt } of this.statuses.values()) {
      if (expiresAt !== null && expiresAt > now) {
        count += 1
      }
    }
    return count
  }

  dispose(): void {
    this.clearTimer()
  }

  private initialExpiry(status: AgentAwakeStatus): number | null {
    return status.observedInCurrentRuntime &&
      status.state === 'working' &&
      Number.isFinite(status.receivedAt)
      ? status.receivedAt + AGENT_AWAKE_STATUS_STALE_AFTER_MS + 1
      : null
  }

  private verifyExpiredTurns(): void {
    const now = this.now()
    for (const lease of this.statuses.values()) {
      if (lease.expiresAt !== null && lease.expiresAt <= now) {
        lease.expiresAt = this.isLiveTurnWorking(lease.status)
          ? now + VERIFIED_TURN_RECHECK_MS
          : null
      }
    }
  }

  private scheduleNextExpiry(): void {
    this.clearTimer()
    const now = this.now()
    let earliestExpiry: number | null = null
    for (const { expiresAt } of this.statuses.values()) {
      if (expiresAt === null) {
        continue
      }
      const nextCheckAt = Math.max(expiresAt, now + 1)
      earliestExpiry = earliestExpiry === null ? nextCheckAt : Math.min(earliestExpiry, nextCheckAt)
    }
    if (earliestExpiry !== null) {
      this.scheduleAt(earliestExpiry, now)
    }
  }

  private scheduleAt(expiry: number, now: number): void {
    if (
      expiry <= now ||
      (this.timer !== null && this.timerExpiresAt !== null && this.timerExpiresAt <= expiry)
    ) {
      return
    }
    this.clearTimer()
    this.timerExpiresAt = expiry
    this.timer = setTimeout(() => {
      this.timer = null
      this.timerExpiresAt = null
      this.verifyExpiredTurns()
      this.scheduleNextExpiry()
      this.onExpiry()
    }, expiry - now)
    if (typeof this.timer.unref === 'function') {
      this.timer.unref()
    }
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.timerExpiresAt = null
  }
}
