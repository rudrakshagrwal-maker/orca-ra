import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import type * as NodeOs from 'node:os'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { IpcMainInvokeEvent } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GlobalSettings } from '../../shared/global-settings-types'

const state = vi.hoisted(() => ({
  home: '',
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

describe('raTasks:claimStartup', () => {
  const savedHeadless = process.env.ORCA_E2E_HEADLESS
  const savedHeadful = process.env.ORCA_E2E_HEADFUL

  beforeEach(async () => {
    vi.resetModules()
    state.handlers.clear()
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
