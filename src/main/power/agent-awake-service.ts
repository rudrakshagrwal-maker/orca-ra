import { powerMonitor, powerSaveBlocker } from 'electron'
import {
  normalizeComputerAwakeMode,
  type ComputerAwakeMode,
  type ComputerAwakeStatus
} from '../../shared/computer-awake-mode'
import { LinuxLidSleepAssertion } from './linux-lid-sleep-assertion'
import { MacosSystemSleepAssertion } from './macos-system-sleep-assertion'
import { WindowsPowerRequestAssertion, windowsFallbackBlockerType } from './windows-power-request'
import { AgentAwakeStatusLease, type AgentAwakeStatus } from './agent-awake-status-lease'

type PowerSaveBlocker = {
  start: (type: 'prevent-app-suspension' | 'prevent-display-sleep') => number
  stop: (id: number) => void
  isStarted: (id: number) => boolean
}

type PlatformAwakeAssertion = {
  start: (reason: string) => boolean | void
  stop: (reason: string) => void
  dispose: () => void
}

type PowerMonitorEventSource = {
  on: (event: 'resume', listener: () => void) => void
  off: (event: 'resume', listener: () => void) => void
}

type Logger = Pick<Console, 'debug' | 'warn'>

type AgentAwakeServiceOptions = {
  blocker?: PowerSaveBlocker
  linuxAssertion?: PlatformAwakeAssertion
  logger?: Logger
  isLiveTurnWorking?: (status: AgentAwakeStatus) => boolean
  macosAssertion?: PlatformAwakeAssertion
  windowsAssertion?: PlatformAwakeAssertion
  now?: () => number
  platform?: NodeJS.Platform
  powerMonitor?: PowerMonitorEventSource | null
}

export class AgentAwakeService {
  private mode: ComputerAwakeMode = 'off'
  private blockerId: number | null = null
  private readonly statusListeners = new Set<(status: ComputerAwakeStatus) => void>()
  private lastPublishedStatus: ComputerAwakeStatus | null = null
  private readonly blocker: PowerSaveBlocker
  private readonly linuxAssertion: PlatformAwakeAssertion
  private readonly logger: Logger
  private readonly macosAssertion: PlatformAwakeAssertion
  private readonly windowsAssertion: PlatformAwakeAssertion
  private readonly platform: NodeJS.Platform
  private readonly now: () => number
  private readonly statusLease: AgentAwakeStatusLease
  private readonly unsubscribeResume: (() => void) | null

  constructor(options: AgentAwakeServiceOptions = {}) {
    this.blocker = options.blocker ?? powerSaveBlocker
    this.logger = options.logger ?? console
    this.now = options.now ?? Date.now
    this.statusLease = new AgentAwakeStatusLease(
      this.now,
      () => this.refresh('stale-expiry'),
      options.isLiveTurnWorking
    )
    // Preventing Windows lid sleep requires changing the user’s global power plan.
    this.linuxAssertion =
      options.linuxAssertion ??
      new LinuxLidSleepAssertion({
        logger: this.logger,
        now: this.now,
        onUnexpectedFailure: (reason) => this.refresh(reason)
      })
    this.macosAssertion =
      options.macosAssertion ??
      new MacosSystemSleepAssertion({
        logger: this.logger,
        now: this.now,
        onUnexpectedFailure: (reason) => this.refresh(reason)
      })
    this.platform = options.platform ?? process.platform
    this.windowsAssertion =
      options.windowsAssertion ??
      new WindowsPowerRequestAssertion({
        logger: this.logger,
        platform: this.platform,
        onUnexpectedFailure: (reason) => this.refresh(reason)
      })
    const resumeSource = options.powerMonitor === undefined ? powerMonitor : options.powerMonitor
    if (resumeSource) {
      const onResume = () => this.refresh('power-resume')
      resumeSource.on('resume', onResume)
      this.unsubscribeResume = () => resumeSource.off('resume', onResume)
    } else {
      this.unsubscribeResume = null
    }
  }

  setEnabled(enabled: boolean): void {
    this.setMode(enabled ? 'auto' : 'off')
  }

  setMode(mode: ComputerAwakeMode): void {
    const normalized = normalizeComputerAwakeMode(mode)
    if (this.mode === normalized) {
      return
    }
    this.mode = normalized
    this.refresh('settings-change')
  }

  setStatuses(statuses: AgentAwakeStatus[]): void {
    this.statusLease.replace(statuses)
    this.refresh('status-change')
  }

  /** Renew one accepted observation without rescanning every active agent. */
  observeStatusFreshness(status: AgentAwakeStatus): void {
    if (this.statusLease.renew(status)) {
      this.refresh('status-freshness')
    }
  }

