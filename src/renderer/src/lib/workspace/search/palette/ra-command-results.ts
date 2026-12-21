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
  tabs: (PaletteRow & { worker?: boolean; agentId?: string })[]
  agents: PaletteRow[]
  snapshot?: TaskSnapshot
  openTask: (task: OpenTask | CompletedTask) => void
  run: (task: OpenTask, agent: 'codex' | 'agy' | 'claude') => unknown
  add: (text: string) => unknown
}

export function paletteTitle(title: string) {
  return title.startsWith('worker-task_') ? 'Worker' : title
}

export function paletteTab(
  label: string,
  worker: boolean,
  row?: { title: string; agentType?: string; agent?: { paneKey: string } }
) {
  const title = row?.agent || row?.agentType ? row.title : label
  return {
    title: paletteTitle(title),
    worker: worker || label.startsWith('worker-task_') || title.startsWith('worker-task_'),
    agentId: row?.agent?.paneKey
  }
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
  const match = <T extends PaletteRow>(rows: T[]) =>
    query
      ? rows
          .map((row) => ({ row, score: defaultFilter(row.title, query, row.keywords) }))
          .filter(({ score }) => score > 0)
          .sort((a, b) => b.score - a.score)
          .map(({ row }) => row)
      : rows
  const agents = query ? match(sources.agents) : []
  const agentIds = new Set(agents.map((row) => row.id))
  // Prefer the exact pane action when a search also matches its enclosing tab.
  const tabs = match(sources.tabs)
    .filter((tab) => (query ? !tab.agentId || !agentIds.has(tab.agentId) : !tab.worker))
    .slice(0, 5)
  const projects = new Set([...tabs, ...agents].map((row) => row.hint))
  const withHints = (rows: PaletteRow[]) =>
    projects.size > 1 ? rows : rows.map((row) => ({ ...row, hint: undefined }))
  if (!query) {
    group('Recent tabs', withHints(tabs))
  }
  group('Places', match(sources.places))
  if (query) {
    group('Open tabs', withHints(tabs))
    group('Projects', match(sources.projects))
    group('Live agents', withHints(agents))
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
