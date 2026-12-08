import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { readSidebarAgentRows } from '@/components/sidebar/use-sidebar-agent-rows'
import { selectWorkspaceByHostTarget } from '@/store/workspaces/selection/workspace-host-target'
import { activateAndRevealWorkspaceWithOutcome } from '@/lib/workspace/activation/worktree-activation'
import { launchAgentInNewTabWithOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab'
import { settleAgentTabLaunch } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab-host-agents'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import { getRepoExecutionHostId, LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host'
import { getFolderWorkspaceHostId } from '../../../shared/folder-workspaces/folder-workspace-host-id'
import { getRepoMainWorktreeId } from '../../../shared/worktree/id'
import { hostWorktreeTarget } from '../../../shared/worktree/host-qualified-identity'
import { folderWorkspaceKey } from '../../../shared/workspace-scope'
import { createNonSecureContextUuid } from '../../../shared/non-secure-context-uuid'
import { normalizeRuntimePathForComparison } from '../../../shared/cross-platform-path'
import { tabHasLivePty } from '../../../shared/tab-has-live-pty'
import type { RaStartupTasks } from '../../../shared/ra-tasks'
import type { AgentLaunchResult } from '../../../shared/agent-launch/contracts/agent-launch-intent'
import { selectStartupTaskAgents, type StartupTaskProject } from './select-startup-task-agents'

const local = { kind: 'local' } as const

function localFolders(state: AppState) {
  return state.folderWorkspaces.filter(
    (folder) =>
      !folder.isArchived &&
      getFolderWorkspaceHostId(folder, state.projectGroups) === LOCAL_EXECUTION_HOST_ID
  )
}

function taskProjects(state: AppState): StartupTaskProject[] {
  return [
    ...state.repos.flatMap((repo) =>
      getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID
        ? [
            { id: getRepoMainWorktreeId(repo), path: repo.path },
            ...(state.worktreesByRepo[repo.id] ?? [])
              .filter(
                (tree) =>
                  !tree.isMainWorktree &&
                  !tree.isArchived &&
                  (tree.hostId ?? LOCAL_EXECUTION_HOST_ID) === LOCAL_EXECUTION_HOST_ID
              )
              .map(({ id, path }) => ({ id, path }))
          ]
        : []
    ),
    ...localFolders(state).map((folder) => ({
      id: folderWorkspaceKey(folder.id),
      path: folder.folderPath
    }))
  ]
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

async function launchTaskAgents(plan: RaStartupTasks, isCancelled: () => boolean): Promise<void> {
  const state = useAppStore.getState()
  const { rows, inputs } = readSidebarAgentRows(state)
  const runningTitles = Object.values(state.tabsByWorktree)
    .flat()
    .flatMap((tab) =>
      tab.launchAgent && tabHasLivePty(state.ptyIdsByTabId, tab.id)
        ? [tab.customTitle ?? '', tab.title, tab.generatedTitle ?? '']
        : []
    )
  runningTitles.push(
    ...rows
      .filter(
        (row) =>
          row.rowSource === 'live' &&
          row.agentType !== 'shell' &&
          !inputs.paneForegroundAgentByPaneKey[row.paneKey]?.shellForeground &&
          (row.entry.structuredHostOwned || tabHasLivePty(state.ptyIdsByTabId, row.tab.id))
      )
      .flatMap(({ tab, entry }) => [
        tab.customTitle ?? '',
        tab.title,
        tab.generatedTitle ?? '',
        entry.terminalTitle ?? ''
      ])
  )
  for (const task of selectStartupTaskAgents(
    plan.tasks,
    taskProjects(state),
    runningTitles,
    plan.limit
  )) {
    if (isCancelled() || !(await window.api.raTasks?.canStartAgent()) || isCancelled()) {
      return
    }
    try {
      const launched = await callRuntimeRpc<AgentLaunchResult>(local, 'agent.launch', {
        agent: task.agent,
        target: { kind: 'existing', worktree: toRuntimeWorktreeSelector(task.worktreeId) },
        surface: 'terminal',
        presentation: 'background',
        prompt: {
          text: `Work task ${task.id}: ${task.text}. Claim and close it with tasks.py.`,
          delivery: 'submit'
        }
      })
      await callRuntimeRpc(local, 'terminal.rename', {
        terminal: launched.outcome.handle,
        title: `${task.id} ${task.text}`
      })
    } catch (error) {
      console.warn(`Could not start or name the agent for ${task.id}`, error)
    }
  }
}

export async function startRaAgentsAtLaunch(
  isCancelled: () => boolean,
  worktreeRefresh: Promise<unknown>
): Promise<boolean> {
  if (isCancelled()) {
    return true
  }
  const plan = await window.api.raTasks?.claimStartup()
  if (!plan || isCancelled()) {
    return true
  }
  const workspaceOpened = await openWorkspaceClaude(plan.workspacePath, isCancelled).catch(
    () => false
  )
  if (plan.tasks.length > 0 && !isCancelled()) {
    void worktreeRefresh
      .then(() => launchTaskAgents(plan, isCancelled))
      .catch((error: unknown) => {
        console.warn('Could not start agents on open tasks', error)
      })
  }
  return workspaceOpened
}
