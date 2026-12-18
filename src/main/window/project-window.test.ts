// RA: scope is bound both to the original project and to its current live terminal.
import { EventEmitter } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'
import { allowsPane, projectPanes, projectControls } from './project-window-control'
import { isProjectPreview, registerProjectWindow } from './project-window'
import type { ProjectView } from '../../shared/project-window'

it('denies another project and revokes a leaf rebound to another terminal', () => {
  const leafId = '11111111-1111-4111-8111-111111111111'
  const panes = projectPanes({
    tabs: [
      { id: 'a', worktreeId: 'one', root: { type: 'leaf', leafId }, ptys: { [leafId]: 'first' } }
    ]
  } as unknown as ProjectView)
  const live = { ptyId: 'first', worktreeId: 'one', connected: true }
  const runtime = { resolveTerminalPane: () => live } as unknown as Parameters<typeof allowsPane>[2]
  expect(allowsPane(panes, 'first', runtime)).toBe(true)
  expect(allowsPane(panes, 'second', runtime)).toBe(false)
  live.ptyId = 'replacement'
  expect(allowsPane(panes, 'first', runtime)).toBe(false)
})

// RA: exercise the real handlers without opening an Electron window or touching the clipboard.
const { handlers, provider, publish, read } = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  provider: { canProvideAuthoritativeBufferSnapshot: () => true },
  publish: vi.fn(),
  read: vi.fn(() => 'é')
}))
vi.mock('../ipc/pty/provider/registry', () => ({
  localProvider: provider,
  resolvePtyExecutionHost: () => 'local'
}))
vi.mock('../daemon/providers/lifecycle/daemon-provider-state', () => ({
  getDaemonProvider: () => provider
}))
vi.mock('../ipc/ui', () => ({ isTrustedUIRenderer: () => true }))
vi.mock('./foreground-activation-policy', () => ({ isBackgroundLaunch: () => false }))
vi.mock('./clipboard-text-publisher', () => ({ publishClipboardText: publish }))
vi.mock('electron', () => ({
  ipcMain: { handle: handlers.set.bind(handlers), on: handlers.set.bind(handlers) },
  app: { isPackaged: true },
  clipboard: { readText: read },
  screen: {
    getCursorScreenPoint: () => ({ x: 0, y: 0 }),
    getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 800, height: 600 } })
  },
  BrowserWindow: class {
    static fromWebContents() {
      return {}
    }
    constructor() {
      return win
    }
  },
  Menu: {
    buildFromTemplate: (items: { click: () => void }[]) => ({
      popup: ({ callback }: { callback: () => void }) => {
        callback()
        items[0]!.click()
      }
    })
  }
}))
function contents(id: number) {
  return Object.assign(new EventEmitter(), {
    id,
    mainFrame: {},
    isDestroyed: () => false,
    isCrashed: () => false,
    send: vi.fn(),
    setWindowOpenHandler: vi.fn()
  })
}
const owner = contents(1)
const viewer = contents(2)
const win = Object.assign(new EventEmitter(), {
  webContents: viewer,
  isFocused: vi.fn(() => true),
  isDestroyed: () => false,
  setMenu: vi.fn(),
  show: vi.fn(),
  loadFile: vi.fn(),
  destroy: (): boolean => win.emit('closed')
})
const desktop = { sender: owner, senderFrame: owner.mainFrame }
const frame = {
  sender: viewer,
  senderFrame: viewer.mainFrame
} as unknown as Electron.IpcMainInvokeEvent
const leafId = '11111111-1111-4111-8111-111111111111'
const view = {
  id: 'project',
  tabs: ['a', 'b'].map((id) => ({
    id,
    worktreeId: 'one',
    root: { type: 'leaf', leafId },
    ptys: { [leafId]: id }
  }))
}
const live = new Set<string>()
const runtime = {
  resolveTerminalPane: (key: string) => ({
    connected: live.has(key[0]!),
    ptyId: key[0],
    worktreeId: 'one'
  })
} as unknown as Parameters<typeof registerProjectWindow>[0]
const release = vi.fn()
registerProjectWindow(runtime, release)
function call(channel: string, ...args: unknown[]) {
  return handlers.get(`project:${channel}`)!(...args)
}
async function open() {
  live.add('a')
  live.add('b')
  expect(await call('open', desktop, view, false)).toBe(true)
  call('ready', frame)
}
afterEach(() => {
  call('close', frame)
  vi.clearAllMocks()
})

it('revokes an ended shell, keeps the live tab and returns on last exit', async () => {
  await open()
  live.delete('a')
  expect(isProjectPreview(frame, 'a', runtime)).toBe(false)
  expect(isProjectPreview(frame, 'b', runtime)).toBe(true)
  call('update', desktop, view)
  expect(release).toHaveBeenCalledWith(2, 'a')
  expect(viewer.send).toHaveBeenLastCalledWith(
    'project:view',
    expect.objectContaining({ tabs: [view.tabs[1]] })
  )
  expect(projectControls('a')).toBe(false)
  expect(projectControls('b')).toBe(true)
  live.delete('b')
  call('update', desktop, view)
  expect(owner.send).toHaveBeenLastCalledWith('project:changed', null)
  expect(projectControls('b')).toBe(false)
})

it('preserves a split sibling when runtime exit races the desktop layout', async () => {
  await open()
  const other = '22222222-2222-4222-8222-222222222222'
  live.delete('b')
  call('update', desktop, {
    ...view,
    tabs: [
      {
        ...view.tabs[0],
        root: {
          type: 'split',
          first: { type: 'leaf', leafId },
          second: { type: 'leaf', leafId: other }
        },
        ptys: { [leafId]: 'a', [other]: 'b' }
      }
    ]
  })
  expect(viewer.send).toHaveBeenLastCalledWith('project:view', {
    id: 'project',
    tabs: [view.tabs[0]]
  })
  live.delete('a')
  expect(isProjectPreview(frame, 'a', runtime)).toBe(false)
  expect(owner.send).toHaveBeenLastCalledWith('project:changed', null)
})

it('allows bounded clipboard text only for the focused child top frame', async () => {
  await open()
  win.isFocused.mockReturnValue(false)
  expect(call('readClipboardText', frame, 2)).toBe('')
  await call('writeClipboardText', frame, 'hidden')
  win.isFocused.mockReturnValue(true)
  for (const other of [desktop, { sender: viewer, senderFrame: {} }]) {
    expect(call('readClipboardText', other, 2)).toBe('')
    await call('writeClipboardText', other, 'wrong frame')
  }
  expect(read).not.toHaveBeenCalled()
  expect(publish).not.toHaveBeenCalled()
  expect(call('readClipboardText', frame, 1)).toBe('')
  expect(call('readClipboardText', frame, 2)).toBe('é')
  await call('writeClipboardText', frame, 'copy')
  expect(publish).toHaveBeenCalledWith('copy')
})

it('accepts the menu click after Windows reports popup dismissal', async () => {
  live.add('a')
  live.add('b')
  expect(await call('menu', desktop, view)).toBe('open')
})
