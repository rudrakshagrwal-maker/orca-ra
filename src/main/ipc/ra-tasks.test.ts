import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import type * as NodeOs from 'node:os'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { IpcMainInvokeEvent } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GlobalSettings } from '../../shared/global-settings-types'

const state = vi.hoisted(() => ({
  home: '',
  run: vi.fn(),
  handlers: new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>()
}))

vi.mock('node:os', async (importOriginal) => {
  const actual = await importOriginal<typeof NodeOs>()
  return {
    ...actual,
    homedir: () => state.home,
    freemem: () => 4 * 1024 ** 3
  }
})

vi.mock('@orca/process-host', () => ({ runProcess: state.run }))
vi.mock('electron', () => ({
  app: { once: vi.fn() },
  ipcMain: {
    handle: (channel: string, fn: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown) => {
      state.handlers.set(channel, fn)
    }
  }
}))

vi.mock('./ui', () => ({
  isTrustedUIRenderer: () => true,
  sendToTrustedUIRenderer: vi.fn()
}))

const trustedFrame = {}
const trustedEvent = {
  senderFrame: trustedFrame,
  sender: { mainFrame: trustedFrame }
} as unknown as IpcMainInvokeEvent

describe('RA tasks', () => {
  const savedHeadless = process.env.ORCA_E2E_HEADLESS
  const savedHeadful = process.env.ORCA_E2E_HEADFUL

  beforeEach(async () => {
    vi.resetModules()
    state.handlers.clear()
    state.run.mockReset()
    state.home = await mkdtemp(join(tmpdir(), 'orca-ra-tasks-home-'))
    delete process.env.ORCA_E2E_HEADLESS
    delete process.env.ORCA_E2E_HEADFUL
  })

  afterEach(async () => {
    if (savedHeadless === undefined) {
      delete process.env.ORCA_E2E_HEADLESS
    } else {
      process.env.ORCA_E2E_HEADLESS = savedHeadless
    }
    if (savedHeadful === undefined) {
      delete process.env.ORCA_E2E_HEADFUL
    } else {
      process.env.ORCA_E2E_HEADFUL = savedHeadful
    }
    if (state.home) {
      await rm(state.home, { recursive: true, force: true })
    }
  })

  async function pageHandlers() {
    const root = join(state.home, 'Documents')
    const scripts = join(root, 'Workspace', 'Projects', 'Agents')
    const vault = join(root, 'Obsidian Vault', 'Claude')
    for (const [folder, name] of [
      [join(scripts, 'plans'), 'serve.py'],
      [join(scripts, 'tasks'), 'tasks.py'],
      [vault, 'Tasks.md'],
      [join(vault, 'Ideas'), 'Seeds.md']
    ] as const) {
      await mkdir(folder, { recursive: true })
      await writeFile(join(folder, name), '')
    }
    const { registerRaTaskHandlers } = await import('./ra-tasks')
    registerRaTaskHandlers(() => undefined)
    return (name: string, action?: unknown) =>
      state.handlers.get(`raTasks:${name}`)!(trustedEvent, action)
  }
  const row = {
    id: 'T234',
    company: 'EV',
    project: 'EcoValley',
    owner: 'codex',
    task: 'Review label',
    state: 'todo',
    blocked_on: '',
    tags: ['gate'],
    added: '2026-12-20',
    files: [],
    due: ''
  }
  const returned = (value: unknown) =>
    state.run.mockResolvedValueOnce({ code: 0, stdout: JSON.stringify(value) })
  it.skipIf(process.platform !== 'win32')(
    'denies a tag-only gate at launch and locks the reviewed row when ready',
    async () => {
      const invoke = await pageHandlers()
      const launch = {
        command: 'start',
        id: row.id,
        agent: 'codex',
        approve: false,
        expect: ['Review label', 'EcoValley', 'codex', 'todo', '', [], '', 'first']
      }
      returned({ ...row, notes: 'first' })
      await expect(
        invoke('run', {
          ...launch,
          expect: ['Review label', 'EcoValley', 'codex', 'todo', '', ['gate'], '', 'first']
        })
      ).rejects.toThrow('Review')
      const ready = { ...row, tags: [], priority: 4, notes: 'first' }
      returned({ ...ready, notes: 'updated' })
      await expect(invoke('run', launch)).rejects.toThrow('changed')
      returned(ready)
      returned({ ...ready, state: 'doing' })
      await invoke('run', launch)
      const args = state.run.mock.calls.at(-1)![0].args
      expect(JSON.parse(args[args.indexOf('--expect') + 1])).toEqual([
        'Review label',
        'EcoValley',
        'codex',
        'todo',
        '',
        [],
        '',
        'first'
      ])
    }
  )
  it.skipIf(process.platform !== 'win32')(
    'drops a running task only against the displayed row',
    async () => {
      const invoke = await pageHandlers()
      const review = ['Review label', 'EcoValley', 'codex', 'doing', '', [], '', '']
      returned({ ...row, state: 'dropped' })
      await expect(
        invoke('changePage', { route: 'task/drop', id: row.id, review })
      ).resolves.toEqual({ task_id: 'T234' })
      expect(state.run.mock.calls[0][0].args.slice(-4)).toEqual([
        'drop',
        'T234',
        '--expect',
        JSON.stringify(review)
      ])
    }
  )
  it.skipIf(process.platform !== 'win32')(
    'reads the Python lane and restores only the last main-process record',
    async () => {
      const invoke = await pageHandlers()
      returned({
        tasks: [
          {
            ...row,
            text: row.task,
            notes: 'First\nSecond',
            due: '2026-12-27',
            status: 'todo',
            lane: 'old',
            due_soon: false,
            label: null,
            last_note: ''
          }
        ],
        ideas: []
      })
      await expect(invoke('getPage')).resolves.toMatchObject({
        tasks: [
          {
            task: 'Review label',
            lane: 'old',
            tags: ['gate'],
            notes: 'First\nSecond',
            due: '2026-12-27'
          }
        ]
      })
      invoke('stopWatching')
      const entry = { token: 'a'.repeat(32), kind: 'task', before: row }
      returned({ entry, task_id: row.id, warnings: [] })
      const change = {
        route: 'page/approve',
        id: 'T234',
        review: [
          'Review label',
          'EcoValley',
          'codex',
          'todo',
          '',
          ['gate'],
          '2026-12-27',
          'First\nSecond'
        ]
      }
      await expect(invoke('changePage', change)).resolves.toEqual({
        undo: entry.token,
        task_id: 'T234',
        warnings: []
      })
      expect(JSON.parse(state.run.mock.calls.at(-1)![0].input)).toEqual(change)
      const undo = { route: 'undo', token: entry.token }
      returned({ entry: null, task_id: null, warnings: [] })
      await invoke('changePage', { ...undo, entry: { kind: 'quick', id: 'T001' } })
      expect(JSON.parse(state.run.mock.calls.at(-1)![0].input)).toEqual({ ...undo, entry })
      await expect(invoke('changePage', undo)).rejects.toThrow('replaced')
    }
  )

  it('returns null when Documents/Workspace does not exist in the home directory', async () => {
    const { registerRaTaskHandlers } = await import('./ra-tasks')
    registerRaTaskHandlers(() => ({ startupTaskAgentLimit: 0 }) as GlobalSettings)
    const claim = state.handlers.get('raTasks:claimStartup')!
    await expect(claim(trustedEvent)).resolves.toBeNull()
  })

  it.each(['ORCA_E2E_HEADLESS', 'ORCA_E2E_HEADFUL'] as const)(
    'returns null during E2E runs (%s=1) even when Documents/Workspace exists',
    async (envVar) => {
      await mkdir(join(state.home, 'Documents', 'Workspace'), { recursive: true })
      process.env[envVar] = '1'
      const { registerRaTaskHandlers } = await import('./ra-tasks')
      registerRaTaskHandlers(() => ({ startupTaskAgentLimit: 0 }) as GlobalSettings)
      const claim = state.handlers.get('raTasks:claimStartup')!
      await expect(claim(trustedEvent)).resolves.toBeNull()
    }
  )

  it('claims startup once when Documents/Workspace exists outside E2E', async () => {
    const expectedWorkspace = join(state.home, 'Documents', 'Workspace')
    await mkdir(expectedWorkspace, { recursive: true })
    const { registerRaTaskHandlers } = await import('./ra-tasks')
    registerRaTaskHandlers(() => ({ startupTaskAgentLimit: 0 }) as GlobalSettings)
    const claim = state.handlers.get('raTasks:claimStartup')!
    await expect(claim(trustedEvent)).resolves.toEqual({
      workspacePath: expectedWorkspace,
      tasks: [],
      limit: 0
    })
    await expect(claim(trustedEvent)).resolves.toBeNull()
  })
})
