// Share recorded-session ownership checks and in-flight claims between pane reopen and targeted resume.

import { findPaneSleepingRecord } from './pane-sleeping-record'
import {
  hookRowPaneResumeRecord,
  hookRowResumeObservedAt,
  isPaneLocalHookRow
} from './hook-row-pane-resume-record'
import { makePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { OrcaRuntimeWithApplyMobileSessionTabNavigation } from './apply-mobile-session-tab-navigation'
import type { RuntimeMobileSessionTerminalTab } from '../../../../shared/runtime-mobile-session-tab-contracts'
import {
  agentProviderSessionsEqual,
  type SleepingAgentSessionRecord
} from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import type {
  MobileTerminalResumeCommand,
  OrcaRuntimeWithResolveMobileSessionTerminalCommand as MobileTerminalStartup
} from '../../terminal/launch/mobile-terminal-startup'
import type { OrcaRuntimeWithMarkPtyLivenessUnverifiable as PtyExitFloor } from '../../terminal/layout/terminal-input-floor'
import type { OrcaRuntimeWithStopTerminalsForWorktree as SessionEditHost } from '../../terminal/stop/worktree-terminal-stop'
import { claimSleepRecordForPane, isUnclaimedRunningSleepRecord } from './sleep-record-pane-claim'
import {
  AgentSessionResumeClaims,
  type AgentSessionResumeClaim,
  type AgentSessionResumeHold,
  type ResumedAgentSession
} from './agent-session-resume-claims'

/** A pane's resume launch, holding the conversation until the pane's spawn binds or releases it. */
export type PaneResumeStartup = MobileTerminalResumeCommand & {
  resumeClaim: AgentSessionResumeClaim
}
export abstract class OrcaRuntimeWithAgentSessionResumeOwnership extends OrcaRuntimeWithApplyMobileSessionTabNavigation {
  protected abstract resolveMobileSessionResumeCommand(
    ...args: Parameters<MobileTerminalStartup['resolveMobileSessionResumeCommand']>
  ): ReturnType<MobileTerminalStartup['resolveMobileSessionResumeCommand']>
  protected abstract commitWorkspaceSessionEdit(
    ...args: Parameters<SessionEditHost['commitWorkspaceSessionEdit']>
  ): ReturnType<SessionEditHost['commitWorkspaceSessionEdit']>
  abstract subscribeToPtyExit(
    ...args: Parameters<PtyExitFloor['subscribeToPtyExit']>
  ): ReturnType<PtyExitFloor['subscribeToPtyExit']>

  protected readonly agentSessionResumeClaims = new AgentSessionResumeClaims({
    reported: (hold) => this.hookStoreReportsResumeHold(hold),
    watchExit: (ptyId, onExit) => this.subscribeToPtyExit(ptyId, onExit),
    watchReports: (onChange) =>
      this.subscribeAgentProviderSessionChangesFn?.(onChange) ?? (() => {})
  })

  /** Automatic activation must not respawn deliberately slept/hibernated panes. pending-handle alone cannot prove parking; explicit tab open remains a wake gesture. */
  protected isDeliberatelyParkedPane(
    worktreeId: string,
    tab: RuntimeMobileSessionTerminalTab
  ): boolean {
    // Only worktree-sleep proves deliberate takedown; live/quit captures still need reconnect replacement (#11542).
    return this.getPaneSleepingAgentRecord(worktreeId, tab)?.origin === 'worktree-sleep'
  }

  /** Whether main resumes this record into its pane. */
  protected isPaneOwnedResumeRecord(record: SleepingAgentSessionRecord): boolean {
    // Originless legacy records prove no pane/host ownership; retain them for window cleanup (#29303).
    return (
      record.origin === 'live' || record.origin === 'quit' || record.origin === 'worktree-sleep'
    )
  }

  /**
   * The pane's resume launch: undefined when it owns no record, `{}` (plain shell, record kept)
   * when a stored record cannot be resumed here or another resume took it. A record read from the
   * hook store is no promise to keep: its vetoes give undefined, so the tab's agent launches fresh.
   */
  protected async resolvePaneOwnedResumeStartup(
    worktreeId: string,
    tab: RuntimeMobileSessionTerminalTab,
    inWorkspaceRoot?: true
  ): Promise<PaneResumeStartup | Record<string, never> | undefined> {
    const paneKey = makePaneKey(tab.parentTabId, tab.leafId)
    const workspaceSession = this.getWorkspaceSessionForWorktree(worktreeId)
    const sleeping = findPaneSleepingRecord(workspaceSession, worktreeId, tab)
    const stored = sleeping?.record ?? null
    if (stored && !this.isPaneOwnedResumeRecord(stored)) {
      return undefined
    }
    const hookRecord =
      !stored?.connectionId
        ? hookRowPaneResumeRecord({
            rows: this.getAgentProviderSessionRowsForPaneFn?.(paneKey) ?? [],
            worktreeId,
            tab: workspaceSession?.tabsByWorktree?.[worktreeId]?.find(
              (candidate) => candidate.id === tab.parentTabId
            )
          })
        : null
    const record =
      hookRecord &&
      (!stored ||
        (hookRecord.agent === stored.agent &&
          hookRecord.updatedAt >= stored.updatedAt &&
          !agentProviderSessionsEqual(
            stored.agent,
            hookRecord.providerSession,
            stored.providerSession
          )))
        ? hookRecord
        : stored
    if (!record) {
      return undefined
    }
    const vetoed = stored ? {} : undefined
    // Records are unspent here; exclude aliases and already-live panes to prevent duplicate transcript writers.
    const records = workspaceSession?.sleepingAgentSessionsByPaneKey
    const sharedWithAnotherPane = Object.entries(records ?? {}).some(
      ([key, other]) =>
        other !== record &&
        !sleeping?.aliases.includes(key) &&
        other.agent === record.agent &&
        agentProviderSessionsEqual(record.agent, other.providerSession, record.providerSession)
    )
    // Claim before awaits so holder checks decide for this request.
    const resumeClaim = sharedWithAnotherPane
      ? null
      : this.agentSessionResumeClaims.claim(record, paneKey)
    if (!resumeClaim) {
      return vetoed
    }
    // Unresumable here (including a WSL host's Windows-only CLI) restores a plain shell.
    const matchingHookTime =
      hookRecord?.agent === record.agent &&
      agentProviderSessionsEqual(record.agent, hookRecord.providerSession, record.providerSession)
        ? hookRecord.updatedAt
        : record.updatedAt
    const resume = await this.preparePaneOwnedResume(
      worktreeId,
      record,
      record === hookRecord,
      Math.max(record.updatedAt, matchingHookTime),
      inWorkspaceRoot
    ).catch(() => null)
    if (!resume) {
      resumeClaim.settleFailure(false)
      return vetoed
    }
    return { ...resume, resumeClaim }
  }

  private async preparePaneOwnedResume(
    worktreeId: string,
    record: SleepingAgentSessionRecord,
    fromHookRows: boolean,
    currentSince: number,
    inWorkspaceRoot?: true
  ): Promise<MobileTerminalResumeCommand | null> {
    if (
      (await this.isProviderSessionLiveInAnotherPane(record, record.paneKey)) ||
      this.hookStoreNamesAnotherSessionForPane(record, fromHookRows, currentSince)
    ) {
      return null
    }
    const workspace = await this.resolveTerminalWorkspaceLaunchScope(`id:${worktreeId}`)
    const resume = this.resolveMobileSessionResumeCommand(workspace, record, inWorkspaceRoot)
    if (!resume) {
      return null
    }
    if (
      isUnclaimedRunningSleepRecord(record) &&
      !(await this.claimSleepRecord(worktreeId, record))
    ) {
      return null
    }
    return resume
  }

  protected claimSleepRecord(
    worktreeId: string,
    record: SleepingAgentSessionRecord
  ): Promise<boolean> {
    const hostId = this.getWorkspaceSessionHostIdForWorktree(worktreeId)
    return claimSleepRecordForPane((edit) => this.commitWorkspaceSessionEdit(hostId, edit), record)
  }

  /** The hook store names the held session in its pane, from a row since the claim. */
  private hookStoreReportsResumeHold(hold: AgentSessionResumeHold): boolean {
    // Why since the claim: the pane's earlier agent may have named the same session.
    return (this.getAgentProviderSessionSnapshotFn?.() ?? []).some(
      (row) =>
        row.paneKey === hold.paneKey &&
        agentProviderSessionsEqual(hold.agent, row.providerSession, hold.providerSession) &&
        (row.evidenceObservedAt ?? row.receivedAt) >= hold.claimedAt
    )
  }

  /** The host's hook store places this conversation in a pane other than `ownPaneKey`, not proven exited. */
  protected async isProviderSessionLiveInAnotherPane(
    session: ResumedAgentSession,
    ownPaneKey: string | null
  ): Promise<boolean> {
    const otherPaneKeys = new Set(
      (this.getAgentProviderSessionSnapshotFn?.() ?? [])
        .filter(
          (row) =>
            row.paneKey !== ownPaneKey &&
            agentProviderSessionsEqual(session.agent, row.providerSession, session.providerSession)
        )
        .map((row) => row.paneKey)
    )
    // Only proven exit releases holders; dropped relays or unhydrated PTYs may still write the transcript.
    const holderPaneKeys = [...otherPaneKeys].filter((paneKey) => this.paneHoldsSession(paneKey))
    if (holderPaneKeys.length === 0) {
      return false
    }
    // Agents can exit while shells live; proven hook exit releases the hold.
    const verdicts = await Promise.all(
      holderPaneKeys.map((paneKey) =>
        this.checkHookAgentPresenceFn
          ? this.checkHookAgentPresenceFn(paneKey, 0).catch(() => null)
          : Promise.resolve(null)
      )
    )
    return verdicts.some((verdict) => verdict !== 'exited')
  }

  /** The pane moved on to another conversation after the record was saved; the hook store is authoritative. */
  private hookStoreNamesAnotherSessionForPane(
    record: SleepingAgentSessionRecord,
    fromHookRows: boolean,
    currentSince: number
  ): boolean {
    return (this.getAgentProviderSessionRowsForPaneFn?.(record.paneKey) ?? []).some(
      (row) =>
        row.providerSession !== undefined &&
        hookRowResumeObservedAt(row) >= currentSince &&
        // Judge a hook-read record by the rows it was read from.
        (!fromHookRows || isPaneLocalHookRow(row, record.worktreeId)) &&
        !agentProviderSessionsEqual(record.agent, row.providerSession, record.providerSession)
    )
  }

  protected getPaneSleepingAgentRecord(
    worktreeId: string,
    tab: RuntimeMobileSessionTerminalTab
  ): SleepingAgentSessionRecord | null {
    return this.findPaneSleepingAgentRecord(worktreeId, tab)?.record ?? null
  }

  private findPaneSleepingAgentRecord(worktreeId: string, tab: RuntimeMobileSessionTerminalTab) {
    return findPaneSleepingRecord(this.getWorkspaceSessionForWorktree(worktreeId), worktreeId, tab)
  }
}
