import type { AppState } from '@/store/types'
import { readLastTerminalInputAt } from '@/lib/terminal/input/terminal-input-activity-coalescing'
import type { AgentStatusOrchestrationContext } from '../../../../../shared/agent-status/contracts/agent-status-types'
import { orchestrationFleetAttentionEqual } from '../../../../../shared/orchestration/fleet/orchestration-fleet-attention'

export function isSettledWorker(status: string | undefined): boolean {
  return status === 'completed' || status === 'failed' || status === 'circuit_broken'
}

// A user can reuse a finished terminal without creating another dispatch.
export function hasLaterPaneActivity(
  state: Partial<Pick<AppState, 'lastTerminalInputAtByPaneKey' | 'agentStatusByPaneKey'>>,
  key: string,
  completedAt = 0
): boolean {
  const input = readLastTerminalInputAt(state.lastTerminalInputAtByPaneKey ?? {}, key)
  const entry = state.agentStatusByPaneKey?.[key]
  return (
    (input !== undefined && input >= completedAt) ||
    (!!entry && entry.state !== 'done' && entry.updatedAt >= completedAt)
  )
}

export function orchestrationContextsEqual(
  a: AgentStatusOrchestrationContext,
  b: AgentStatusOrchestrationContext
): boolean {
  return (
    a.taskId === b.taskId &&
    a.dispatchId === b.dispatchId &&
    a.dispatchStatus === b.dispatchStatus &&
    a.dispatchCompletedAt === b.dispatchCompletedAt &&
    a.workerResumed === b.workerResumed &&
    a.taskTitle === b.taskTitle &&
    a.displayName === b.displayName &&
    a.parentTerminalHandle === b.parentTerminalHandle &&
    a.parentPaneKey === b.parentPaneKey &&
    // RA: title/crown-only publications must reach the sidebar.
    a.parentTitle === b.parentTitle &&
    a.hasLaunchedHelpers === b.hasLaunchedHelpers &&
    a.coordinatorHandle === b.coordinatorHandle &&
    a.orchestrationRunId === b.orchestrationRunId &&
    orchestrationFleetAttentionEqual(a.attention, b.attention)
  )
}

export function orchestrationMapsEqual(
  a: Record<string, AgentStatusOrchestrationContext>,
  b: Record<string, AgentStatusOrchestrationContext>
): boolean {
  const aKeys = Object.keys(a)
  const bKeys = Object.keys(b)
  if (aKeys.length !== bKeys.length) {
    return false
  }
  return aKeys.every((key) => b[key] !== undefined && orchestrationContextsEqual(a[key]!, b[key]!))
}

export function mergeCurrentOrchestrationContext(
  existing: AgentStatusOrchestrationContext | undefined,
  current: AgentStatusOrchestrationContext
): AgentStatusOrchestrationContext {
  if (!existing) {
    return current
  }
  const sameDispatch =
    existing.taskId === current.taskId && existing.dispatchId === current.dispatchId
  if (!sameDispatch) {
    return current
  }
  if (current.dispatchStatus !== undefined) {
    return orchestrationContextsEqual(existing, current) ? existing : current
  }
  const merged = { ...existing, ...current }
  return orchestrationContextsEqual(existing, merged) ? existing : merged
}
