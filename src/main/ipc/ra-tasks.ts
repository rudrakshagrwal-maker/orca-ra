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
  taskFilters,
  type Idea,
  taskDay,
  type RaStartupTasks,
  type TaskSnapshot
} from '../../shared/ra-tasks'
import type { GlobalSettings } from '../../shared/global-settings-types'
import { isTrustedUIRenderer, sendToTrustedUIRenderer } from './ui'
import {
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
    z.string().max(8000)
  ])
}
const taskAction = z.discriminatedUnion('command', [
  z.object({
    command: z.literal('add'),
    task: line,
    project: project.optional()
  }),
  z.object({ command: z.literal('note'), id: taskId, text: line }),
  z.object({
    command: z.literal('start'),
    ...reviewed,
    agent: z.enum(['codex', 'agy', 'claude']),
    approve: z.boolean()
  }),
  z.object({ command: z.literal('block'), ...reviewed, reason: line }),
  z.object({ command: z.literal('unblock'), ...reviewed, answer: line }),
  z.object({ command: z.literal('done'), ...reviewed })
])

const ideaId = z.string().regex(/^[a-f0-9]{24}$/)
const company = z.enum(TASK_COMPANIES)
const ideaList = z.array(
  z.object({
    id: ideaId,
    title: z.string(),
    date: z.iso.date(),
    company,
    project: project.optional(),
    status: z.string(),
    quote: z.string(),
    first_move: z.string(),
    task_title: z.string(),
    context: z.string(),
    label: z.object({ bucket: z.string().optional(), why: z.string().optional() }).nullable()
  })
)
const ideaAction = z.discriminatedUnion('command', [
  z.object({
    command: z.literal('add'),
    text: z
      .string()
      .min(1)
      .max(8000)
      .regex(/^[^\r\n\0]+$/),
    project
  }),
  z.object({ command: z.literal('make-task'), id: ideaId, company, project, text: line }),
  z.object({ command: z.enum(['park', 'kill', 'reopen']), id: ideaId })
])
const ideaResult = z.object({
  status: z.enum(['open', 'parked', 'killed', 'moving']),
  task_id: taskId.nullable()
})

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
  startupScript?: string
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
      ...(script === ideaScript ? ['ideas'] : ['--json']),
      ...(startupScript === undefined ? ['--store', taskStore] : []),
      ...args
    ],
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

async function readTasks(): Promise<TaskSnapshot> {
  const open = await runTaskCli(['list'], taskListOutput)
  const log = await readFile(
    join(tasksDirectory, '_ledger', `${taskDay(Date.now())}-tasks.log`),
    'utf8'
  ).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') {
      return ''
    }
    throw error
  })
  const completed = parseTaskCompletionLog(log)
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
  let startupClaimed = false
  app.once('will-quit', () => {
    stopWatch?.()
    stopIdeas?.()
  })
  ipcMain.handle('raTasks:stopWatching', (event) => {
    requireTaskWindow(event, false)
    stopWatch?.()
    stopIdeas?.()
    stopWatch = stopIdeas = undefined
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
  ipcMain.handle('raTasks:getSnapshot', (event) => {
    requireTaskWindow(event)
    stopWatch ??= watchRaTaskFile(taskStore, () => sendToTrustedUIRenderer('raTasks:changed', null))
    return readTasks()
  })
  ipcMain.handle('raTasks:getIdeas', (event): Promise<Idea[]> => {
    requireTaskWindow(event)
    stopIdeas ??= watchRaTaskFile(ideaStore, () => sendToTrustedUIRenderer('raTasks:changed', null))
    return runTaskCli(['list'], ideaList, ideaScript)
  })
  ipcMain.handle('raTasks:changeIdea', async (event, raw: unknown) => {
    requireTaskWindow(event)
    const { command, ...payload } = ideaAction.parse(raw)
    await runTaskCli([command, JSON.stringify(payload)], ideaResult, ideaScript)
  })
  ipcMain.handle('raTasks:run', async (event, raw: unknown) => {
    requireTaskWindow(event)
    const parsed = taskAction.safeParse(raw)
    if (!parsed.success) {
      throw new Error('Enter a valid task action and keep task text on one line.')
    }
    const action = parsed.data
    if (action.command === 'add') {
      const names = {
        SAFURE: 'SAFURE',
        EcoValley: 'EV',
        A2Z: 'A2Z',
        'Surbhi Sewa': 'SIDE',
        Tools: 'SETUP',
        'Side projects': 'SIDE'
      }
      const target = action.project === 'Surbhi Sewa' ? ['--project', action.project] : []
      await runTaskCli(
        [
          'add',
          ...target,
          '--',
          action.project ? names[action.project] : 'auto',
          'auto',
          action.task
        ],
        taskActionOutput
      )
    } else if (action.command === 'note') {
      await runTaskCli(['note', '--', action.id, action.text], taskActionOutput)
    } else {
      const args = [action.command, '--expect', JSON.stringify(action.expect)]
      if (action.command === 'start') {
        args.push('--agent', action.agent)
        if (action.approve) {
          args.push('--approve')
        }
      }
      if (action.command === 'unblock') {
        args.push(`--answer=${action.answer}`)
      }
      args.push('--', action.id)
      if (action.command === 'block') {
        args.push(action.reason)
      }
      await runTaskCli(args, taskActionOutput)
    }
  })
}
