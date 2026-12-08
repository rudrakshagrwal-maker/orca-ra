import { watchMovedWorkerResumeSessions } from '../rpc/methods/orchestration/worker/worker-resume-session-capture'
import { AgentTransitionDetector } from '../../agent-hooks/observations/agent-transition-detector'
import type { ConnectorCloud } from '../../connector-cloud/connector-cloud'
import type { ExternalConversationSeam } from '../../external-conversations/external-conversation-seam'
import { installExternalConversations } from '../../external-conversations/external-conversations-install'
import { OrcaRuntimeWithWindowlessTerminalActivity } from '../sidebar-inputs/orca-runtime-windowless-terminal-activity'
import type { AgentStatusStoreView } from '../sidebar-inputs/workspace-activity-facts-producer'
import { subscribeHookStatusTitles } from '../terminal/layout/hook-status-title-subscription'
import {
  resolveTerminalWorkerDispatch,
  TerminalWorkerTurnStops
} from '../orchestration/workers/turn-stops/terminal-worker-turn-stops'
import { TerminalWorkerApprovalHolds } from '../orchestration/workers/approvals/terminal-worker-approval-holds'
import { readClaudeToolResult } from '../orchestration/workers/approvals/claude-tool-result-close'
import type { WorkerTerminalResourceRow } from '../orchestration/terminal-authority/release/worker-terminal-ownership'
import { resolveStructuredWorkerIdentity } from '../orchestration/terminal-authority/structured-sessions/structured-worker-authority'
import {
  chatStatusInTurn,
  terminalPhaseInTurn
} from '../orchestration/terminal-authority/release/worker-auto-release-activity'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { ORCA_SIDEBAR_INPUTS_IS_MAIN } from '../../../shared/sidebar-inputs-switch'
import { WorktreeRowsChanges } from '../client/events/worktree-rows-change-events'
import { readScreenBusy, readScreenInputVeto } from '../terminal/wait/screen-input-veto'
import { GitCheckpoints } from '../../git/source-control/git-checkpoints'
import {
  localGitOptionsForTarget,
  requireLocalRuntimeGitRoute
} from '../integrations/git/runtime-git-command-target'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host'
import { normalizeWorkspaceSessionKeyToWorkspaceId } from '../../../shared/workspace-scope'
import { splitWorktreeId } from '../../../shared/worktree/id'

// RA: worker approval holds still need this timer after phone push removal.
function unrefTimer(run: () => void, delayMs: number): { cancel: () => void } {
  const timer = setTimeout(run, delayMs)
  timer.unref?.()
  return { cancel: () => clearTimeout(timer) }
}

/** Hosts own transition detection and worker lifecycle observations. */
export abstract class OrcaRuntimeWithAgentTransitions extends OrcaRuntimeWithWindowlessTerminalActivity {
  readonly agentTransitions = new AgentTransitionDetector({
    resolveTabWorktreeId: (tabId) => this.tabs.get(tabId)?.worktreeId,
    subscribeToPtyExit: (ptyId, listener) => this.subscribeToPtyExit(ptyId, listener),
    now: Date.now
  })
  private readonly terminalWorkerResolution = {
    getDb: () => this.workerTurnStopReportDeps.getDb(),
    getHandle: (paneKey: string) => this.getTerminalHandleForPaneKey(paneKey),
    getProcessIncarnation: (handle: string) => this.getTerminalProcessIncarnation(handle)
  }
  /** Claude terminal workers' waiting PermissionRequest hooks, answerable by their coordinator. */
  readonly terminalWorkerApprovals = new TerminalWorkerApprovalHolds({
    ...this.workerTurnStopReportDeps,
    resolveWorker: (paneKey) => {
      const resolved = resolveTerminalWorkerDispatch(this.terminalWorkerResolution, paneKey)
      // A remote attachment's coordinator answers at its Run home, which cannot reach this hook yet.
      return resolved?.target.kind === 'local'
        ? { db: resolved.db, handle: resolved.handle, dispatch: resolved.target.dispatch }
        : null
    },
    canAnswerPane: (paneKey) => {
      const pty = this.getPtyRecordForPaneKey(paneKey)
      // Windows hooks print `{}` before they post; WSL and SSH relays answer for Claude.
      return process.platform !== 'win32' && pty !== null && pty.connectionId === null && !pty.isWsl
    },
    processIncarnation: (handle) => this.getTerminalProcessIncarnation(handle),
    readToolResult: (call) => readClaudeToolResult(call.transcriptPath, call.toolUseId),
    readScreen: (paneKey) => {
      const ptyId = this.getPtyRecordForPaneKey(paneKey)?.ptyId
      return ptyId ? (this.readCaughtUpRuledScreen(ptyId)?.lines ?? null) : null
    },
    now: Date.now,
    setTimer: unrefTimer
  })
  // The execution host observes its own panes, so local, SSH and paired-server workers are all seen.
  private readonly terminalWorkerTurnStops = new TerminalWorkerTurnStops({
    ...this.workerTurnStopReportDeps,
    ...this.terminalWorkerResolution,
    readHookRow: (paneKey) => this.agentTransitions.latestRow(paneKey),
    setTimer: unrefTimer,
    readScreen: (handle) => this.readTerminal(handle, { screen: true, limit: 15 }),
    takeOpenApproval: (paneKey, dispatchId) =>
      this.terminalWorkerApprovals.takeOpenApproval(paneKey, dispatchId)
  })

  private readonly externalConversations = installExternalConversations(this.store, this)