  getStatus(): ComputerAwakeStatus {
    return this.lastPublishedStatus ?? { mode: this.mode, active: false, workingAgentCount: 0 }
  }

  /** Agents this runtime has seen working recently, independent of the awake setting. */
  getWorkingAgentCount(): number {
    return this.getEligibleRunningStatusCount()
  }

  subscribe(listener: (status: ComputerAwakeStatus) => void): () => void {
    this.statusListeners.add(listener)
    return () => this.statusListeners.delete(listener)
  }

  dispose(): void {
    this.statusLease.dispose()
    this.unsubscribeResume?.()
    this.stopBlocker('dispose')
    this.windowsAssertion.dispose()
    this.macosAssertion.dispose()
    this.linuxAssertion.dispose()
  }

  private refresh(reason: string): void {
    const runningStatusCount = this.getEligibleRunningStatusCount()
    this.applyAwakeDecision(reason, runningStatusCount)
  }

  private applyAwakeDecision(reason: string, runningStatusCount: number): void {
    const shouldBlock = this.mode === 'on' || (this.mode === 'auto' && runningStatusCount > 0)
    let active = false
    if (shouldBlock) {
      const nativeHeld =
        (this.platform === 'win32' &&
          this.runAssertion(this.windowsAssertion, 'start', 'Windows power', reason)) ||
        (this.platform === 'darwin' &&
          this.runAssertion(this.macosAssertion, 'start', 'macOS system', reason))
      if (nativeHeld) {
        this.stopBlocker('native-assertion-active', runningStatusCount)
      }
      active = nativeHeld || this.startBlocker(reason, runningStatusCount)
      if (this.platform === 'linux') {
        this.runAssertion(this.linuxAssertion, 'start', 'Linux lid', reason)
      }
    } else {
      this.stopBlocker(reason, runningStatusCount)
      this.runAssertion(this.windowsAssertion, 'stop', 'Windows power', reason)
      this.runAssertion(this.macosAssertion, 'stop', 'macOS system', reason)
      this.runAssertion(this.linuxAssertion, 'stop', 'Linux lid', reason)
    }
    this.publishStatus({ mode: this.mode, active, workingAgentCount: runningStatusCount })
  }

  private publishStatus(status: ComputerAwakeStatus): void {
    if (
      this.lastPublishedStatus?.mode === status.mode &&
      this.lastPublishedStatus.active === status.active &&
      this.lastPublishedStatus.workingAgentCount === status.workingAgentCount
    ) {
      return
    }
    this.lastPublishedStatus = status
    for (const listener of this.statusListeners) {
      listener(status)
    }
  }

  private getEligibleRunningStatusCount(): number {
    return this.statusLease.countEligible()
  }

  private startBlocker(reason: string, runningStatusCount: number): boolean {
    if (this.reconcileBlocker('start-reconcile')) {
      return true
    }
    try {
      const id = this.blocker.start(
        this.platform === 'win32' ? windowsFallbackBlockerType() : 'prevent-display-sleep'
      )
      this.blockerId = id
      return this.reconcileBlocker('post-start')
    } catch (err) {
      this.logger.warn('[agent-awake] failed to start blocker', {
        reason,
        mode: this.mode,
        runningStatusCount,
        error: err
      })
      return false
    }
  }

  private runAssertion(
    assertion: PlatformAwakeAssertion,
    action: 'start' | 'stop',
    label: string,
    reason: string
  ): boolean {
    try {
      return assertion[action](reason) !== false
    } catch (err) {
      this.logger.warn(`[agent-awake] failed to ${action} ${label} sleep assertion`, {
        reason,
        mode: this.mode,
        error: err
      })
      return false
    }
  }

  private stopBlocker(reason: string, runningStatusCount = 0): void {
    if (this.blockerId === null) {
      return
    }
    const id = this.blockerId
    try {
      this.blocker.stop(id)
    } catch (err) {
      this.logger.warn('[agent-awake] failed to stop blocker', {
        reason,
        mode: this.mode,
        runningStatusCount,
        blockerId: id,
        error: err
      })
    }
    this.reconcileBlocker('post-stop')
  }

  private reconcileBlocker(reason: string): boolean {
    if (this.blockerId === null) {
      return false
    }
    const id = this.blockerId
    try {
      const isStarted = this.blocker.isStarted(id)
      if (!isStarted) {
        this.blockerId = null
      }
      return isStarted
    } catch (err) {
      this.logger.warn('[agent-awake] failed to reconcile blocker', {
        reason,
        blockerId: id,
        error: err
      })
      return true
    }
  }
}
