import { launchStatement } from '../launch/launch-evidence'
import { matchesRestoredTerminal } from '../../orchestration/terminal-authority/verify-orchestration-compatibility-caller'
import { agentProviderSessionsEqual } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import { OrcaRuntimeWithAdoptTerminalOrphansFromInventory } from '../adoption/adopt-terminal-orphans-from-inventory'
import { withTimeout } from '../../../../shared/promise-timeout-fallback'
import { TERMINAL_INTERACTIVE_WAIT_PROBE_TIMEOUT_MS } from './terminal-interactive-probe-budget'
import type { ExactWorkerProviderSession } from '../../../../shared/orchestration/workers/orchestration-worker-output'
import { hookRowResumeObservedAt } from '../../session-lifecycle/projection/hook-row-pane-resume-record'
import { wslHookRelayConnectionId } from '../../../../shared/wsl-hook-relay-contract'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'

export abstract class OrcaRuntimeWithTerminalChatProviderSession extends OrcaRuntimeWithAdoptTerminalOrphansFromInventory {
  protected abstract getTerminalAgentStatusPtyId(handle: string): string

  async getTerminalChatProviderSession(handle: string): Promise<ExactWorkerProviderSession | null> {
    const paneKey = this.getTerminalPaneKey(handle)
    const observed = paneKey ? this.readObservedAgentStatusPaneIdentityFn?.(paneKey) : null
    const processIncarnation = this.getTerminalProcessIncarnation(handle)
    if (
      !paneKey ||
      !processIncarnation ||
      !observed ||
      (observed.kind === 'observed' &&
        (observed.terminalHandle !== handle || observed.processIncarnation !== processIncarnation))
    ) {
      return null
    }
    let ptyId: string
    try {
      ptyId = this.getTerminalAgentStatusPtyId(handle)
    } catch {
      return null
    }
    const pty = this.ptysById.get(ptyId)
    const distro = this.wslDistroByPtyId.get(ptyId) ?? pty?.wslDistro
    if (!pty || pty.connectionId || (pty.isWsl && !distro)) {
      return null
    }
    const connectionId = distro ? wslHookRelayConnectionId(distro) : null
    // An exited agent leaves a handoff in its shell. Only a resume seed belongs to a live agent.
    const running = this.getPaneTerminalAgent(ptyId)
    const [row, other] = this.getAgentStatusRowsForPane(paneKey)
    const exited = row?.providerSessionOnly && row.observation?.origin !== 'launch'
    if (
      other ||
      row?.paneKey !== paneKey ||
      row.connectionId !== connectionId ||
      (row.worktreeId && row.worktreeId !== pty.worktreeId) ||
      !row.providerSession ||
      !row.agentType ||
      (running && running !== row.agentType) ||
      (row.launchToken && row.launchToken !== pty.launchToken) ||
      (!row.launchToken && pty.launchToken && !row.providerSessionOnly) ||
      hookRowResumeObservedAt(row) <= (pty.providerGenerationResetAtEpochMs ?? 0)
    ) {
      return null
    }
    if (observed.kind === 'unobserved') {
      // A restart erased the observation. The host must attest the same live PTY and saved conversation.
      const receipt = this.restoredOrchestrationAuthorityByPtyId.get(ptyId)
      const hostScope = this.getOrchestrationCompatibilityHostScope(pty)
      if (
        !pty.connected ||
        !pty.incarnationId ||
        !hostScope ||
        (distro && (hostScope.kind !== 'wsl' || hostScope.distro !== distro)) ||
        row.agentType !== 'codex' ||
        !matchesRestoredTerminal(receipt, {
          terminalHandle: handle,
          paneKey,
          ptyId,
          processIncarnation,
          worktreeId: pty.worktreeId,
          hostScope
        })
      ) {
        return null
      }
      const launch = pty.savedTerminalLaunchResult
      if (
        launch &&
        (launch.incarnationId !== pty.incarnationId ||
          !agentProviderSessionsEqual(
            row.agentType,
            launch.result.resumeProviderSession,
            row.providerSession
          ))
      ) {
        return null
      }
      const saved = this.getWorkspaceSessionForWorktree(pty.worktreeId)
        ?.sleepingAgentSessionsByPaneKey?.[paneKey]
      if (
        !saved ||
        saved.paneKey !== paneKey ||
        saved.worktreeId !== pty.worktreeId ||
        saved.connectionId ||
        saved.agent !== row.agentType ||
        !agentProviderSessionsEqual(saved.agent, saved.providerSession, row.providerSession)
      ) {
        return null
      }
      // A launch name can outlive its command. Legacy rows need the daemon's current launch note.
      const evidence = pty.launchEvidence
      const owner = launchStatement(pty, row.agentType)
      if (owner === null || (exited && (!owner || pty.launchAgent !== row.agentType)) || !isTuiAgent(row.agentType)) {
        return null
      }
      const front = await withTimeout(
        this.readLaunchedAgentForeground(ptyId, row.agentType),
        TERMINAL_INTERACTIVE_WAIT_PROBE_TIMEOUT_MS,
        undefined
      )
      if (
        front === 'shell' ||
        (exited && front !== 'agent') ||
        (pty.foregroundAgent && pty.foregroundAgent !== row.agentType) ||
        !pty.connected ||
        this.ptysById.get(ptyId) !== pty ||
        this.restoredOrchestrationAuthorityByPtyId.get(ptyId) !== receipt ||
        pty.launchEvidence !== evidence ||
        this.getTerminalProcessIncarnation(handle) !== processIncarnation ||
        this.getTerminalPaneKey(handle) !== paneKey
      ) {
        return null
      }
    } else if (exited) {
      if (running || !isTuiAgent(row.agentType)) {
        return null
      }
      const foreground = await withTimeout(
        this.readLaunchedAgentForeground(ptyId, row.agentType),
        TERMINAL_INTERACTIVE_WAIT_PROBE_TIMEOUT_MS,
        undefined
      )
      if (
        foreground !== 'shell' ||
        this.getPaneTerminalAgent(ptyId) ||
        this.getTerminalProcessIncarnation(handle) !== processIncarnation ||
        this.getTerminalPaneKey(handle) !== paneKey
      ) {
        return null
      }
    }
    return {
      paneKey,
      processIncarnation,
      connectionId,
      ...(distro ? { wslDistro: distro } : {}),
      agent: row.agentType,
      providerSession: { ...row.providerSession },
      observedAt: hookRowResumeObservedAt(row)
    }
  }
}