  // The sidebar feed's activity facts already announce row changes when it is on.
  private readonly worktreeRowsChanges = ORCA_SIDEBAR_INPUTS_IS_MAIN
    ? null
    : new WorktreeRowsChanges((event) => this.emitClientEvent(event))

  protected onTitleAgentStatusChanged(): void {
    this.worktreeRowsChanges?.changed()
  }

  /** The connector seam while `experimentalConnectors` is on; null refuses every connector call. */
  getExternalConversationSeam(): ExternalConversationSeam | null {
    return this.externalConversations.current()
  }

  private connectorCloud: ConnectorCloud | null = null

  /** The desktop's link to the Orca Cloud connector; null in `orca serve` and in builds without cloud auth. */
  getConnectorCloud(): ConnectorCloud | null {
    return this.connectorCloud
  }

  setConnectorCloud(cloud: ConnectorCloud | null): void {
    this.connectorCloud = cloud
  }

  constructor(...args: ConstructorParameters<typeof OrcaRuntimeWithWindowlessTerminalActivity>) {
    super(...args)
    // RA: transitions feed worker orchestration only; no phone notification observer.
    this.agentTransitions.subscribe((change) => this.terminalWorkerTurnStops.observe(change))
    this.agentTransitions.subscribe((change) => this.workerAutoReleaseActivity.observePane(change))
    this.agentTransitions.subscribe((change) => {
      if (
        change.kind !== 'moved' ||
        (change.transition !== 'turn-finished' && change.transition !== 'errored') ||
        change.workspace.sshHostId
      ) {
        return
      }
      const worktreeId = normalizeWorkspaceSessionKeyToWorkspaceId(change.workspace.worktreeId)
      if (!splitWorktreeId(worktreeId)) {
        return
      }
      void this.gitCheckpoints(`id:${worktreeId}`, false)
        .then((store) => store?.record(change.paneKey))
        .catch((error: unknown) => console.warn('[git-checkpoints] Could not save turn', error))
    })
    const saveMovedWorkerSessions = watchMovedWorkerResumeSessions(
      this,
      () => this._orchestrationDb
    )
    this.subscribeAgentProviderSessionChangesFn?.((sessions) => {
      try {
        saveMovedWorkerSessions(sessions)
      } catch (error) {
        console.warn('[orchestration] a worker conversation change was not saved', error)
      }
    })
  }

  gitCheckpoints(worktree: string, required: true): Promise<GitCheckpoints>
  gitCheckpoints(worktree: string, required: false): Promise<GitCheckpoints | null>
  async gitCheckpoints(worktree: string, required: boolean): Promise<GitCheckpoints | null> {
    const target = await this.resolveRuntimeGitTarget(worktree)
    if (target.executionHostId !== LOCAL_EXECUTION_HOST_ID && !required) {
      return null
    }
    requireLocalRuntimeGitRoute(target)
    return new GitCheckpoints(target.worktree.path, localGitOptionsForTarget(target))
  }

  /** Whether a worker's agent is in a turn now, working or waiting on the user; an automatic close never takes one. */
  isWorkerAgentInTurn(
    resource: Pick<WorkerTerminalResourceRow, 'pane_key' | 'terminal_handle'>
  ): boolean {
    const structured = resolveStructuredWorkerIdentity(
      resource.terminal_handle,
      this._orchestrationDb
    )
    if (structured) {
      return chatStatusInTurn(
        getStructuredAgentSessionHost()?.readStatusSummary(structured.sessionId)?.status
      )
    }
    return (
      resource.pane_key !== null &&
      terminalPhaseInTurn(this.agentTransitions.phaseOf(resource.pane_key))
    )
  }

  isTerminalTurnWorkingForAwake(paneKey: string, receivedAt: number): boolean {
    const pty = this.getPtyRecordForPaneKey(paneKey)
    if (
      !pty?.connected ||
      this.paneOfPty(pty).paneKey !== paneKey ||
      (pty.providerGenerationResetAtEpochMs ?? -1) > receivedAt ||
      pty.lastAgentStatus === 'permission'
    ) {
      return false
    }
    const agent = this.getPaneAgentForTuiIdle(pty.ptyId)
    const screen = this.readCaughtUpRuledScreen(pty.ptyId)
    return (
      readScreenBusy(agent, () => screen) === true &&
      readScreenInputVeto(agent, () => screen) !== true &&
      !this.isPtyAwaitingUserInput(pty.ptyId)
    )
  }

  /** Attach after higher layers subscribe; also drive generated tab titles. */
  attachAgentStatusStore(store: AgentStatusStoreView): () => void {
    // Attach connector watches at hook-store startup, before any connector call.
    this.externalConversations.current()
    const detachTransitions = this.agentTransitions.attach(store)
    const detachCrew = store.subscribeStatusRowMutations(() =>
      this.crewChanges.notify(new Set(['status', 'names']))
    )
    this.crewChanges.notify(new Set(['status', 'names']))
    const detachRows = store.subscribeStatusRowMutations(() => this.worktreeRowsChanges?.changed())
    const subscribe = store.subscribeEnrichedStatus?.bind(store)
    const detachTitles = subscribe
      ? subscribeHookStatusTitles({ subscribeEnrichedStatus: subscribe }, this)
      : () => {}
    return () => {
      detachCrew()
      detachRows()
      this.crewChanges.notify(new Set(['status', 'names']))
      detachTitles()
      detachTransitions()
    }
  }
}
