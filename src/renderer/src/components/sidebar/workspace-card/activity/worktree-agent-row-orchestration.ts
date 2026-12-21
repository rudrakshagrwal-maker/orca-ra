import { isSettledWorker } from '@/components/terminal/worker-tab-stop'
import type { DashboardAgentRow } from '@/components/dashboard/useDashboardData'
import type {
  TerminalTab,
  TerminalLayoutSnapshot
} from '../../../../../../shared/workspace-layout/terminal-tab-types'
import { parsePaneKey } from '../../../../../../shared/workspace-layout/stable-pane-id'
import { layoutContainsLeafId } from '../../../../../../shared/workspace-layout/terminal-pane-tree'
import type {
  AgentStatusEntry,
  AgentStatusOrchestrationContext
} from '../../../../../../shared/agent-status/contracts/agent-status-types'

import { orchestrationContextsEqual } from '@/store/slices/agent-status/agent-status-orchestration-context'

// The launch parent and title can arrive before either a dispatch or its first status.
export function unreportedWorkerRow(
  paneKey: string,
  orchestration: AgentStatusOrchestrationContext,
  tabs: ReadonlyMap<string, TerminalTab>,
  layouts?: Record<string, TerminalLayoutSnapshot | undefined>
): DashboardAgentRow | undefined {
  const worker =
    orchestration.dispatchId ||
    (orchestration.taskTitle && (orchestration.parentPaneKey || orchestration.parentTerminalHandle))
  const finished = !orchestration.workerResumed && isSettledWorker(orchestration.dispatchStatus)
  const pane = worker && parsePaneKey(paneKey)
  const tab = pane && tabs.get(pane.tabId)
  if (!pane || !tab) {
    return
  }
  const root = layouts?.[tab.id]?.root
  if (root && !layoutContainsLeafId(root, pane.leafId)) {
    return
  }
  return {
    paneKey,
    tab,
    agentType: tab.launchAgent ?? 'unknown',
    rowSource: 'live',
    state: finished ? 'done' : 'unverifiable',
    startedAt: tab.createdAt,
    entry: {
      paneKey,
      orchestration,
      state: finished ? 'done' : 'working',
      ...(!finished && { restoredUnconfirmed: true as const }),
      prompt: '',
      updatedAt: tab.createdAt,
      stateStartedAt: tab.createdAt,
      stateHistory: []
    }
  }
}

export function entryWithRuntimeOrchestration(
  entry: AgentStatusEntry,
  runtimeAgentOrchestrationByPaneKey: Record<string, AgentStatusOrchestrationContext> | undefined
): AgentStatusEntry {
  const runtimeOrchestration = runtimeAgentOrchestrationByPaneKey?.[entry.paneKey]
  const sameDispatch =
    entry.orchestration &&
    runtimeOrchestration &&
    // RA: launch ancestry/crowns have no dispatch and remain authoritative across turns.
    ((!runtimeOrchestration.taskId && !runtimeOrchestration.dispatchId) ||
      (entry.orchestration.taskId === runtimeOrchestration.taskId &&
        entry.orchestration.dispatchId === runtimeOrchestration.dispatchId))
  if (entry.orchestration && runtimeOrchestration && !sameDispatch) {
    return entry
  }
  const orchestration =
    sameDispatch && entry.orchestration && runtimeOrchestration
      ? { ...entry.orchestration, ...runtimeOrchestration }
      : (runtimeOrchestration ?? entry.orchestration)
  if (!orchestration || orchestration === entry.orchestration) {
    return entry
  }
  if (entry.orchestration && orchestrationContextsEqual(entry.orchestration, orchestration)) {
    return entry
  }
  // Reuse metadata only within the same dispatch so recycled terminals cannot inherit stale parents.
  return { ...entry, orchestration }
}
