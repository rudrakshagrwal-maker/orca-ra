// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useGlobalKeybindings } from '@/app-shell/use-global-keybindings'
import { commandResults, paletteTab } from './ra-command-results'

const state = vi.hoisted(() => ({
  settings: { terminalShortcutPolicy: 'terminal-first' },
  activeView: 'terminal',
  activeModal: 'none',
  keybindings: {},
  openModal: vi.fn()
}))
vi.mock('@/store/index', () => ({
  useAppStore: Object.assign((select: (s: typeof state) => unknown) => select(state), {
    getState: () => state
  })
}))
vi.mock('@/app-shell/app-window-chrome', () => ({ shortcutPlatform: 'win32' }))
vi.mock('@/app-shell/use-app-shortcut-actions', () => ({ useAppShortcutActions: () => ({}) }))
vi.mock('@/app-shell/chrome/workspace-tabs-chrome', () => ({}))
vi.mock('@/components/sidebar/workspace-actions/deletion/active-workspace-delete', () => ({}))
vi.mock('@/lib/notifications/terminal-shortcut-capture-notification', () => ({
  showTerminalShortcutCaptureNotification: vi.fn()
}))

it.each(['terminal-first', 'orca-first'])(
  'opens the Windows palette before xterm consumes Ctrl+K (%s)',
  (policy) => {
    state.settings.terminalShortcutPolicy = policy
    state.openModal.mockClear()
    const terminal = document.createElement('textarea')
    terminal.className = 'xterm-helper-textarea'
    document.body.append(terminal)
    terminal.focus()
    const write = vi.fn()
    terminal.addEventListener('keydown', write)
    const hook = renderHook(() =>
      useGlobalKeybindings({ layout: {} as Parameters<typeof useGlobalKeybindings>[0]['layout'] })
    )
    try {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'k',
          code: 'KeyK',
          ctrlKey: true,
          bubbles: true,
          cancelable: true
        })
      )
      expect(state.openModal).toHaveBeenCalledWith('command-palette')
      expect(write).not.toHaveBeenCalled()
    } finally {
      hook.unmount()
      terminal.remove()
    }
  }
)

it('finds places, tabs, projects, agents and task actions, then falls back to quick add', () => {
  const row = (title: string) => ({ title, id: title, select: vi.fn() })
  const task = {
    id: 'T123',
    company: 'EV',
    owner: 'codex',
    task: 'Check cartons',
    state: 'todo',
    blocked_on: '',
    due: '',
    added: '2026-12-16',
    files: []
  } as const
  const run = vi.fn()
  const add = vi.fn()
  const search = (q: string) =>
    commandResults(q, {
      places: [row('All agents'), row('Settings')],
      commands: [],
      projects: [row('EcoValley')],
      tabs: [row('Ledger')],
      agents: [row('Review')],
      snapshot: {
        open: [
          { ...task, files: [] },
          {
            ...task,
            files: [],
            id: 'T124',
            task: 'Wait for proof',
            state: 'blocked',
            blocked_on: 'RA approval'
          }
        ],
        completed: []
      },
      run,
      add,
      openTask: vi.fn()
    }).flatMap((group) => group.rows)
  expect(search('').map((row) => row.title)).toEqual(['Ledger', 'All agents', 'Settings'])
  expect(search('ecvl')[0].title).toBe('EcoValley')
  expect(search('review')[0].title).toBe('Review')
  expect(search('proof').map((row) => row.title)).toEqual(['Wait for proof', 'Add task: proof'])
  const actions = search('cartons')
  expect(actions.map((row) => row.hint)).toEqual([
    'EcoValley',
    'Run with Codex',
    'Run with agy',
    'Run with Claude',
    undefined
  ])
  expect(run).not.toHaveBeenCalled()
  actions[2].select()
  expect(run).toHaveBeenCalledWith(task, 'agy')
  search('Order bolts')[0].select()
  expect(add).toHaveBeenCalledWith('Order bolts')
})

it('keeps recent tabs in order without workers and searches them by sidebar title once', () => {
  const row = (id: string, title = id) => ({ id, title, select: vi.fn(), hint: 'Orca' })
  const agent = row('pane', 'Review changes')
  const worker = {
    ...row('worker'),
    ...paletteTab('worker-task_123', true, { title: agent.title, agent: { paneKey: agent.id } })
  }
  const ordinary = {
    ...row('tab'),
    ...paletteTab('powershell', false, { title: 'Draft', agentType: 'codex' })
  }
  const sources = {
    places: [row('Settings')],
    commands: [row('New agent')],
    tabs: [worker, ordinary, row('Notes')],
    agents: [agent],
    projects: [],
    run: vi.fn(),
    add: vi.fn(),
    openTask: vi.fn()
  }
  const recent = commandResults(' ', sources)
  expect(recent.map((group) => group.heading)).toEqual(['Recent tabs', 'Places', 'Commands'])
  expect(recent[0].rows.map(({ title, hint }) => [title, hint])).toEqual([
    ['Draft', undefined],
    ['Notes', undefined]
  ])
  recent[0].rows[0].select()
  expect(ordinary.select).toHaveBeenCalledOnce()
  const results = commandResults('review', sources).flatMap((group) => group.rows)
  expect(results.map((item) => item.title)).toEqual(['Review changes'])
  results[0].select()
  expect(agent.select).toHaveBeenCalledOnce()
  const pending = commandResults('review', { ...sources, agents: [] })
  expect(pending[0].heading).toBe('Open tabs')
  pending[0].rows[0].select()
  expect(worker.select).toHaveBeenCalledOnce()
  expect(paletteTab('worker-task_456', false)).toMatchObject({ title: 'Worker', worker: true })
  const other = { ...row('Notes'), hint: 'EcoValley' }
  const mixed = commandResults('', { ...sources, tabs: [ordinary, other] })
  expect(mixed[0].rows.map((item) => item.hint)).toEqual(['Orca', 'EcoValley'])
})

it('caps a broad search and offers Run only on the best match', () => {
  const open = Array.from({ length: 300 }, (_, i) => ({
    id: `T${i + 100}`,
    company: 'SAFURE' as const,
    owner: 'codex' as const,
    task: `Check reel ${i}`,
    state: 'todo' as const,
    blocked_on: '',
    due: '',
    added: '2026-12-16',
    files: []
  }))
  const rows = commandResults('reel', {
    places: [],
    commands: [],
    projects: [],
    tabs: [],
    agents: [],
    snapshot: { open, completed: [] },
    run: vi.fn(),
    add: vi.fn(),
    openTask: vi.fn()
  }).flatMap((group) => group.rows)
  expect(rows).toHaveLength(12)
  expect(rows.at(-1)?.title).toBe('Add task: reel')
})
