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

  await main(['repo', 'set-icon', 'name:Orca', 'src/renderer/src/assets/project-icons/a2z.png'])
  expect(callMock).toHaveBeenLastCalledWith('repo.update', {
    repo: 'name:Orca',
    updates: {
      repoIcon: {
        type: 'image',
        src: expect.stringMatching(/^data:image\/png;base64,iVBORw0KGgo/),
        source: 'upload',
        label: 'a2z.png'
      }
    }
  })
  expect(log).toHaveBeenLastCalledWith('Orca: a2z.png')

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
