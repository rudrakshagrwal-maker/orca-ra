import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import { useAppStore } from '@/store'
import { isPtyLocked, onDriverChange } from '@/lib/pane-manager/mobile-driver-state'
import { readLastTerminalInputAt } from '@/lib/terminal/input/terminal-input-activity-coalescing'
import { resolveAccountOwner } from '@/runtime/provider-accounts/ownership/wsl-host-account-owner'
import type { GlobalSettings } from '../../../../../shared/global-settings-types'
import type { RateLimitState } from '../../../../../shared/rate-limit-types'
import type { RuntimeClientTarget } from '../../../../../shared/runtime-client-target'
import { getPtyExecutionHost } from '../../../../../shared/terminal/pty/lifecycle/terminal-execution-host'
import { parsePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { holdTerminalPaneMount } from '../layout/split/terminal-pane-split-request-routing'
import type { ConnectPanePtySession } from '../pty-connection/connect-pane-pty-session'
import { isCodexPaneStale } from '../pty-connection/input/codex-pane-stale'
import { isPaneReplaying } from '../snapshots/replay-guard'
import { createTerminalUsageLimitMonitor, type UsageLimitedAgent } from './terminal-usage-limit'

const pauses = createStore<
  Record<string, { label: string; owner: symbol; cancelResume: () => void }>
>(() => ({}))
const usageSamples = new Map<string, RateLimitState>()
const onUsageSample = new Set<() => void>()
const resetClock = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
})

export function terminalUsageOwnerKey(
  target: RuntimeClientTarget,
  wslHostDistro: string | null,
  settings: GlobalSettings | null | undefined
): string {
  return JSON.stringify([
    target,
    wslHostDistro,
    settings?.activeClaudeManagedAccountId,
    settings?.activeClaudeManagedAccountIdsByRuntime,
    settings?.activeCodexManagedAccountId,
    settings?.activeCodexManagedAccountIdsByRuntime,
    settings?.localAccountRuntime,
    settings?.localAccountWslDistro,
    settings?.localWindowsRuntimeDefault
  ])
}

export function recordTerminalUsageSample(key: string, usage: RateLimitState | null): void {
  usageSamples.delete(key)
  if (usage) {
    if (usageSamples.size >= 16) {
      const oldest = usageSamples.keys().next().value
      if (oldest !== undefined) {
        usageSamples.delete(oldest)
      }
    }
    usageSamples.set(key, usage)
  }
  for (const refresh of onUsageSample) {
    refresh()
  }
}

export function useTerminalUsagePause(paneKey?: string): string | undefined {
  return useStore(pauses, (state) => (paneKey ? state[paneKey]?.label : undefined))
}

export function terminalUsageHandoff(paneKey: string): (() => void) | undefined {
  return pauses.getState()[paneKey]?.cancelResume
}

export function useTabUsagePause(tabId: string): string | undefined {
  return useStore(
    pauses,
    (state) => Object.entries(state).find(([key]) => parsePaneKey(key)?.tabId === tabId)?.[1].label
  )
}

function currentAgent(session: ConnectPanePtySession): UsageLimitedAgent | null {
  const state = useAppStore.getState()
  const foreground = state.paneForegroundAgentByPaneKey?.[session.cacheKey]
  const status = state.agentStatusByPaneKey?.[session.cacheKey]
  const agent = foreground?.shellForeground
    ? null
    : (foreground?.agent ?? (status?.restoredUnconfirmed ? null : status?.agentType))
  return agent === 'claude' ? 'claude' : agent === 'codex' ? 'codex' : null
}

