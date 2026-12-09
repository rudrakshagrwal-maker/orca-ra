import { OrcaRuntimeWithRefreshPtyWorktreeRecordsWithControllerInventory } from './pty-controller-inventory-refresh'
import type { RuntimePtyWorktreeRecord } from '../records/runtime-terminal-state-records'
import { setTimeout as delay } from 'node:timers/promises'
import type {
  IdleAgentSleepRequest,
  IdleAgentWakeTarget
} from '../../../../shared/runtime-terminal-contracts'
import { agentProviderSessionsEqual } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import { getAgentLaunchParents } from '../../runtime-agent-launch-parents'
import {
  hookRowResumeObservedAt,
  isPaneLocalHookRow
} from '../../session-lifecycle/projection/hook-row-pane-resume-record'

type IdleAgentSleep = IdleAgentSleepRequest & {
  ptyId: string
  incarnationId: RuntimePtyWorktreeRecord['incarnationId']
  resumeAfter: number
  handles: readonly string[]
  requestWake: (target: IdleAgentWakeTarget) => void
}

export abstract class OrcaRuntimeWithIdleAgentHibernation extends OrcaRuntimeWithRefreshPtyWorktreeRecordsWithControllerInventory {
  protected abstract getPtyRecordForPaneKey(paneKey: string): RuntimePtyWorktreeRecord | null

  private readonly idleAgentSleeps = new Map<string, IdleAgentSleep>()

  /** Confirm the host's latest evidence immediately before the renderer's reversible stop. */
  beginIdleAgentHibernation(
    ptyId: string,
    request: IdleAgentSleepRequest,
    requestWake: IdleAgentSleep['requestWake']
  ): (stopped: boolean) => void {
    const { record, idleMs } = request
    const pty = this.ptysById.get(ptyId)
    const now = Date.now()
    const attention = this.getTerminalAttention(ptyId)
    const row = this.getAgentStatusRowsForPane(record.paneKey)
      .filter(
        (candidate) =>
          !candidate.providerSessionOnly && isPaneLocalHookRow(candidate, record.worktreeId)
      )
      .sort((a, b) => hookRowResumeObservedAt(b) - hookRowResumeObservedAt(a))[0]
    if (
      !pty?.connected ||
      this.paneOfPty(pty).paneKey !== record.paneKey ||
      pty.worktreeId !== record.worktreeId ||
      record.state !== 'done' ||
      (record.agent !== 'claude' && record.agent !== 'codex') ||
      !record.providerSession.id ||
      row?.state !== 'done' ||
      Boolean(row.subagents?.length) ||
      row.programStatus?.state === 'working' ||
      row.programStatus?.state === 'blocked' ||
      row.agentType !== record.agent ||
      !agentProviderSessionsEqual(record.agent, record.providerSession, row.providerSession) ||
      attention.shownRemotely ||
      attention.preventsIdleSleep ||
      idleMs <= 0 ||
      now - Math.max(attention.lastInputAt ?? 0, attention.lastOutputAt ?? 0, row.stateStartedAt) <
        idleMs ||
      this.hasAttachedChildTerminal(ptyId, record.paneKey)
    ) {
      throw new Error('agent_hibernation_no_longer_eligible')
    }
    const sleep = {
      ...request,
      ptyId,
      incarnationId: pty.incarnationId,
      resumeAfter: now,
      handles: this.getExistingTerminalHandlesForPtyId(ptyId),
      requestWake
    }
    this.idleAgentSleeps.set(record.paneKey, sleep)
    return (stopped) => {
      if (!stopped && this.idleAgentSleeps.get(record.paneKey) === sleep) {
        this.idleAgentSleeps.delete(record.paneKey)
      }
    }
  }

  private hasAttachedChildTerminal(ptyId: string, paneKey: string): boolean {
    const parents = getAgentLaunchParents(this)
    if (!parents?.size) {
      return false
    }
    const handles = this.getExistingTerminalHandlesForPtyId(ptyId)
    for (const [childHandle, parent] of parents) {
      if (parent.parentPaneKey !== paneKey && !handles.includes(parent.parentTerminalHandle)) {
        continue
      }
      const childPtyId = this.handles.get(childHandle)?.ptyId
      if (childPtyId && this.ptysById.get(childPtyId)?.connected) {
        return true
      }
    }
    return false
  }

  /** Resolve only a known hibernated handle, and only to a resumed copy of its provider session. */
  async wakeIdleAgentForSend(handle: string, signal?: AbortSignal): Promise<string | null> {
    const handleRecord = this.handles.get(handle)
    const sleepingPane =
      handleRecord && handleRecord.ptyId === null
        ? this.idleAgentSleeps.get(`${handleRecord.tabId}:${handleRecord.leafId}`)
        : undefined
    const sleep =
      (sleepingPane?.record.worktreeId === handleRecord?.worktreeId ? sleepingPane : undefined) ??
      [...this.idleAgentSleeps.values()].find((entry) => entry.handles.includes(handle))
    if (!sleep) {
      return null
    }
    if (signal?.aborted) {
      throw new Error('request_aborted')
    }
    const { record } = sleep
    sleep.requestWake({ paneKey: record.paneKey, worktreeId: record.worktreeId })
    const deadline = Date.now() + 15_000
    while (this.idleAgentSleeps.get(record.paneKey) === sleep && Date.now() < deadline) {
      const replacement = this.getPtyRecordForPaneKey(record.paneKey)
      if (
        replacement?.connected &&
        replacement.worktreeId === record.worktreeId &&
        this.paneOfPty(replacement).paneKey === record.paneKey &&
        (replacement.ptyId !== sleep.ptyId || replacement.incarnationId !== sleep.incarnationId)
      ) {
        if (this.matchesIdleAgentResume(sleep, replacement)) {
          const target = this.issuePtyHandle(replacement)
          const wait = await this.terminalWait.wait(target, {
            condition: 'tui-idle',
            launchReadiness: true,
            timeoutMs: Math.max(1, deadline - Date.now()),
            signal
          })
          if (
            !wait.satisfied ||
            this.ptysById.get(replacement.ptyId)?.incarnationId !== replacement.incarnationId ||
            !this.matchesIdleAgentResume(sleep, replacement)
          ) {
            break
          }
          return target
        }
      }
      await delay(100, undefined, { signal })
    }
    throw new Error('terminal_idle_agent_resume_unconfirmed')
  }
  private matchesIdleAgentResume(
    sleep: IdleAgentSleep,
    replacement: RuntimePtyWorktreeRecord
  ): boolean {
    const { record } = sleep
    const row = this.getAgentStatusRowsForPane(record.paneKey)
      .filter(
        (candidate) =>
          hookRowResumeObservedAt(candidate) >= sleep.resumeAfter &&
          isPaneLocalHookRow(candidate, record.worktreeId) &&
          candidate.providerSession !== undefined &&
          candidate.launchToken !== undefined &&
          candidate.launchToken === replacement.launchToken
      )
      .sort((a, b) => hookRowResumeObservedAt(b) - hookRowResumeObservedAt(a))[0]
    if (row) {
      return (
        row.agentType === record.agent &&
        agentProviderSessionsEqual(record.agent, record.providerSession, row.providerSession)
      )
    }
    const launch = replacement.savedTerminalLaunchResult
    return (
      launch?.incarnationId === replacement.incarnationId &&
      agentProviderSessionsEqual(
        record.agent,
        record.providerSession,
        launch?.result.resumeProviderSession
      )
    )
  }
}
