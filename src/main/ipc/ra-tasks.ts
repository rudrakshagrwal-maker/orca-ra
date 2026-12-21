import { app, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { access, readFile } from 'node:fs/promises'
import { freemem, homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { runProcess } from '@orca/process-host'
import { resolvePython } from './ra-python'
import { z } from 'zod'
import {
  DEFAULT_STARTUP_TASK_AGENT_LIMIT,
  TASK_COMPANIES,
  TASK_OWNERS,
  REVIEWED_TASK_ROUTES,
  taskFilters,
  canApproveTask,
  canRunTask,
  reviewedTask,
  type PlansPage,
  type PlanResult,
  taskDay,
  type RaStartupTasks,
  type TaskSnapshot
} from '../../shared/ra-tasks'
import type { GlobalSettings } from '../../shared/global-settings-types'
import { isTrustedUIRenderer, sendToTrustedUIRenderer } from './ui'
import {
  launchTaskOutput,
  ideaId,
  pageOutput,
  changeOutput,
  parseTaskCliOutput,
  parseTaskCompletionLog,
  taskActionOutput,
  taskListOutput
} from './ra-task-cli-output'
import type { Repo } from '../../shared/repo-types'
import { isRepoOnCatalogHost } from '../../shared/execution-host'
import { taskHandoff } from './ra-task-handoff'
import { watchRaTaskFile } from './ra-task-file-watch'

const tasksDirectory = join(homedir(), 'Documents', 'Obsidian Vault', 'Claude')
const taskStore = join(tasksDirectory, 'Tasks.md')
const workspacePath = join(homedir(), 'Documents', 'Workspace')
const taskScript = join(workspacePath, 'Projects', 'Agents', 'tasks', 'tasks.py')
const ideaScript = join(workspacePath, 'Projects', 'Agents', 'plans', 'serve.py')
const ideaStore = join(tasksDirectory, 'Ideas', 'Seeds.md')
const MIN_STARTUP_FREE_MEMORY = 2 * 1024 ** 3

const taskId = z.string().regex(/^T[0-9]{3,}$/)
const line = z
  .string()
  .trim()
  .min(1)
  .max(8_000)
  .regex(/^[^\r\n]+$/)
  .refine((value) => !value.includes('\0'))
const project = z.enum(taskFilters)
const reviewed = {
  id: taskId,
  expect: z.tuple([
    line,
    line,
    z.enum(TASK_OWNERS),
    z.enum(['doing', 'todo', 'blocked']),
    z.string().max(8000),
    z.array(z.string()),
    z.string(),
    z.string()
  ])
}
const taskAction = z.discriminatedUnion('command', [
  z.object({ command: z.literal('add'), task: line }),
  z.object({
    command: z.literal('start'),
    ...reviewed,
    agent: z.enum(['codex', 'agy', 'claude']),
    approve: z.boolean()
  })
])
const pageChange = z.discriminatedUnion('route', [
  z.object({ route: z.enum(['task/quick', 'seed/add']), text: line }),
  z.object({
    route: z.enum(REVIEWED_TASK_ROUTES),
    id: taskId,
    review: reviewed.expect,
    reason: line.optional()
  }),
  z.object({ route: z.enum(['seed/park', 'seed/kill', 'seed/reopen']), id: ideaId }),
  z.object({
    route: z.literal('seed/make-task'),
    id: ideaId,
    company: z.enum(TASK_COMPANIES),
    project: project.optional(),
    mine: z.literal(true)
  }),
  z.object({ route: z.literal('idea/label'), id: ideaId, bucket: z.literal('valuable') }),
  z.object({ route: z.literal('undo'), token: z.string().regex(/^[a-f0-9]{32}$/) })
])
function requireTaskWindow(event: IpcMainInvokeEvent, windowsOnly = true): void {
  if (
    !event.senderFrame ||
    event.senderFrame !== event.sender.mainFrame ||
    !isTrustedUIRenderer(event.sender)
  ) {
    throw new Error('Shared tasks must be opened from the main Orca window.')
  }
  if (windowsOnly && process.platform !== 'win32') {
    throw new Error('The shared task CLI is available on the Windows desktop.')
  }
}

async function runTaskCli<T>(
  args: string[],
  schema: z.ZodType<T>,
  startupScript?: string,
  input?: string
): Promise<T> {
  const script = startupScript ?? taskScript
  if (startupScript === undefined) {
    await access(taskStore).catch(() => {
      throw new Error('Could not read the shared Obsidian task list.')
    })
  }
  await access(script).catch(() => {
    throw new Error(script === ideaScript ? 'Could not find serve.py.' : 'Could not find tasks.py.')
  })
  const result = await runProcess({
    program: process.platform === 'win32' ? resolvePython() : 'python3',
    args: [
      '-X',
      'utf8',
      '-B',
      script,
      ...(script === ideaScript ? ['page'] : ['--json']),
      ...(startupScript === undefined ? ['--store', taskStore] : []),
      ...args
    ],
    input,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    timeoutMs: 20_000
  }).catch(() => {
    throw new Error('Could not launch the shared task CLI with Python.')
  })
  if (result.timedOut) {
    throw new Error('The shared task CLI timed out. Refresh to check the current state.')
  }
  return parseTaskCliOutput(result.stdout, result.code, schema, result.stderr)
}

async function readCompleted() {
  const log = await readFile(
    join(tasksDirectory, '_ledger', `${taskDay(Date.now())}-tasks.log`),
    'utf8'
  ).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') {
      return ''
    }
    throw error
  })
  return parseTaskCompletionLog(log)
}

