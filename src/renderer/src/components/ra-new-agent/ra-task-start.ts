import { useAppStore } from '@/store'
import { launchInWorkspace } from '@/components/ra-new-agent/launch-in-workspace'
import { folderWorkspaceKey } from '../../../../shared/workspace-scope'
import { getFolderWorkspaceHostId } from '../../../../shared/folder-workspaces/folder-workspace-host-id'
import { isRepoOnCatalogHost } from '../../../../shared/execution-host'
import { getRepoMainWorktreeId } from '../../../../shared/worktree/id'
import {
  normalizeRuntimePathForComparison,
  resolveRuntimePath
} from '../../../../shared/cross-platform-path'
import {
  canRunTask,
  canApproveTask,
  reviewedTask,
  taskProject,
  taskProjects,
  type OpenTask,
  type TaskAgent
} from '../../../../shared/ra-tasks'

export type { TaskAgent }
const starting = new Set<string>()

// RA: prefer the exact local checkout. Never send a custom project to an unrelated folder.
async function taskWorkspace(task: OpenTask, root?: string): Promise<string> {
  const state = useAppStore.getState()
  const project = taskProject(task)
  const canonical =
    root && project === taskProjects[task.company]
      ? project === 'Workspace'
        ? root
        : resolveRuntimePath(root, `Projects/${project}`)
      : undefined
  const candidates = [
    ...state.repos.filter(isRepoOnCatalogHost).map((repo) => ({
      id: getRepoMainWorktreeId(repo),
      path: repo.path,
      name: repo.displayName,
      repoId: repo.id
    })),
    ...state.folderWorkspaces
      .filter(
        (folder) =>
          !folder.isArchived && getFolderWorkspaceHostId(folder, state.projectGroups) === 'local'
      )
      .map((folder) => ({
        id: folderWorkspaceKey(folder.id),
        path: folder.folderPath,
        name: folder.name,
        repoId: undefined
      }))
  ]
  const exact = candidates.find(
    (item) =>
      canonical &&
      normalizeRuntimePathForComparison(item.path) === normalizeRuntimePathForComparison(canonical)
  )
  const matches = candidates.filter((item) =>
    [item.name, item.path.split(/[\\/]/).findLast(Boolean)].some(
      (name) => name?.toLowerCase() === project.toLowerCase()
    )
  )
  const [only, duplicate] = matches
  const target = exact ?? (duplicate ? undefined : only)
  if (target) {
    if (target.repoId && !state.getKnownWorktreeById(target.id, 'local')) {
      await state.fetchWorktrees(target.repoId, { executionHostId: 'local' })
    }
    return target.id
  }
  if (canonical && matches.length === 0) {
    const repo = await state.addRepoPath(canonical, 'folder', {
      displayName: project,
      runtimeEnvironmentId: null
    })
    if (repo) {
      await state.fetchWorktrees(repo.id, { executionHostId: 'local' })
      return getRepoMainWorktreeId(repo)
    }
  }
  throw new Error(`Open one local project named ${project} before running this task.`)
}

export async function startRaTask(
  task: OpenTask,
  agent: TaskAgent,
  approve = false
): Promise<void> {
  const api = window.api.raTasks
  if (!api || !(approve ? canApproveTask(task) : canRunTask(task)) || starting.has(task.id)) {
    throw new Error('Task is not ready.')
  }
  starting.add(task.id)
  try {
    const latest = await api.getSnapshot()
    const current = latest.open.find((item) => item.id === task.id)
    if (
      !current ||
      current.state !== task.state ||
      current.blocked_on !== task.blocked_on ||
      current.owner !== task.owner ||
      current.task !== task.task ||
      taskProject(current) !== taskProject(task)
    ) {
      throw new Error('Task changed. Check the task list before starting.')
    }
    const workspaceId = await taskWorkspace(current, latest.workspacePath)
    const brief = [
      `RA Tasks ${task.id}`,
      task.task,
      ...(approve
        ? [
            `RA gave Go for ${task.id} only. Original gate: ${task.blocked_on}`,
            'Posting, spending, deploying and deleting still follow AGENTS.md.'
          ]
        : []),
      ...(current.notes ? [`Task notes:\n${current.notes}`] : []),
      '',
      `Claim files before editing with py C:/Users/Rudraksh/Documents/Workspace/Projects/Agents/tasks/tasks.py claim ${task.id} <paths>.`
    ].join('\n')
    await api.run({ command: 'start', id: task.id, expect: reviewedTask(current), agent, approve })
    window.dispatchEvent(new Event('ra:close-all-agents'))
    await launchInWorkspace(workspaceId, agent === 'agy' ? 'antigravity' : agent, 'local', {
      prompt: brief,
      label: `${task.id} ${task.task}`
    })
  } finally {
    starting.delete(task.id)
  }
}

export function liveTaskId(label?: string | null, prompt?: string): string | undefined {
  return (
    label?.match(/^(T\d{3,})\s/)?.[1] ??
    prompt?.match(/(?:^RA Tasks |^# |^=== TASK ===\s*(?:# )?)(T\d{3,})\b/m)?.[1]
  )
}
