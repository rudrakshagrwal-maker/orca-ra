import { useAppStore } from '@/store'
import { updateTaskCount } from '@/hooks/use-ra-task-data'
import type { AppState } from '@/store/types'
import { readSidebarAgentRows } from '@/components/sidebar/use-sidebar-agent-rows'
import { selectWorkspaceByHostTarget } from '@/store/workspaces/selection/workspace-host-target'
import { activateAndRevealWorkspaceWithOutcome } from '@/lib/workspace/activation/worktree-activation'
import { launchAgentInNewTabWithOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab'
import { settleAgentTabLaunch } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab-host-agents'
import { getRepoExecutionHostId, LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host'
import { getFolderWorkspaceHostId } from '../../../shared/folder-workspaces/folder-workspace-host-id'
import { getRepoMainWorktreeId } from '../../../shared/worktree/id'
import { hostWorktreeTarget } from '../../../shared/worktree/host-qualified-identity'
import { folderWorkspaceKey } from '../../../shared/workspace-scope'
import { createNonSecureContextUuid } from '../../../shared/non-secure-context-uuid'
import { normalizeRuntimePathForComparison } from '../../../shared/cross-platform-path'

function localFolders(state: AppState) {
  return state.folderWorkspaces.filter(
    (folder) =>
      !folder.isArchived &&
      getFolderWorkspaceHostId(folder, state.projectGroups) === LOCAL_EXECUTION_HOST_ID
  )
}

async function openWorkspaceClaude(
  workspacePath: string,
  isCancelled: () => boolean
): Promise<boolean> {
  const state = useAppStore.getState()
  const expected = normalizeRuntimePathForComparison(workspacePath)
  const folders = localFolders(state)
  const repos = state.repos.filter(
    (repo) => getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID
  )
  const known = folders.find(
    (folder) => normalizeRuntimePathForComparison(folder.folderPath) === expected
  )
  const fallback = folders.find((folder) => folder.name.toLowerCase() === 'workspace')
  let repo = repos.find(
    (candidate) => normalizeRuntimePathForComparison(candidate.path) === expected
  )
  const folder = known ?? (repo ? undefined : fallback)
  let worktreeId: string
  if (folder) {
    worktreeId = folderWorkspaceKey(folder.id)
  } else {
    repo ??=
      repos.find((candidate) => candidate.displayName.toLowerCase() === 'workspace') ??
      (await state.addRepoPath(workspacePath, 'folder', {
        displayName: 'Workspace',
        runtimeEnvironmentId: null
      })) ??
      undefined
    if (!repo || isCancelled()) {
      return false
    }
    await state.fetchWorktrees(repo.id, { executionHostId: LOCAL_EXECUTION_HOST_ID })
    worktreeId = getRepoMainWorktreeId(repo)
  }
  if (isCancelled()) {
    return true
  }
  const restored = useAppStore.getState()
  if (
    !selectWorkspaceByHostTarget(
      restored,
      hostWorktreeTarget({ id: worktreeId, hostId: LOCAL_EXECUTION_HOST_ID })
    )
  ) {
    return false
  }
  const hasClaude =
    restored.unifiedTabsByWorktree[worktreeId]?.some(
      (tab) => tab.contentType === 'agent-session' && tab.agentSessionAgent === 'claude'
    ) ||
    restored.tabsByWorktree[worktreeId]?.some((tab) => tab.launchAgent === 'claude') ||
    readSidebarAgentRows(restored).rows.some(
      (row) =>
        row.tab.worktreeId === worktreeId && row.agentType === 'claude' && row.rowSource === 'live'
    )
  if (hasClaude) {
    return true
  }
  const activated = activateAndRevealWorkspaceWithOutcome(worktreeId, {
    executionHostId: LOCAL_EXECUTION_HOST_ID,
    providesInitialSurface: true
  })
  if ('opened' in activated) {
    await settleAgentTabLaunch(
      launchAgentInNewTabWithOutcome({
        requestId: createNonSecureContextUuid(),
        agent: 'claude',
        preferredSurface: 'chat',
        worktreeId,
        selectedExecutionHostId: LOCAL_EXECUTION_HOST_ID,
        workspaceExecutionHostId: LOCAL_EXECUTION_HOST_ID,
        pendingActivationSpawn: true,
        beforeSurfaceOpen: () => !isCancelled()
      })
    )
  }
  return true
}

// RA 9 Dec: Orca never starts agents on tasks by itself; it only opens the Workspace Claude.
export async function startRaAgentsAtLaunch(isCancelled: () => boolean): Promise<boolean> {
  if (isCancelled()) {
    return true
  }
  const plan = await window.api.raTasks?.claimStartup()
  if (!plan || isCancelled()) {
    return true
  }
  // RA: reuse the startup list when available. A skipped startup read also returns [].
  if (plan.tasks.length) {
    updateTaskCount(plan.tasks)
  }
  return openWorkspaceClaude(plan.workspacePath, isCancelled).catch(() => false)
}
