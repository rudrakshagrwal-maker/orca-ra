// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useSidebarAgentUsage } from './use-sidebar-agent-usage'

const mocks = vi.hoisted(() => ({
  visible: true,
  settings: {} as { activeCodexManagedAccountId?: string },
  owner: {
    target: { kind: 'local' } as { kind: 'local' } | { kind: 'environment'; environmentId: string },
    wslHostDistro: null as string | null
  },
  call: vi.fn()
}))
vi.mock('@/hooks/use-window-stream-visibility', () => ({
  useWindowStreamVisible: () => mocks.visible
}))
vi.mock('@/runtime/provider-accounts/ownership/use-active-account-owner', () => ({
  useActiveAccountOwner: () => mocks.owner
}))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: mocks.call }))
vi.mock('@/store/index', () => ({
  useAppStore: (select: (state: unknown) => unknown) => select({ settings: mocks.settings })
}))

beforeEach(() => {
  vi.useFakeTimers()
  mocks.visible = true
  mocks.settings = {}
  mocks.owner = { target: { kind: 'local' }, wslHostDistro: null }
  mocks.call.mockReset().mockResolvedValue({ rateLimits: { claude: { status: 'ok' } } })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('loads usage on startup, pauses while hidden, and refreshes overdue usage when visible again', async () => {
  mocks.call.mockResolvedValue({
    rateLimits: {
      claude: { session: { usedPercent: 12 }, weekly: { usedPercent: 34 } },
      codex: { session: { usedPercent: 56 }, weekly: { usedPercent: 78 } }
    }
  })
  const { result, rerender } = renderHook(useSidebarAgentUsage)
  expect(mocks.call).not.toHaveBeenCalled()
  await act(() => vi.advanceTimersByTimeAsync(1000))
  expect(result.current).toEqual({
    claude: { session: { usedPercent: 12 }, weekly: { usedPercent: 34 } },
    codex: { session: { usedPercent: 56 }, weekly: { usedPercent: 78 } }
  })
  mocks.call.mockClear()
  mocks.visible = false
  rerender()
  await act(() => vi.advanceTimersByTimeAsync(1_800_000))
  expect(mocks.call).not.toHaveBeenCalled()
  mocks.visible = true
  rerender()
  await act(() => vi.advanceTimersByTimeAsync(0))
  expect(mocks.call).toHaveBeenCalledWith(
    { kind: 'local' },
    'accounts.list',
    { refreshUsage: true },
    expect.anything()
  )
})

it('never displays one host snapshot under another host and discards late replies', async () => {
  let resolve!: (value: unknown) => void
  mocks.call.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done
      })
  )
  const { result, rerender } = renderHook(useSidebarAgentUsage)
  await act(() => vi.advanceTimersByTimeAsync(900_000))
  mocks.owner = { target: { kind: 'environment', environmentId: 'remote-b' }, wslHostDistro: null }
  rerender()
  await act(async () => {
    resolve({ rateLimits: { claude: { status: 'ok' } } })
  })
  expect(result.current).toBeNull()
  await act(() => vi.advanceTimersByTimeAsync(900_000))
  expect(mocks.call).toHaveBeenLastCalledWith(
    { kind: 'environment', environmentId: 'remote-b' },
    'accounts.list',
    { refreshUsage: true },
    expect.anything()
  )
})

it('reads usage for the new Codex account before the next scheduled poll', async () => {
  mocks.settings = { activeCodexManagedAccountId: 'first' }
  mocks.call.mockResolvedValueOnce({ rateLimits: { codex: { session: { usedPercent: 12 } } } })
  mocks.call.mockResolvedValueOnce({ rateLimits: { codex: { session: { usedPercent: 56 } } } })
  const { result, rerender } = renderHook(useSidebarAgentUsage)
  await act(() => vi.advanceTimersByTimeAsync(1000))
  expect(result.current).toEqual({ codex: { session: { usedPercent: 12 } } })

  mocks.settings = { activeCodexManagedAccountId: 'second' }
  rerender()
  expect(result.current).toBeNull()
  await act(() => vi.advanceTimersByTimeAsync(1000))
  expect(result.current).toEqual({ codex: { session: { usedPercent: 56 } } })
})

it('reads a WSL host account from its owning desktop distro', async () => {
  mocks.owner.wslHostDistro = 'Ubuntu'
  renderHook(useSidebarAgentUsage)
  await act(() => vi.advanceTimersByTimeAsync(900_000))
  expect(mocks.call).toHaveBeenCalledWith(
    { kind: 'local' },
    'accounts.list',
    {
      refreshUsage: true,
      usageTarget: { runtime: 'wsl', wslDistro: 'Ubuntu' }
    },
    expect.anything()
  )
})
