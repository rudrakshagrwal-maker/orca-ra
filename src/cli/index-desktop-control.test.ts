import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { main } from './index'
import { okFixture } from './test-fixtures'

const { callMock } = vi.hoisted(() => ({ callMock: vi.fn() }))

vi.mock('./runtime-client', async () => {
  const { createRuntimeClientModuleMock } = await import('./index-test-harness.js')
  return createRuntimeClientModuleMock({
    callMock,
    runtimeClientConstructorMock: vi.fn(),
    serveOrcaAppMock: vi.fn(),
    getDefaultUserDataPathMock: vi.fn()
  })
})

const priorExitCode = process.exitCode
beforeEach(() => {
  callMock.mockReset()
  process.exitCode = undefined
})

afterEach(() => {
  vi.restoreAllMocks()
  process.exitCode = priorExitCode
})

it('changes project icons, names and colors through the existing repo update RPC', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  callMock.mockImplementation(async (_method, { updates }) =>
    okFixture('req', { repo: { displayName: 'Orca', ...updates } })
  )

  await main(['repo', 'set-icon', 'name:Orca', '⚓', '--json'])
  expect(callMock).toHaveBeenLastCalledWith('repo.update', {
    repo: 'name:Orca',
    updates: { repoIcon: { type: 'emoji', emoji: '⚓' } }
  })
  expect(JSON.parse(String(log.mock.lastCall?.[0])).result.repo.repoIcon.emoji).toBe('⚓')

  const directory = await mkdtemp(join(tmpdir(), 'orca-cli-icon-'))
  const iconPath = join(directory, 'project.png')
  await writeFile(
    iconPath,
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRgwAAAAASUVORK5CYII=',
      'base64'
    )
  )
  try {
    await main(['repo', 'set-icon', 'name:Orca', iconPath])
  } finally {
    await unlink(iconPath)
    await rmdir(directory)
  }
  expect(callMock).toHaveBeenLastCalledWith('repo.update', {
    repo: 'name:Orca',
    updates: {
      repoIcon: {
        type: 'image',
        src: expect.stringMatching(/^data:image\/png;base64,iVBORw0KGgo/),
        source: 'upload',
        label: 'project.png'
      }
    }
  })
  expect(log).toHaveBeenLastCalledWith('Orca: project.png')

  await main(['repo', 'set-icon', 'name:Orca', 'clear'])
  await main(['repo', 'set-name', 'name:Orca', 'Orca Desktop'])
  await main(['repo', 'set-color', 'name:Orca', '#0F8'])
  expect(callMock.mock.calls.slice(-3)).toEqual([
    ['repo.update', { repo: 'name:Orca', updates: { repoIcon: null } }],
    ['repo.update', { repo: 'name:Orca', updates: { displayName: 'Orca Desktop' } }],
    ['repo.update', { repo: 'name:Orca', updates: { badgeColor: '#00ff88' } }]
  ])
})

it('reads and changes typed desktop settings and rejects a wrong enum or key', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  callMock.mockImplementation(async (_method, { key, value }) =>
    okFixture('req', { key, value: value ?? 'auto' })
  )

  await main(['settings', 'get', 'terminalGpuAcceleration'])
  expect(callMock).toHaveBeenLastCalledWith('settings.desktopGet', {
    key: 'terminalGpuAcceleration'
  })
  expect(log).toHaveBeenLastCalledWith('auto')

  await main(['settings', 'set', 'sleepIdleAgentsAfter', '10'])
  expect(callMock).toHaveBeenLastCalledWith('settings.desktopSet', {
    key: 'sleepIdleAgentsAfter',
    value: 10
  })
  expect(log).toHaveBeenLastCalledWith('10')

  await main(['settings', 'set', 'sleepIdleAgentsAfter', '30', '--json'])
  expect(JSON.parse(String(log.mock.lastCall?.[0])).error.code).toBe('invalid_argument')

  await main(['settings', 'set', 'terminalGpuAcceleration', 'true', '--json'])
  expect(JSON.parse(String(log.mock.lastCall?.[0])).error.code).toBe('invalid_argument')
  await main(['settings', 'get', 'madeUpKey', '--json'])
  expect(JSON.parse(String(log.mock.lastCall?.[0])).error.code).toBe('invalid_argument')
  expect(callMock).toHaveBeenCalledTimes(2)
})

