/** Verify which closeTerminalTab callers reach running-process confirmation (#10142). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const {
  closeWebRuntimeSessionTabMock,
  getStateMock,
  inspectRuntimeTerminalProcessMock,
  isWebRuntimeSessionActiveMock,
  requestPinnedTabCloseConfirmMock,
  resolveHostSessionTabIdForWebSessionTabMock
} = vi.hoisted(() => ({
  closeWebRuntimeSessionTabMock: vi.fn(),
  getStateMock: vi.fn(),
  inspectRuntimeTerminalProcessMock: vi.fn(),
  isWebRuntimeSessionActiveMock: vi.fn(() => false),
  requestPinnedTabCloseConfirmMock: vi.fn(),
  resolveHostSessionTabIdForWebSessionTabMock: vi.fn<() => string | null>(() => null)
}))

vi.mock('@/store', () => ({
  useAppStore: { getState: getStateMock }
}))

vi.mock('@/runtime/web-session-tabs-sync/actions/web-runtime-session-tab-lifecycle', () => ({
  activateWebRuntimeSessionTab: vi.fn(),
  closeWebRuntimeSessionTab: closeWebRuntimeSessionTabMock
}))
vi.mock('@/runtime/hosted-terminals/creation/web-runtime-terminal-creation', () => ({
  createWebRuntimeSessionTerminal: vi.fn()
}))
vi.mock('@/runtime/web-session-tabs-sync/identity/web-runtime-session-environment', () => ({
  isWebRuntimeSessionActive: isWebRuntimeSessionActiveMock
}))
vi.mock('../../../../shared/workspace-layout/terminal-surface-id', () => ({
  isWebTerminalSurfaceTabId: vi.fn(() => false),
  toHostSessionTabId: vi.fn((tabId: string) => tabId)
}))

vi.mock('@/runtime/web-session-tabs-sync/tracking-lifecycle', () => ({
  getLatestWebSessionTabsPublicationEpoch: vi.fn(() => 'epoch-1')
}))
vi.mock('@/runtime/web-session-tabs-sync/tracking-mappings', () => ({
  resolveHostSessionTabIdForWebSessionTab: resolveHostSessionTabIdForWebSessionTabMock
}))

vi.mock('@/runtime/hosted-terminals/inspection/runtime-terminal-process-inspection', () => ({
  inspectRuntimeTerminalProcess: inspectRuntimeTerminalProcessMock
}))

import { useRunningTerminalCloseConfirmStore } from '@/store/slices/tabs/closing/running-terminal-close-confirm'
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: vi.fn() }))
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { closeOtherTerminalTabs, closeTerminalTab } from './terminal-tab-actions'
import { terminalOwnerRows } from './terminal-tab-owner-rows.test-fixture'

const LEAF = '33333333-3333-4333-8333-333333333333'

const closeTab = vi.fn()

function busyTabState(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    settings: {
      activeRuntimeEnvironmentId: null,
      confirmClosePinnedTab: true,
      workerTabsShown: true
    },
    ...terminalOwnerRows(null),
    tabsByWorktree: { 'wt-1': [{ id: 'tab-busy' }, { id: 'tab-other' }] },
    unifiedTabsByWorktree: {
      'wt-1': [
        {
          id: 'tab-busy',
          entityId: 'tab-busy',
          contentType: 'terminal',
          isPinned: false,
          label: 'dev server'
        },
        { id: 'tab-other', entityId: 'tab-other', contentType: 'terminal', isPinned: false }
      ]
    },
    ptyIdsByTabId: { 'tab-busy': ['pty-busy'] },
    terminalLayoutsByTabId: { 'tab-busy': { ptyIdsByLeafId: { [LEAF]: 'pty-busy' } } },
    agentStatusByPaneKey: {},
    openFiles: [],
    browserTabsByWorktree: {},
    activeWorktreeId: 'wt-1',
    activeTabId: 'tab-busy',
    closeTab,
    requestPinnedTabCloseConfirm: requestPinnedTabCloseConfirmMock,
    setActiveTab: vi.fn(),
    setActiveFile: vi.fn(),
    setActiveTabType: vi.fn(),
    setActiveBrowserTab: vi.fn(),
    setActiveWorktree: vi.fn(),
    ...overrides
  }
}

function visibleRequest() {
  return useRunningTerminalCloseConfirmStore.getState().runningTerminalCloseConfirm
}

// Flush generously across inspect, batch-join, and deadline await boundaries.
async function settleProbe(): Promise<void> {
  for (let tick = 0; tick < 12; tick += 1) {
    await Promise.resolve()
  }
}

describe('closeTerminalTab running-process confirmation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getStateMock.mockReturnValue(busyTabState())
    isWebRuntimeSessionActiveMock.mockReturnValue(false)
    resolveHostSessionTabIdForWebSessionTabMock.mockReturnValue(null)
    inspectRuntimeTerminalProcessMock.mockResolvedValue({
      foregroundProcess: 'npm',
      hasChildProcesses: true
    })
  })

  afterEach(() => {
    const store = useRunningTerminalCloseConfirmStore.getState()
    while (visibleRequest()) {
      store.dismissRunningTerminalClose()
    }
  })

  it.each(['cancel', 'confirm', 'others', 'cancel others'] as const)(
    'closes a mixed split only after consent: %s',
    async (action) => {
      const second = '11111111-1111-4111-8111-111111111111'
      const state = busyTabState({
        terminalLayoutsByTabId: {
          'tab-busy': {
            root: {
              type: 'split',
              first: { type: 'leaf', leafId: LEAF },
              second: { type: 'leaf', leafId: second }
            },
            ptyIdsByLeafId: { [LEAF]: 'pty-busy', [second]: 'pty-shell' }
          }
        },
        ptyIdsByTabId: { 'tab-busy': ['pty-busy', 'pty-shell'] },
        runtimeAgentOrchestrationByPaneKey: {
          [`tab-busy:${LEAF}`]: { dispatchId: 'ctx', dispatchStatus: 'dispatched' }
        }
      })
      getStateMock.mockReturnValue(state)
      vi.mocked(callRuntimeRpc).mockResolvedValue({
        dispatchId: 'ctx',
        state: 'stopped',
        processAction: 'closed_agent_terminal'
      })
      if (action.endsWith('others')) {
        closeOtherTerminalTabs('tab-other', 'wt-1')
      } else {
        closeTerminalTab('tab-busy', { reason: 'user' })
      }
      await settleProbe()
      expect(callRuntimeRpc).not.toHaveBeenCalled()
      expect(visibleRequest()).toBeTruthy()
      if (action.startsWith('cancel')) {
        useRunningTerminalCloseConfirmStore.getState().dismissRunningTerminalClose()
        await settleProbe()
        expect(callRuntimeRpc).not.toHaveBeenCalled()
        expect(closeTab).not.toHaveBeenCalled()
        return
      }
      useRunningTerminalCloseConfirmStore.getState().confirmRunningTerminalClose()
      await settleProbe()
      expect(callRuntimeRpc).toHaveBeenCalledExactlyOnceWith(
        { kind: 'local' },
        'orchestration.workerStop',
        { dispatch: 'ctx' }
      )
      expect(closeTab).toHaveBeenCalledExactlyOnceWith(
        'tab-busy',
        expect.objectContaining({ allowWorkerRetirement: true })
      )
      expect(visibleRequest()).toBeNull()
    }
  )

  it('keeps the tab and runs onCancel when the confirmation is dismissed', async () => {
    const onCancel = vi.fn()
    const onClosed = vi.fn()

    closeTerminalTab('tab-busy', { reason: 'user', onCancel, onClosed })
    await settleProbe()
    useRunningTerminalCloseConfirmStore.getState().dismissRunningTerminalClose()

    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onClosed).not.toHaveBeenCalled()
    expect(closeTab).not.toHaveBeenCalled()
  })

  it.each([
    { panes: ['pty-busy'], asks: false },
    { panes: ['pty-busy', 'pty-dev'], asks: true }
  ])('asks about running work only outside the consented PTY: $panes', async ({ panes, asks }) => {
    getStateMock.mockReturnValue(
      busyTabState({
        ptyIdsByTabId: { 'tab-busy': panes },
        terminalLayoutsByTabId: {
          'tab-busy': { ptyIdsByLeafId: Object.fromEntries(panes.map((id) => [id, id])) }
        }
      })
    )
    const beforeClose = vi.fn(() => true)
    closeTerminalTab('tab-busy', { reason: 'user', consentedPtyId: 'pty-busy', beforeClose })
    await settleProbe()
    expect(visibleRequest() ? visibleRequest()?.copyKind : null).toBe(asks ? 'command' : null)
    expect(inspectRuntimeTerminalProcessMock).toHaveBeenCalledTimes(asks ? 1 : 0)
    if (asks) {
      useRunningTerminalCloseConfirmStore.getState().confirmRunningTerminalClose()
    }
    expect(beforeClose).toHaveBeenCalledOnce()
    expect(closeTab).toHaveBeenCalledOnce()
  })

  it('starts exit observation only after ordinary close consent and can veto a stale close', async () => {
    const beforeClose = vi.fn(() => false)
    const onCancel = vi.fn()
    closeTerminalTab('tab-busy', { reason: 'user', beforeClose, onCancel })
    await settleProbe()
    expect(beforeClose).not.toHaveBeenCalled()
    useRunningTerminalCloseConfirmStore.getState().confirmRunningTerminalClose()
    expect(beforeClose).toHaveBeenCalledOnce()
    expect(onCancel).toHaveBeenCalledOnce()
    expect(closeTab).not.toHaveBeenCalled()
  })

  it('shows only the pinned dialog for a pinned busy tab, and its confirm does not probe', () => {
    const state = busyTabState()
    ;(state.unifiedTabsByWorktree as Record<string, { isPinned: boolean }[]>)[
      'wt-1'
    ]![0]!.isPinned = true
    getStateMock.mockReturnValue(state)

    closeTerminalTab('tab-busy', { reason: 'user' })

    expect(requestPinnedTabCloseConfirmMock).toHaveBeenCalledTimes(1)
    expect(inspectRuntimeTerminalProcessMock).not.toHaveBeenCalled()

    const onConfirm = requestPinnedTabCloseConfirmMock.mock.calls[0]![0].onConfirm as () => void
    onConfirm()

    expect(inspectRuntimeTerminalProcessMock).not.toHaveBeenCalled()
    expect(closeTab).toHaveBeenCalledWith('tab-busy', {
      reason: 'user',
      allowWorkerRetirement: false
    })
  })

  // Only an actual pin prompt supersedes process confirmation; disabling pin confirmation still requires the busy-command prompt.
  it('still asks about a running command on a pinned tab when pin confirmation is off', async () => {
    const state = busyTabState({
      settings: { activeRuntimeEnvironmentId: null, confirmClosePinnedTab: false }
    })
    ;(state.unifiedTabsByWorktree as Record<string, { isPinned: boolean }[]>)[
      'wt-1'
    ]![0]!.isPinned = true
    getStateMock.mockReturnValue(state)

    closeTerminalTab('tab-busy', { reason: 'user' })
    await settleProbe()

    expect(requestPinnedTabCloseConfirmMock).not.toHaveBeenCalled()
    expect(closeTab).not.toHaveBeenCalled()
    expect(visibleRequest()).toMatchObject({ terminalTabId: 'tab-busy' })

    useRunningTerminalCloseConfirmStore.getState().confirmRunningTerminalClose()

    expect(closeTab).toHaveBeenCalledWith('tab-busy', {
      reason: 'user',
      allowWorkerRetirement: false
    })
  })

  it('rejects a pinned tab for a CLI close even when pin confirmation is off', () => {
    const state = busyTabState({
      settings: { activeRuntimeEnvironmentId: null, confirmClosePinnedTab: false }
    })
    ;(state.unifiedTabsByWorktree as Record<string, { isPinned: boolean }[]>)[
      'wt-1'
    ]![0]!.isPinned = true
    getStateMock.mockReturnValue(state)
    const onCancel = vi.fn()

    closeTerminalTab('tab-busy', { reason: 'user', rejectPinned: true, onCancel })

    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(inspectRuntimeTerminalProcessMock).not.toHaveBeenCalled()
    expect(closeTab).not.toHaveBeenCalled()
  })

  it('confirms before telling a paired host to close its busy tab', async () => {
    isWebRuntimeSessionActiveMock.mockReturnValue(true)
    getStateMock.mockReturnValue(
      busyTabState({
        settings: { activeRuntimeEnvironmentId: 'web-runtime' },
        ...terminalOwnerRows('web-runtime')
      })
    )

    closeTerminalTab('tab-busy', { reason: 'user' })
    await settleProbe()

    expect(closeWebRuntimeSessionTabMock).not.toHaveBeenCalled()
    expect(closeTab).not.toHaveBeenCalled()

    useRunningTerminalCloseConfirmStore.getState().confirmRunningTerminalClose()

    expect(closeWebRuntimeSessionTabMock).toHaveBeenCalledTimes(1)
  })
})
