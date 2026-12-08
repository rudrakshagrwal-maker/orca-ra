import {
  isPathInsideOrEqual,
  normalizeRuntimePathForComparison
} from '../../../shared/cross-platform-path'
import type { OpenTask } from '../../../shared/ra-tasks'

export type StartupTaskProject = { id: string; path: string }

export function selectStartupTaskAgents(
  tasks: readonly OpenTask[],
  projects: readonly StartupTaskProject[],
  runningTitles: readonly string[],
  limit: number
) {
  const started = new Set(runningTitles.flatMap((title) => title.match(/\bT\d{3,}\b/g) ?? []))
  const bySpecificity = [...projects].sort(
    (a, b) =>
      normalizeRuntimePathForComparison(b.path).length -
      normalizeRuntimePathForComparison(a.path).length
  )
  const selected: { id: string; text: string; agent: 'claude' | 'codex'; worktreeId: string }[] = []
  for (const task of tasks) {
    if (selected.length >= limit) {
      break
    }
    if (
      (task.owner !== 'claude' && task.owner !== 'codex') ||
      (task.state !== 'todo' && task.state !== 'doing') ||
      started.has(task.id)
    ) {
      continue
    }
    const project = bySpecificity.find(({ path }) =>
      task.files.some((file) => isPathInsideOrEqual(path, file))
    )
    if (project) {
      selected.push({ id: task.id, text: task.task, agent: task.owner, worktreeId: project.id })
      started.add(task.id)
    }
  }
  return selected
}
