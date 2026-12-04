import { app, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { access, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { runProcess } from '@orca/process-host'
import { resolvePython } from './ra-python'
import { z } from 'zod'
import { taskDay, type TaskSnapshot } from '../../shared/ra-tasks'
import { isTrustedUIRenderer, sendToTrustedUIRenderer } from './ui'
import {
  parseTaskCliOutput,
  parseTaskCompletionLog,
  taskActionOutput,
  taskListOutput
} from './ra-task-cli-output'
import { watchRaTaskFile } from './ra-task-file-watch'

const tasksDirectory = join(homedir(), 'Documents', 'Obsidian Vault', 'Claude')
const taskStore = join(tasksDirectory, 'Tasks.md')
const taskScript = join(
  homedir(),
  'Documents',
  'Workspace',
  'Projects',
  'Agents',
  'tasks',
  'tasks.py'
)

const taskId = z.string().regex(/^T[0-9]{3,}$/)
const line = z
  .string()
  .trim()
  .min(1)
  .max(8_000)
  .regex(/^[^\r\n\u0000]+$/)
const taskAction = z.discriminatedUnion('command', [
  z.object({
    command: z.literal('add'),
    task: line
  }),
  z.object({ command: z.literal('block'), id: taskId, reason: line }),
  z.object({ command: z.enum(['start', 'done', 'release', 'unblock']), id: taskId })
])

function requireTaskWindow(event: IpcMainInvokeEvent): void {
  if (
    !event.senderFrame ||
    event.senderFrame !== event.sender.mainFrame ||
    !isTrustedUIRenderer(event.sender)
  ) {
    throw new Error('Shared tasks must be opened from the main Orca window.')
  }
  if (process.platform !== 'win32') {
    throw new Error('The shared task CLI is available on the Windows desktop.')
  }
}

async function runTaskCli<T>(args: string[], schema: z.ZodType<T>): Promise<T> {
  await access(taskStore).catch(() => {
    throw new Error('Could not read the shared Obsidian task list.')
  })
  await access(taskScript).catch(() => {
    throw new Error('Could not find the shared task CLI.')
  })
  const result = await runProcess({
    program: resolvePython(),
    args: ['-X', 'utf8', taskScript, '--json', '--store', taskStore, ...args],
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
  return { open: open.filter((task) => !completedIds.has(task.id)), completed }
}

export function registerRaTaskHandlers(): void {
  let stopWatch: (() => void) | undefined
  app.once('will-quit', () => stopWatch?.())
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
