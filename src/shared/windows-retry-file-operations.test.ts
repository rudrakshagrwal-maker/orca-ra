import type * as NodeFs from 'node:fs'
import type * as NodePromises from 'node:fs/promises'
import { afterEach, expect, it, vi } from 'vitest'
import { renameSync } from 'node:fs'
import { rename } from 'node:fs/promises'
import {
  renameFileWithWindowsRetry,
  renameFileWithWindowsRetryAsync
} from './windows-retry-file-operations'

vi.mock('node:fs', async (original) => ({
  ...(await original<typeof NodeFs>()),
  renameSync: vi.fn()
}))
vi.mock('node:fs/promises', async (original) => ({
  ...(await original<typeof NodePromises>()),
  rename: vi.fn()
}))
afterEach(() => {
  vi.resetAllMocks()
})

it.runIf(process.platform === 'win32').each(['EPERM', 'EBUSY'])(
  'retries %s and refuses to publish a superseded generation',
  async (code) => {
    const lock = Object.assign(new Error('locked'), { code })
    vi.mocked(rename).mockRejectedValueOnce(lock)
    expect(await renameFileWithWindowsRetryAsync('stage', 'live')).toBe(true)
    let current = true
    vi.mocked(renameSync).mockImplementationOnce(() => {
      current = false
      throw lock
    })
    expect(renameFileWithWindowsRetry('stage', 'live', () => current)).toBe(false)
  }
)
it('does not mask permanent errors', () => {
  vi.mocked(renameSync).mockImplementationOnce(() => {
    throw Object.assign(new Error('missing'), { code: 'ENOENT' })
  })
  expect(() => renameFileWithWindowsRetry('stage', 'live')).toThrow('missing')
})