export function bindTerminalUsagePause(session: ConnectPanePtySession, isCurrent: () => boolean) {
  const paneKey: string = session.cacheKey
  const owner = Symbol()
  let releaseMount: (() => void) | undefined
  let observed: { ptyId: string; agent: UsageLimitedAgent; ownerKey: string } | undefined
  let inputAtPause: number | undefined
  let mobileAtPause = false
  let pausedAt = 0
  let disposed = false
  const ownerKey = () => {
    const state = useAppStore.getState()
    const target: RuntimeClientTarget = session.runtimeEnvironmentId
      ? { kind: 'environment', environmentId: session.runtimeEnvironmentId }
      : { kind: 'local' }
    const owner = resolveAccountOwner(target, state.runtimeEnvironments ?? [])
    return terminalUsageOwnerKey(owner.target, owner.wslHostDistro, state.settings)
  }
  const monitor = createTerminalUsageLimitMonitor({
    publish(pause) {
      const hold = pause?.resetsAt
        ? holdTerminalPaneMount(session.deps.tabId, session.deps.worktreeId)
        : undefined
      releaseMount?.()
      releaseMount = hold
      const state = { ...pauses.getState() }
      if (pause) {
        if (state[paneKey]?.owner !== owner) {
          inputAtPause = readLastTerminalInputAt(
            useAppStore.getState().lastTerminalInputAtByPaneKey ?? {},
            paneKey
          )
          pausedAt = Date.now()
          mobileAtPause = Boolean(observed && isPtyLocked(observed.ptyId))
        }
        const cancelResume =
          state[paneKey]?.owner === owner
            ? state[paneKey].cancelResume
            : () => {
                if (isCurrent() && pauses.getState()[paneKey]?.cancelResume === cancelResume) {
                  monitor.cancel()
                }
              }
        state[paneKey] = {
          owner,
          label: pause.resetsAt ? `Paused till ${resetClock.format(pause.resetsAt)}` : 'Paused',
          cancelResume
        }
      } else if (state[paneKey]?.owner === owner) {
        delete state[paneKey]
      } else {
        return
      }
      pauses.setState(state, true)
    },
    resume() {
      const ptyId = session.transport.getPtyId()
      const state = useAppStore.getState()
      const status = state.agentStatusByPaneKey?.[paneKey]
      if (
        disposed ||
        !isCurrent() ||
        pauses.getState()[paneKey]?.owner !== owner ||
        !observed ||
        ptyId !== observed.ptyId ||
        currentAgent(session) !== observed.agent ||
        ownerKey() !== observed.ownerKey ||
        state.settings?.resumeAgentsAfterUsageLimits === false ||
        readLastTerminalInputAt(state.lastTerminalInputAtByPaneKey ?? {}, paneKey) !==
          inputAtPause ||
        (status?.state === 'working' && status.stateStartedAt > pausedAt) ||
        mobileAtPause ||
        isPtyLocked(ptyId) ||
        isPaneReplaying(session.deps.replayingPanesRef, session.pane.id) ||
        isCodexPaneStale({
          tabId: session.deps.tabId,
          worktreeId: session.deps.worktreeId,
          panePtyId: ptyId
        })
      ) {
        return
      }
      session.transport.sendInput('continue\r', 'orchestration')
    }
  })

  function observe(data: string): void {
    if (disposed || !isCurrent()) {
      return
    }
    const ptyId = session.transport.getPtyId()
    const agent = currentAgent(session)
    if (!ptyId || !agent || (observed && (observed.ptyId !== ptyId || observed.agent !== agent))) {
      monitor.cancel()
      observed = undefined
      return
    }
    const key = ownerKey()
    if (observed && key !== observed.ownerKey) {
      monitor.cancel()
    }
    observed = { ptyId, agent, ownerKey: key }
    const ptyHost = getPtyExecutionHost(ptyId)
    const local = ptyHost === null && !session.runtimeEnvironmentId && !session.worktreeConnectionId
    const usage =
      local || session.runtimeEnvironmentId ? (usageSamples.get(key)?.[agent] ?? null) : null
    monitor.observe(agent, data, usage, local)
  }

  const refresh = () => {
    if (observed) {
      observe('')
    }
  }
  onUsageSample.add(refresh)
  const stopDriverChanges = onDriverChange(({ ptyId, driver }) => {
    if (observed?.ptyId === ptyId && driver.kind === 'mobile') {
      monitor.cancel()
    }
  })
  return {
    observe,
    cancel: monitor.cancel,
    dispose() {
      disposed = true
      onUsageSample.delete(refresh)
      stopDriverChanges()
      monitor.cancel()
    }
  }
}
