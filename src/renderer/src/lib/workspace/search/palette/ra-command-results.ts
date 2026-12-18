import { defaultFilter } from 'cmdk'
import {
  canRunTask,
  taskProject,
  type TaskSnapshot,
  type CompletedTask,
  type OpenTask
} from '../../../../../../shared/ra-tasks'

export type PaletteRow = {
  id: string
  title: string
  hint?: string
  keywords?: string[]
  select: () => unknown
}

type Sources = {
  places: PaletteRow[]
  commands: PaletteRow[]
  projects: PaletteRow[]
  tabs: PaletteRow[]
  agents: PaletteRow[]
  snapshot?: TaskSnapshot
  openTask: (task: OpenTask | CompletedTask) => void
  run: (task: OpenTask, agent: 'codex' | 'agy' | 'claude') => unknown
  add: (text: string) => unknown
}

// RA: keep the task above its actions so Enter cannot start the first match by accident.
export function commandResults(input: string, sources: Sources) {
  const query = input.trim()
  const groups: { heading: string; rows: PaletteRow[] }[] = []
  const group = (heading: string, rows: PaletteRow[]) => {
    if (rows.length) {
      groups.push({ heading, rows })
    }
  }
  const match = (rows: PaletteRow[]) =>
    query
      ? rows
          .map((row) => ({ row, score: defaultFilter(row.title, query, row.keywords) }))
          .filter(({ score }) => score > 0)
          .sort((a, b) => b.score - a.score)
          .map(({ row }) => row)
      : rows
  group('Places', match(sources.places))
  group(
    query ? 'Open tabs' : 'Recent tabs',
    (query ? match(sources.tabs) : sources.tabs).slice(0, 5)
  )
  if (query) {
    group('Projects', match(sources.projects))
    group('Live agents', match(sources.agents))
    const tasks = [...(sources.snapshot?.open ?? []), ...(sources.snapshot?.completed ?? [])]
    const byId = new Map(tasks.map((task) => [task.id, task]))
    group(
      'Tasks',
      match(
        tasks.map((task) => ({
          id: task.id,
          title: task.task,
          hint: taskProject(task),
          keywords: [task.id],
          select: () => sources.openTask(task)
        }))
      )
        // RA: hundreds of open tasks match one letter; only the best match gets Run rows.
        .slice(0, 8)
        .flatMap((row, index) => {
          const task = byId.get(row.id)!
          if (index > 0 || !canRunTask(task)) {
            return [row]
          }
          return [
            row,
            ...(['codex', 'agy', 'claude'] as const).map((agent) => ({
              ...row,
              id: row.id + agent,
              hint:
                agent === 'codex'
                  ? 'Run with Codex'
                  : agent === 'agy'
                    ? 'Run with agy'
                    : 'Run with Claude',
              select: () => sources.run(task, agent)
            }))
          ]
        })
    )
  }
  group('Commands', match(sources.commands))
  if (query && sources.snapshot) {
    group('New', [{ id: 'add', title: `Add task: ${query}`, select: () => sources.add(query) }])
  }
  return groups
}