it('routes sidebar and settings navigation through desktop actions', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  callMock.mockImplementation(async (_method, { action }) =>
    okFixture('req', { action, dispatched: true })
  )

  await main(['sidebar', 'toggle'])
  expect(callMock).toHaveBeenLastCalledWith('ui.desktopAction', { action: 'toggle-sidebar' })
  expect(log).toHaveBeenLastCalledWith('Requested sidebar toggle')

  await main(['sidebar', 'unfold', 'name:Orca'])
  expect(callMock).toHaveBeenLastCalledWith('ui.desktopAction', {
    action: 'set-project-fold',
    repo: 'name:Orca',
    open: true
  })
  await main(['sidebar', 'fold', 'folder:work'])
  expect(callMock).toHaveBeenLastCalledWith('ui.desktopAction', {
    action: 'set-project-fold',
    repo: 'folder:work',
    open: false
  })

  await main(['settings', 'open', 'appearance', '--json'])
  expect(callMock).toHaveBeenLastCalledWith('ui.desktopAction', {
    action: 'open-settings',
    pane: 'appearance'
  })
  expect(JSON.parse(String(log.mock.lastCall?.[0])).result).toEqual({
    action: 'open-settings',
    dispatched: true
  })
})

it('discovers registered actions offline and parses action arguments', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  await main(['do', '--list', '--json'])
  expect(JSON.parse(String(log.mock.lastCall?.[0])).result.actions).toContainEqual({
    id: 'tab.selectByIndex',
    title: expect.any(String),
    args: ['index']
  })
  expect(callMock).not.toHaveBeenCalled()
  callMock.mockResolvedValue(okFixture('req', { applied: true }))
  await main(['do', 'tab.selectByIndex', '--arg', 'index=2', '--json'])
  expect(callMock).toHaveBeenLastCalledWith('ui.runCommand', {
    action: 'run',
    id: 'tab.selectByIndex',
    args: { index: '2' }
  })
  await main(['do', 'tab.selectByIndex', '--arg=index=2', '--arg', 'index=3', '--json'])
  expect(JSON.parse(String(log.mock.lastCall?.[0])).error.code).toBe('invalid_argument')
  expect(callMock).toHaveBeenCalledTimes(1)
})

it('opens a named project’s Excalidraw board through the desktop', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  callMock.mockResolvedValue(okFixture('req', { opened: true }))

  await main(['do', 'app.openExcalidraw', '--arg', 'project=Orca Desktop', '--json'])

  expect(callMock).toHaveBeenLastCalledWith('ui.runCommand', {
    action: 'run',
    id: 'app.openExcalidraw',
    args: { project: 'Orca Desktop' }
  })
})

it('routes workspace snapshot, awake, scoped launch bar and pane operations', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  callMock.mockResolvedValue(okFixture('req', { applied: true }))
  await main(['snapshot', '--json'])
  expect(callMock).toHaveBeenLastCalledWith('status.snapshot', undefined, { timeoutMs: 30_000 })
  await main(['keep-awake', 'set', 'while-working', '--json'])
  expect(callMock).toHaveBeenLastCalledWith('ui.runCommand', {
    action: 'keep-awake',
    mode: 'while-working'
  })
  await main(['agent', 'open', '--project', 'Orca Core', '--json'])
  expect(callMock).toHaveBeenLastCalledWith('ui.runCommand', {
    action: 'new-agent',
    project: 'Orca Core'
  })
  await main(['panes', 'resize', '--terminal', 'term_a', '--ratio', '0.7', '--json'])
  expect(callMock).toHaveBeenLastCalledWith('terminal.tabCommand', {
    action: 'resize-pane',
    terminal: 'term_a',
    ratio: 0.7
  })
  await main([
    'panes',
    'move',
    '--terminal',
    'term_a',
    '--target',
    'term_b',
    '--direction',
    'down',
    '--json'
  ])
  expect(callMock).toHaveBeenLastCalledWith('terminal.tabCommand', {
    action: 'move-pane',
    terminal: 'term_a',
    target: 'term_b',
    direction: 'down'
  })
  await main(['panes', 'resize', '--terminal', 'term_a', '--ratio', '1', '--json'])
  expect(JSON.parse(String(log.mock.lastCall?.[0])).error.code).toBe('invalid_argument')
  expect(callMock).toHaveBeenCalledTimes(5)
})

it('uses existing terminal evidence for regex waits and agent explanations', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  callMock.mockImplementation(async (method) =>
    okFixture(
      'req',
      method === 'terminal.read'
        ? { terminal: { status: 'running', tail: ['Server ready on port 5432'] } }
        : method === 'terminal.agentStatus'
          ? { agentStatus: { handle: 'term_a', isRunningAgent: true, status: 'permission' } }
          : { terminal: { agentWait: { source: 'hook', since: 123 } } }
    )
  )
  await main(['terminal', 'wait', '--terminal', 'term_a', '--match', 'port [0-9]+', '--json'])
  expect(JSON.parse(String(log.mock.lastCall?.[0])).result.wait).toMatchObject({
    satisfied: true,
    match: 'port 5432'
  })
  await main(['agent', 'wait', '--terminal', 'term_a', '--until', 'blocked', '--json'])
  expect(JSON.parse(String(log.mock.lastCall?.[0])).result).toMatchObject({
    satisfied: true,
    agent: { state: 'permission', interactiveWait: { source: 'hook' } }
  })
  await main(['agent', 'explain', '--terminal', 'term_a', '--json'])
  expect(JSON.parse(String(log.mock.lastCall?.[0])).result.agent.reason).toContain('via hook')
})

