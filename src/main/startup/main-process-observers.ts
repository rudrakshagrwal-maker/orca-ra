import { preserveGlobalAgentConfiguration } from '../../shared/fork-background-policy'
import { app } from 'electron'
import { join } from 'node:path'
import { AgentAwakeService } from '../power/agent-awake-service'
import { structuredSessionIdFromNotificationPane } from '../../shared/structured-session-notification-pane'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { normalizeComputerAwakeMode } from '../../shared/computer-awake-mode'
import { registerSystemResumeBroadcast } from '../power/system-resume-broadcast'
import { agentHookServer } from '../agent-hooks/server/agent-hook-server'
import { installHookStatusSessionTabsRepublish } from '../agent-hooks/runtime/hook-status-session-tabs-republish'
import { track } from '../telemetry/client'
import { setCodexTrustGrantTelemetry } from '../codex/trust/grants/codex-trust-grant-telemetry'
import { initObservability } from '../observability/index'
import { recordDurableCrashBreadcrumb } from '../crash-reporting/breadcrumbs/durable-crash-breadcrumb'
import { reportPreviousHangDetection } from '../hang-watchdog/previous-hang-detection'
import { getCanonicalUserDataPath } from '../persistence/loading-store/user-data-path'
import { recoverPendingSkillTransactions } from '../skills/transaction-state/skill-transaction-startup-recovery'
import { StatsCollector } from '../stats/collector'
import { feedAgentSessionStats } from '../stats/agent-session-stats-feed'
import { installRepoMaintenanceIdleGate } from '../workspaces/catalog/repo-maintenance-idle-gate'
import { mainProcessState as state } from './main-process-state'

export function initializeMainProcessObservers(): void {
  const store = state.store
  if (!store) {
    throw new Error('Store must be initialized before observers')
  }
  state.unsubscribeSystemResumeBroadcast = registerSystemResumeBroadcast()
  // RA: desktop presence is never reported.
  state.agentAwakeService = new AgentAwakeService({
    isLiveTurnWorking: ({ paneKey, receivedAt }) => {
      const sessionId = structuredSessionIdFromNotificationPane(paneKey)
      if (sessionId) {
        const summary = getStructuredAgentSessionHost()?.readStatusSummary(sessionId)
        return (
          summary?.hostExecutionOwned === true &&
          summary.hostExecutionPhase === 'ready' &&
          summary.status === 'working'
        )
      }
      return state.runtime?.isTerminalTurnWorkingForAwake(paneKey, receivedAt) ?? false
    }
  })
  state.agentAwakeService.setMode(
    normalizeComputerAwakeMode(
      store.getSettings().computerAwakeMode,
      store.getSettings().keepComputerAwakeWhileAgentsRun
    )
  )
  // Only live observations from this runtime may keep the machine awake.
  state.agentAwakeService.setStatuses([])
  state.uninstallRepoMaintenanceIdleGate = installRepoMaintenanceIdleGate({
    isQuitting: () => state.isQuitting,
    getWorkingAgentCount: () => state.agentAwakeService?.getWorkingAgentCount() ?? 0
  })
  const unsubscribeStatusChanges = agentHookServer.subscribeStatusChanges((statuses) => {
    state.agentAwakeService?.setStatuses(statuses)
  })
  const unsubscribeStatusFreshness = agentHookServer.subscribeStatusFreshness((status) => {
    state.agentAwakeService?.observeStatusFreshness(status)
  })
  const uninstallHookStatusRepublish = installHookStatusSessionTabsRepublish(
    agentHookServer,
    () => state.runtime
  )
  state.unsubscribeAgentAwakeStatusChanges = () => {
    unsubscribeStatusChanges()
    unsubscribeStatusFreshness()
    uninstallHookStatusRepublish()
  }
  // RA: no telemetry SDK initialization or delayed uploader.
  const profileStateStartup = state.profileStateStartup
  if (profileStateStartup) {
    track('profile_state_authority_selected', {
      backend: profileStateStartup.backend,
      classification: profileStateStartup.classification,
      authority_mode: 'sqlite-established',
      runtime: profileStateStartup.runtime,
      migrated: profileStateStartup.migrated
    })
  }
  // Inject tracking because plain-Node CLI imports cannot load the telemetry client.
  setCodexTrustGrantTelemetry(({ outcome, hostKind, lane, reason, errorClass, verifyClass }) => {
    track('codex_trust_grant', {
      outcome,
      host_kind: hostKind,
      lane,
      ...(reason !== undefined ? { fallback_reason: reason } : {}),
      ...(errorClass !== undefined ? { error_class: errorClass } : {}),
      ...(verifyClass !== undefined ? { verify_class: verifyClass } : {})
    })
  })
  // Initialize the independent error-tracking sink before any IPC/runtime span; it enforces diagnostics/privacy gates internally.
  initObservability()
  recordDurableCrashBreadcrumb('main_process_lifecycle_started', {
    packaged: app.isPackaged,
    platform: process.platform
  })
  state.hangDetection = reportPreviousHangDetection(getCanonicalUserDataPath())
  if (state.hangDetection) {
    track('main_thread_hang_detected', {
      unresponsive_ms: Math.round(state.hangDetection.unresponsiveMs),
      self_recovered: state.hangDetection.selfRecovered
    })
  }
  // RA: do not recover transactions into global agent skill directories.
  if (!preserveGlobalAgentConfiguration()) {
    state.skillTransactionRecovery = recoverPendingSkillTransactions(
      join(app.getPath('userData'), 'skill-installs')
    )
    void state.skillTransactionRecovery
      .then((report) => {
        const result = report as {
          scanned: number
          recovered: number
          failures: { code: string }[]
          truncated: boolean
        }
        if (result.scanned || result.failures.length || result.truncated) {
          console.info('[skills] startup transaction recovery:', {
            scanned: result.scanned,
            recovered: result.recovered,
            failures: result.failures.map((failure) => failure.code),
            truncated: result.truncated
          })
        }
      })
      .catch((error) => console.warn('[skills] startup transaction recovery failed:', error))
  }
  // RA: cohort classification is disabled.
  state.stats = new StatsCollector()
  feedAgentSessionStats(state.stats, agentHookServer)
  // RA: no agent usage stores are constructed.
}
