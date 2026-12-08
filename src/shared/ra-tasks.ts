export const TASK_COMPANIES = ['EV', 'SAFURE', 'A2Z', 'SIDE', 'SETUP'] as const
export const TASK_OWNERS = ['claude', 'codex', 'agy', 'RA', 'box'] as const

export type TaskCompany = (typeof TASK_COMPANIES)[number]
export type TaskOwner = (typeof TASK_OWNERS)[number]

type TaskIdentity = {
  id: string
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
}

export type CompletedTask = TaskIdentity & { completedAt: string }

export type TaskSnapshot = { open: OpenTask[]; completed: CompletedTask[] }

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
  return task.state === 'blocked' && /^RA\b/i.test(task.blocked_on.trim())
}

export type TaskAction =
  // RA types only the text; the CLI places company and owner and tags it for Donna's triage.
  | { command: 'add'; task: string }
  | { command: 'block'; id: string; reason: string }
  | { command: 'start' | 'done' | 'release' | 'unblock'; id: string }

export type RaTasksApi = {
  getSnapshot: () => Promise<TaskSnapshot>
  claimStartup: () => Promise<RaStartupTasks | null>
  canStartAgent: () => Promise<boolean>
  run: (action: TaskAction) => Promise<void>
  onChanged: (callback: () => void) => () => void
}

// The CLI rolls its completion ledger at midnight IST.
export function taskDay(now: number): string {
  return new Date(now + 330 * 60_000).toISOString().slice(0, 10)
}