it('formats list IDs and keeps JSON when both output flags are present', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  callMock.mockResolvedValue(
    okFixture('req', {
      terminalQuickCommands: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' }
      ]
    })
  )
  await main(['quick-command', 'list', '--quiet'])
  expect(log).toHaveBeenLastCalledWith('a\nb')
  await main(['quick-command', 'list', '--quiet', '--json'])
  expect(JSON.parse(String(log.mock.lastCall?.[0])).result.terminalQuickCommands[0]).toEqual({
    id: 'a',
    label: 'A'
  })
})

it('waits for a structured agent by the pane key returned by agent list', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  callMock.mockResolvedValue(
    okFixture('req', {
      worktrees: [
        {
          worktreeId: 'project::workspace',
          agents: [
            {
              paneKey: 'chat-pane',
              state: 'done',
              agentType: 'claude',
              mainAgent: { state: 'done', outcome: 'success' }
            }
          ]
        }
      ]
    })
  )
  await main(['agent', 'list', '--quiet'])
  expect(log).toHaveBeenLastCalledWith('chat-pane')
  await main(['agent', 'wait', '--pane', 'chat-pane', '--until', 'done', '--json'])
  expect(JSON.parse(String(log.mock.lastCall?.[0])).result).toMatchObject({
    satisfied: true,
    agent: { paneKey: 'chat-pane', state: 'done', mainAgent: { outcome: 'success' } }
  })
  expect(callMock.mock.calls.map(([method]) => method)).toEqual(['worktree.ps', 'worktree.ps'])
})

it.each([
  {
    argv: ['activity', 'set', 'off'],
    method: 'ui.runCommand',
    params: { action: 'activity', enabled: false }
  },
  {
    argv: ['activity', 'group', 'priority'],
    method: 'ui.runCommand',
    params: { action: 'activity', grouping: 'priority' }
  },
  {
    argv: ['toolbar', 'layout', 'above'],
    method: 'settings.desktopSet',
    params: { key: 'workspaceTabsLayout', value: 'above' }
  },
  {
    argv: ['painting', 'set', 'rotate'],
    method: 'ui.runCommand',
    params: { action: 'painting', name: 'rotate' }
  },
  {
    argv: ['sidebar', 'host', 'local'],
    method: 'ui.runCommand',
    params: { action: 'sidebar-host', host: 'local' }
  },
  {
    argv: ['sidebar', 'resize', '320'],
    method: 'ui.runCommand',
    params: { action: 'sidebar-resize', width: 320 }
  },
  {
    argv: ['keybindings', 'set', 'tab.rename', 'default'],
    method: 'ui.runCommand',
    params: { action: 'keybindings-set', id: 'tab.rename', bindings: null }
  },
  {
    argv: ['notify', 'Build complete', '--body', 'Checks passed'],
    method: 'ui.notify',
    params: { title: 'Build complete', body: 'Checks passed' }
  },
  {
    argv: ['project', 'group', 'rename', 'group-1', 'Ops'],
    method: 'projectGroup.update',
    params: { groupId: 'group-1', updates: { name: 'Ops' } }
  },
  {
    argv: ['quick-command', 'delete', 'quick-1'],
    method: 'settings.updateTerminalQuickCommands',
    params: { mutation: { type: 'delete', id: 'quick-1' } }
  }
])('routes $argv with its expected payload', async ({ argv, method, params }) => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  callMock.mockResolvedValue(okFixture('req', {}))
  await main([...argv, '--json'])
  expect(callMock).toHaveBeenCalledExactlyOnceWith(method, params)
  expect(process.exitCode).toBeUndefined()
})

it('projects only usage windows from the existing account read', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  callMock.mockResolvedValue(
    okFixture('req', {
      rateLimits: {
        codex: { status: 'ok', session: { usedPercent: 23, windowMinutes: 300 }, weekly: null }
      },
      codex: { accounts: [{ id: 'omitted' }] }
    })
  )
  await main(['agent', 'usage', 'codex', '--cached', '--json'])
  expect(callMock).toHaveBeenCalledExactlyOnceWith(
    'accounts.list',
    { refreshUsage: false },
    { timeoutMs: 30_000 }
  )
  expect(JSON.parse(String(log.mock.lastCall?.[0])).result).toEqual({
    agent: 'codex',
    status: 'ok',
    windows: { session: { usedPercent: 23, windowMinutes: 300 }, weekly: null },
    error: null
  })
})
