import {
  canRunTask,
  canApproveTask,
  needsYou,
  taskProject,
  taskFilters,
  type TaskFilter,
  type Idea,
  type TaskSnapshot,
  type OpenTask,
  type CompletedTask
} from '../../../../../shared/ra-tasks'

export const sections = [
  ['Needs you', 'Only you can move these', 6],
  ['Working', 'Click one to open its agent', 8],
  ['Ready', 'Nothing starts until you press Run', 8],
  ['Ideas', 'Yours, newest first', 8],
  ['Waiting', 'On someone or something else', 4],
  ['Done today', '', 4]
] as const
type Section = (typeof sections)[number][0]
type Task = OpenTask | CompletedTask
const aliases: Record<string, TaskFilter> = {
  'EcoValley factory': 'EcoValley',
  'EcoValley expansion': 'EcoValley',
  Attendance: 'SAFURE',
  'A2Z Livestock': 'A2Z',
  Workspace: 'Tools',
  Orca: 'Tools',
  Agents: 'Tools'
}

export function projectLabel(item: Task | Idea): TaskFilter {
  const name = taskProject(item)
  return taskFilters.find((p) => p === name) ?? aliases[name] ?? 'Side projects'
}

function decision(task: OpenTask) {
  if (task.state !== 'blocked') {
    return 'do'
  }
  if (canApproveTask(task)) {
    return 'go'
  }
  return /^RA (signs|runs|does|turns|reconnects)\b/i.test(task.blocked_on.trim()) ? 'do' : 'ask'
}

function reasonFor(task: OpenTask, heading: Section) {
  let reason = task.blocked_on.trim()
  if (heading === 'Needs you') {
    if (task.state !== 'blocked') {
      return 'Only you can do this'
    }
    reason = reason
      .replace(/^RA(['’]s)?\b[: ]*(\d+ Dec:? *)?/i, '')
      .trim()
      .replace(
        /^(picks|names|signs|says|runs|does|turns|reconnects|sends|selects|approves|supplies)\b/,
        (verb) => (verb === 'does' ? 'do' : verb === 'supplies' ? 'supply' : verb.slice(0, -1))
      )
      .replace(/^go\b/i, 'Needs your go')
    if (!reason) {
      return 'Needs your decision'
    }
  } else {
    reason = reason.replace(/\bRA\b/g, 'you')
  }
  return reason.charAt(0).toUpperCase() + reason.slice(1)
}

function taskRow(task: Task) {
  const heading: Section =
    'completedAt' in task
      ? 'Done today'
      : needsYou(task)
        ? 'Needs you'
        : task.state === 'doing'
          ? 'Working'
          : canRunTask(task)
            ? 'Ready'
            : 'Waiting'
  return {
    task,
    project: projectLabel(task),
    heading,
    id: task.id,
    title: task.task,
    action: heading === 'Needs you' && 'state' in task ? decision(task) : null,
    reason: 'state' in task ? reasonFor(task, heading) : '',
    runnable: canRunTask(task) ? task : null
  }
}

function clean(text: string) {
  return text
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*|\[\[|\]\]/g, '')
    .replace(/\u2014/g, ',')
    .trim()
}
const ideaLabels = ['', 'For later', 'May be covered already', 'In motion']
function ideaRow(idea: Idea) {
  const rank = ['moving', 'in progress', 'live', 'built, not deployed', 'talking through'].includes(
    idea.status
  )
    ? 3
    : /^(gated|parked)/.test(idea.status)
      ? 1
      : idea.label?.bucket === 'drop'
        ? 2
        : 0
  const move = clean(idea.first_move).slice(0, 420)
  const title = clean(idea.title)
  const quote = clean(idea.quote)
  return {
    idea,
    project: projectLabel(idea),
    heading: 'Ideas' as const,
    id: idea.id,
    title,
    move,
    rank,
    reason: [ideaLabels[rank], quote && quote !== title ? quote : move].filter(Boolean).join(' · '),
    why: rank === 1 ? clean(idea.context).slice(0, 200) : rank === 2 ? idea.label?.why : ''
  }
}

export type PageRow = ReturnType<typeof taskRow> | ReturnType<typeof ideaRow>
export function taskGroups(snapshot: TaskSnapshot, ideas: Idea[], project?: TaskFilter) {
  const tasks = snapshot.open
    .map(taskRow)
    .sort(
      (a, b) =>
        Number(a.action === 'do') - Number(b.action === 'do') ||
        Number(b.id.slice(1)) - Number(a.id.slice(1))
    )
  const seeds = ideas
    .filter((x) => !['killed', 'rule for side projects'].includes(x.status))
    .map(ideaRow)
    .sort((a, b) => a.rank - b.rank || b.idea.date.localeCompare(a.idea.date))
  const rows: PageRow[] = [...tasks, ...seeds, ...snapshot.completed.map(taskRow)]
  const grouped = Map.groupBy(
    rows.filter((x) => !project || x.project === project),
    (row) => row.heading
  )
  return sections.map(([heading, hint, cap]) => ({
    heading,
    hint,
    cap,
    rows: grouped.get(heading) ?? []
  }))
}
