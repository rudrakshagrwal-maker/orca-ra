import { useAppStore } from '@/store'
import { activateAndRevealWorkspaceWithOutcome } from '@/lib/workspace/activation/worktree-activation'
import { openNewTerminalTabInWorkspace } from '@/store/terminals/terminal-active-workspace-creation'
import { launchAgentInNewTabWithOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab'
import { settleAgentTabLaunch } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab-host-agents'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { createNonSecureContextUuid } from '../../../../shared/non-secure-context-uuid'
import { LOCAL_EXECUTION_HOST_ID, type ExecutionHostId } from '../../../../shared/execution-host'

// RA 7 Dec: a project's + starts an agent straight away (no prompt bar), same path as the agent bar.
export async function launchInWorkspace(
  workspaceId: string,
  agent: TuiAgent | 'terminal',
  hostId: ExecutionHostId = LOCAL_EXECUTION_HOST_ID,
  task?: { prompt: string; label: string }
): Promise<void> {
  const opened = activateAndRevealWorkspaceWithOutcome(workspaceId, {
    navigationIntent: 'user-open',
    providesInitialSurface: true,
    executionHostId: hostId
  })
  if (!('opened' in opened)) {
    throw new Error('Could not open the project.')
  }
  if (agent === 'terminal') {
    await openNewTerminalTabInWorkspace(useAppStore.getState, workspaceId)
    return
  }
  const launch = launchAgentInNewTabWithOutcome({
    requestId: createNonSecureContextUuid(),
    agent,
    worktreeId: workspaceId,
    selectedExecutionHostId: hostId,
    workspaceExecutionHostId: hostId,
    requestedSurface: 'terminal',
    prompt: task?.prompt ?? '',
    quickCommandLabel: task?.label,
    promptDelivery: 'submit-after-ready'
  })
  const outcome = await settleAgentTabLaunch(launch)
  if (outcome.kind === 'cancelled' || outcome.kind === 'failed') {
    throw new Error('Could not start the agent.')
  }
  if (
    task &&
    launch &&
    !('refused' in launch) &&
    launch.promptDeliveryResult &&
    !(await launch.promptDeliveryResult).delivered
  ) {
    throw new Error('Brief delivery unconfirmed. Check the agent tab before retrying.')
  }
}
