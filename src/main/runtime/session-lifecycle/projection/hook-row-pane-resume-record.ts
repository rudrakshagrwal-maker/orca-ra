import {
  liveResumeRecord,
  statusRetainsResumableIdentity,
  type ResumeRecordTab
} from '../../../../shared/agent-session/lifecycle/agent-resume-record-from-status'
import type { SleepingAgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import type { AgentStatusIpcPayload } from '../../../../shared/agent-status/contracts/agent-status-ipc-payload'
import { isLocalHookConnectionId } from '../../../../shared/wsl-hook-relay-contract'
import { resumeStatusFromHookRow } from '../../terminal/stop/hook-status-resume-records'

/** A row this host's own pane wrote for this workspace; a relayed SSH row names another host's transcript. */
export function isPaneLocalHookRow(row: AgentStatusIpcPayload, worktreeId: string): boolean {
  return (
    isLocalHookConnectionId(row.connectionId ?? null) &&
    (!row.worktreeId || row.worktreeId === worktreeId)
  )
}

export function hookRowResumeObservedAt(row: AgentStatusIpcPayload): number {
  return row.evidenceObservedAt ?? row.receivedAt
}

/**
 * The resume record a pane's own hook rows imply after a restart. The execution host's hook
 * store can name a conversation newer than the layout's saved record.
 */
export function hookRowPaneResumeRecord(args: {
  rows: readonly AgentStatusIpcPayload[]
  worktreeId: string
  tab: ResumeRecordTab | undefined
}): SleepingAgentSessionRecord | null {
  const { worktreeId, tab } = args
  const row = args.rows
    .filter((candidate) => candidate.providerSession && isPaneLocalHookRow(candidate, worktreeId))
    .reduce<AgentStatusIpcPayload | null>(
      (latest, candidate) =>
        !latest || hookRowResumeObservedAt(candidate) > hookRowResumeObservedAt(latest)
          ? candidate
          : latest,
      null
    )
  if (!row || !tab) {
    return null
  }
  // An exited agent leaves only its resume identity, which is what a restore resumes.
  const observedAt = hookRowResumeObservedAt(row)
  const status = resumeStatusFromHookRow(
    { ...row, receivedAt: observedAt, providerSessionOnly: false },
    undefined
  )
  if (!status?.providerSession) {
    return null
  }
  return liveResumeRecord({
    entry: status,
    retainsResumableIdentity: statusRetainsResumableIdentity(status, status.providerSession),
    worktreeIdOf: () => worktreeId,
    tabOf: () => tab,
    capturedAt: status.updatedAt
  })
}
