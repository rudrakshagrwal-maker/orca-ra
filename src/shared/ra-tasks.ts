export const TASK_COMPANIES = ['EV', 'SAFURE', 'A2Z', 'SIDE', 'SETUP'] as const
export const TASK_OWNERS = ['claude', 'codex', 'agy', 'RA', 'box'] as const

export type TaskCompany = (typeof TASK_COMPANIES)[number]
export type TaskOwner = (typeof TASK_OWNERS)[number]

type TaskIdentity = {
  id: string
  project?: string
  company: TaskCompany
  task: string
  owner: TaskOwner
}

export type OpenTask = TaskIdentity & {
  state: 'doing' | 'todo' | 'blocked'
  blocked_on: string
  due: string
  added: string
  files: string[]
  notes?: string
  tags?: string[]
}

export type CompletedTask = TaskIdentity & { completedAt: string }

export type TaskSnapshot = { workspacePath?: string; open: OpenTask[]; completed: CompletedTask[] }

// RA: keep CLI company codes out of project labels.
export const taskProjects = {
  EV: 'EcoValley',
  SAFURE: 'SAFURE',
  A2Z: 'A2Z Livestock',
  SIDE: 'Side-Projects',
  SETUP: 'Workspace'
} as const

export function taskProject(task: Pick<TaskIdentity, 'project' | 'company'>): string {
  return task.project?.trim() || taskProjects[task.company]
}

export function hasTaskGate(task: OpenTask): boolean {
  return task.tags?.some((tag) => tag.toLowerCase() === 'gate') ?? false
}

export function canRunTask(task: OpenTask | CompletedTask): task is OpenTask {
  return (
    'state' in task &&
    task.state === 'todo' &&
    task.owner !== 'RA' &&
    !task.blocked_on.trim() &&
    !hasTaskGate(task)
  )
}

export const DEFAULT_STARTUP_TASK_AGENT_LIMIT = 2

export type RaStartupSettings = {
  startAgentsOnOpenTasks?: boolean
  startupTaskAgentLimit?: number
  startupTaskScriptPath?: string
}

export type RaStartupTasks = {
  workspacePath: string
  tasks: OpenTask[]
  limit: number
}

export function isWaitingOnRa(task: Pick<OpenTask, 'state' | 'blocked_on'>): boolean {
  const reason = task.blocked_on.trim()
  return (
    task.state === 'blocked' &&
    /^RA\b/i.test(reason) &&
    !/^RA( \d+ Dec)?:? *(parked|paused|froze|wants setup|not now|carousels held|ship Orca later)/i.test(
      reason
    ) &&
    !/not bought/i.test(reason)
  )
}

export function needsYou(task: OpenTask): boolean {
  return task.state === 'blocked' ? isWaitingOnRa(task) : task.owner === 'RA'
}

export function canApproveTask(task: OpenTask): boolean {
  return isWaitingOnRa(task) && /^RA(['’]s)? (go\b|says\b|approv)/i.test(task.blocked_on.trim())
}

export const taskFilters = [
  'SAFURE',
  'EcoValley',
  'A2Z',
  'Surbhi Sewa',
  'Tools',
  'Side projects'
] as const
export type TaskFilter = (typeof taskFilters)[number]
export type TaskAgent = 'codex' | 'agy' | 'claude'
export type Idea = {
  id: string
  title: string
  date: string
  company: TaskCompany
  project?: TaskFilter
  status: string
  quote: string
  first_move: string
  task_title?: string
  context: string
  label: { bucket?: string; why?: string } | null
}
export type PlanTask = OpenTask & {
  lane: string
  tags: string[]
  last_note: string
  due_soon: boolean
  label: Idea['label']
}
export type PlanIdea = Idea & { lane: string; revisit: string }
export type PlansPage = { tasks: PlanTask[]; ideas: PlanIdea[]; completed: CompletedTask[] }
export const REVIEWED_TASK_ROUTES = [
  'page/today',
  'page/later',
  'page/agent',
  'page/keep',
  'page/done',
  'page/drop',
  'task/drop',
  'page/block',
  'page/approve'
] as const
export type PlanChange =
  | { route: 'task/quick' | 'seed/add'; text: string }
  | {
      route: (typeof REVIEWED_TASK_ROUTES)[number]
      id: string
      review: ReturnType<typeof reviewedTask>
      reason?: string
    }
  | { route: 'seed/park' | 'seed/reopen' | 'seed/kill'; id: string }
  | { route: 'seed/make-task'; id: string; mine: true; company: TaskCompany; project?: TaskFilter }
  | { route: 'idea/label'; id: string; bucket: 'valuable' }
  | { route: 'undo'; token: string }
export type PlanResult = { undo?: string; task_id?: string | null; warnings?: string[] }

// RA: compare these fields under the tasks.py lock before acting on a displayed row.
export function reviewedTask(task: OpenTask) {
  return [
    task.task,
    taskProject(task),
    task.owner,
    task.state,
    task.blocked_on,
    task.tags ?? [],
    task.due,
    task.notes ?? ''
  ] as const
}
type Reviewed = { id: string; expect: ReturnType<typeof reviewedTask> }
export type TaskAction =
  | { command: 'add'; task: string }
  | (Reviewed & { command: 'start'; agent: TaskAgent; approve: boolean })

export type RaTasksApi = {
  handoff: (repoId: string, enabled?: boolean) => Promise<boolean>
  getSnapshot: () => Promise<TaskSnapshot>
  getIdeas: () => Promise<Idea[]>
  getPage: () => Promise<PlansPage>
  changePage: (action: PlanChange) => Promise<PlanResult>
  claimStartup: () => Promise<RaStartupTasks | null>
  canStartAgent: () => Promise<boolean>
  run: (action: TaskAction) => Promise<void>
  onChanged: (callback: () => void) => () => void
}

// The CLI rolls its completion ledger at midnight IST.
export function taskDay(now: number): string {
  return new Date(now + 330 * 60_000).toISOString().slice(0, 10)
}
