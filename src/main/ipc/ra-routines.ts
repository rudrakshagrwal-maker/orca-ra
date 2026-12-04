import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { access } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { runProcess } from '@orca/process-host'
import { resolvePython } from './ra-python'
import { z } from 'zod'
import { isTrustedUIRenderer } from './ui'

const routineScript = join(homedir(), 'Documents', 'Workspace', 'Projects', 'Agents', 'jobs', 'jobs.py')
const routineList = z.array(z.object({
  name: z.string(),
  at: z.string(),
  days: z.array(z.string()),
  state: z.string(),
  next: z.string()
}))
const routineToggle = z.object({
  name: z.string().min(1).max(256).regex(/^[^\r\n\u0000]+$/),
  enabled: z.boolean()
})

function requireRoutineWindow(event: IpcMainInvokeEvent): void {
  if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame || !isTrustedUIRenderer(event.sender)) {
    throw new Error('Routines must be opened from the main Orca window.')
  }
  if (process.platform !== 'win32') {
    throw new Error('Routines are available on the Windows desktop.')
  }
}

async function runRoutineCli(args: string[]): Promise<string> {
  await access(routineScript).catch(() => { throw new Error('Could not find the routines CLI.') })
  const result = await runProcess({
    program: resolvePython(),
    args: ['-B', '-X', 'utf8', routineScript, 'routine', ...args],
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    timeoutMs: 20_000
  })
  if (result.timedOut) throw new Error('The routines CLI timed out. Refresh to check its state.')
  if (result.code !== 0) throw new Error(result.stderr.trim() || 'The routines CLI failed.')
  return result.stdout
}

export function registerRaRoutineHandlers(): void {
  ipcMain.handle('raRoutines:list', async (event) => {
    requireRoutineWindow(event)
    return routineList.parse(JSON.parse(await runRoutineCli(['list', '--json'])))
  })
  ipcMain.handle('raRoutines:setEnabled', async (event, raw: unknown) => {
    requireRoutineWindow(event)
    const { name, enabled } = routineToggle.parse(raw)
    await runRoutineCli([enabled ? 'on' : 'off', '--', name])
  })
}