async function readTasks(): Promise<TaskSnapshot> {
  const open = await runTaskCli(['list'], taskListOutput)
  const completed = await readCompleted()
  const completedIds = new Set(completed.map((task) => task.id))
  return { workspacePath, open: open.filter((task) => !completedIds.has(task.id)), completed }
}

export function registerRaTaskHandlers(
  readSettings: () => GlobalSettings | undefined,
  getRepo?: (id: string) => Repo | null | undefined
): void {
  // RA: only the main process resolves the registered local project path.
  ipcMain.handle('raTasks:handoff', (event, id: unknown, enabled: unknown) => {
    requireTaskWindow(event, false)
    const repo = getRepo?.(z.string().min(1).parse(id))
    if (!repo || !isRepoOnCatalogHost(repo)) {
      throw new Error('Choose a local project.')
    }
    return taskHandoff(repo.path, z.boolean().optional().parse(enabled))
  })
  let stopWatch: (() => void) | undefined
  let stopIdeas: (() => void) | undefined
  let stopLabels: (() => void) | undefined
  let startupClaimed = false
  function stopWatching() {
    stopWatch?.()
    stopIdeas?.()
    stopLabels?.()
    stopWatch = stopIdeas = stopLabels = undefined
  }
  app.once('will-quit', stopWatching)
  ipcMain.handle('raTasks:stopWatching', (event) => {
    requireTaskWindow(event, false)
    stopWatching()
  })
  ipcMain.handle('raTasks:claimStartup', async (event): Promise<RaStartupTasks | null> => {
    requireTaskWindow(event, false)
    if (
      startupClaimed ||
      process.env.ORCA_E2E_HEADLESS === '1' ||
      process.env.ORCA_E2E_HEADFUL === '1'
    ) {
      return null
    }
    startupClaimed = true
    const workspaceExists = await access(workspacePath).then(
      () => true,
      () => false
    )
    if (!workspaceExists) {
      return null
    }
    const settings = readSettings()
    const configuredLimit = settings?.startupTaskAgentLimit ?? DEFAULT_STARTUP_TASK_AGENT_LIMIT
    const limit =
      Number.isSafeInteger(configuredLimit) && configuredLimit >= 0
        ? configuredLimit
        : DEFAULT_STARTUP_TASK_AGENT_LIMIT
    const script = settings?.startupTaskScriptPath?.trim() || taskScript
    const tasks =
      settings?.startAgentsOnOpenTasks !== false &&
      limit > 0 &&
      freemem() >= MIN_STARTUP_FREE_MEMORY &&
      isAbsolute(script)
        ? await runTaskCli(['list'], taskListOutput, script).catch(() => [])
        : []
    return { workspacePath, tasks, limit }
  })
  ipcMain.handle('raTasks:canStartAgent', (event) => {
    requireTaskWindow(event, false)
    return readSettings()?.startAgentsOnOpenTasks !== false && freemem() >= MIN_STARTUP_FREE_MEMORY
  })
  const changed = () => sendToTrustedUIRenderer('raTasks:changed', null)
  ipcMain.handle('raTasks:getSnapshot', (event) => {
    requireTaskWindow(event)
    stopWatch ??= watchRaTaskFile(taskStore, changed)
    return readTasks()
  })
  const getPage = async (event: IpcMainInvokeEvent): Promise<PlansPage> => {
    requireTaskWindow(event)
    stopWatch ??= watchRaTaskFile(taskStore, changed)
    stopIdeas ??= watchRaTaskFile(ideaStore, changed)
    stopLabels ??= watchRaTaskFile(
      join(workspacePath, 'Projects', 'Agents', 'plans', 'labels.json'),
      changed
    )
    await access(taskStore)
    const page = await runTaskCli([], pageOutput, ideaScript, JSON.stringify({ route: 'list' }))
    return { ...page, completed: await readCompleted() }
  }
  ipcMain.handle('raTasks:getPage', getPage)
  ipcMain.handle('raTasks:getIdeas', async (event) => (await getPage(event)).ideas)

  // Only main holds the before/after records. A renderer can return the last token once.
  let undo: z.infer<typeof changeOutput>['entry'] = null
  let saving = false
  const changePage = async (event: IpcMainInvokeEvent, raw: unknown): Promise<PlanResult> => {
    requireTaskWindow(event)
    const action = pageChange.parse(raw)
    if (saving) {
      throw new Error('A change is still saving.')
    }
    if (action.route === 'undo' && action.token !== undo?.token) {
      throw new Error('Another change replaced this Undo.')
    }
    saving = true
    try {
      // Plans denies edits to running tasks. Explicit Delete drops the reviewed row only.
      if (action.route === 'task/drop') {
        await runTaskCli(
          ['drop', action.id, '--expect', JSON.stringify(action.review)],
          z.object({ state: z.literal('dropped') })
        )
        undo = null
        return { task_id: action.id }
      }
      await Promise.all([access(taskStore), access(ideaStore)])
      const input = action.route === 'undo' ? { ...action, entry: undo } : action
      const result = await runTaskCli([], changeOutput, ideaScript, JSON.stringify(input))
      undo = result.entry
      return { undo: undo?.token, task_id: result.task_id, warnings: result.warnings }
    } finally {
      saving = false
    }
  }
  ipcMain.handle('raTasks:changePage', changePage)
  ipcMain.handle('raTasks:run', async (event, raw: unknown) => {
    requireTaskWindow(event)
    const action = taskAction.parse(raw)
    if (action.command === 'add') {
      await changePage(event, { route: 'task/quick', text: action.task })
      return
    }
    const current = await runTaskCli(['show', action.id], launchTaskOutput)
    if (JSON.stringify(reviewedTask(current)) !== JSON.stringify(action.expect)) {
      throw new Error('This task changed. Review it again.')
    }
    if (!(action.approve ? canApproveTask(current) : canRunTask(current))) {
      throw new Error('Review this task before starting an agent.')
    }
    const args = ['start', '--expect', JSON.stringify(action.expect), '--agent', action.agent]
    if (action.approve) {
      args.push('--approve')
    }
    await runTaskCli([...args, '--', action.id], taskActionOutput)
  })
}
