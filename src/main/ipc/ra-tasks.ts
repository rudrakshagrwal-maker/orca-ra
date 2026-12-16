import { app, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { access, readFile } from 'node:fs/promises'
import { freemem, homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { runProcess } from '@orca/process-host'
import { resolvePython } from './ra-python'
import { z } from 'zod'
import {
  DEFAULT_STARTUP_TASK_AGENT_LIMIT,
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
const MIN_STARTUP_FREE_MEMORY = 2 * 1024 ** 3

const taskId = z.string().regex(/^T[0-9]{3,}$/)
const line = z
  .string()
  .trim()
  .min(1)
  .max(8_000)
  .regex(/^[^\r\n]+$/)
  .refine((value) => !value.includes('\0'))
const taskAction = z.discriminatedUnion('command', [
  z.object({
    command: z.literal('add'),
    task: line
  }),
  z.object({ command: z.literal('block'), id: taskId, reason: line }),
  z.object({ command: z.enum(['start', 'done', 'release', 'unblock']), id: taskId })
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
  startupScript?: string
): Promise<T> {
  if (startupScript === undefined) {
    await access(taskStore).catch(() => {
      throw new Error('Could not read the shared Obsidian task list.')
    })
  }
  const script = startupScript ?? taskScript
  await access(script).catch(() => {
    throw new Error('Could not find the shared task CLI.')
  })
  const result = await runProcess({
    program: process.platform === 'win32' ? resolvePython() : 'python3',
    args: [
      '-X',
      'utf8',
      script,
      '--json',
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
  let startupClaimed = false
  app.once('will-quit', () => stopWatch?.())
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
  ipcMain.handle('raTasks:run', async (event, raw: unknown) => {
    requireTaskWindow(event)
    const parsed = taskAction.safeParse(raw)
    if (!parsed.success) {
      throw new Error('Enter a valid task action and keep task text on one line.')
    }
    const action = parsed.data
    if (action.command === 'add') {
      await runTaskCli(['add', '--', 'auto', 'auto', action.task], taskActionOutput)
    } else if (action.command === 'block') {
      await runTaskCli(['block', '--', action.id, action.reason], taskActionOutput)
    } else {
      await runTaskCli([action.command, action.id], taskActionOutput)
    }
  })
}
