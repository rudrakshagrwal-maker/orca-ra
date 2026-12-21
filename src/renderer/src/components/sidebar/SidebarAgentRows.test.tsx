// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { useRunningTerminalCloseConfirmStore } from '@/store/slices/tabs/closing/running-terminal-close-confirm'
import { TEST_REPO } from '@/store/repos/repo.test-fixture'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { isWorkerTabHidden } from '../terminal/worker-tab-visibility'
import { makeUnifiedTab } from '@/store/slices/tabs/tab-group.test-fixture'
import { makeTab } from '@/store/terminals/terminal-tab.test-fixture'
import { makePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { SidebarAgentRows } from './SidebarAgentRows'
import { readSidebarAgentRows } from './use-sidebar-agent-rows'
import { selectRaProjectState } from './ra-project-rows'
import { buildSidebarAgentTree } from './sidebar-agent-tree'
import { buildSidebarAgentList, type SidebarRow } from './sidebar-agent-list'
import { useDismissedAgentRows } from './sidebar-agent-dismissals'

vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: vi.fn() }))
vi.mock('@/store', async () => ({
  useAppStore: (await import('@/store/testing/app-store-test-fixture')).createTestStore()
}))
vi.mock('./workspace-card/activity/CacheTimer', () => ({
  default: () => null,
  usePromptCacheCountdownForPane: () => null
}))
vi.mock('./AgentCheckpointsDialog', () => ({ AgentCheckpointsDialog: () => null }))
vi.mock('../terminal-pane/agent-status/terminal-usage-pause', () => ({
  useTerminalUsagePause: () => null
}))
afterEach(() => {
  useRunningTerminalCloseConfirmStore.getState().dismissRunningTerminalClose()
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  vi.mocked(callRuntimeRpc).mockReset()
  useDismissedAgentRows.setState(new Map(), true)
})
const worktreeId = 'repo1::/repo1'
function mount(limited = false, split = false) {
  const items = ['old', 'recent', 'live'].map((id): SidebarRow => {
    const sibling = split && id === 'live'
    const tab = makeTab({ id: sibling ? 'recent' : id, worktreeId, title: id })
    const paneKey = makePaneKey(
      tab.id,
      sibling ? '22222222-2222-4222-8222-222222222222' : '11111111-1111-4111-8111-111111111111'
    )
    return {
      id: paneKey,
      tab,
      title: id,
      project: 'project',
      companyId: 'project',
      hostId: null,
      state: id === 'live' ? 'Working' : 'Done',
      timestamp: id === 'old' ? 1 : 3_500_000,
      pinned: false,
      closed: false,
      agent: {
        paneKey,
        tab,
        agentType: 'codex',
        state: id === 'live' ? 'working' : 'done',
        startedAt: 1,
        entry: {
          paneKey,
          prompt: id,
          state: id === 'live' ? 'working' : 'done',
          updatedAt: 1,
          stateStartedAt: id === 'old' ? 1 : 3_500_000,
          stateHistory: [],
          orchestration: { dispatchId: id }
        }
      }
    }
  })
  useAppStore.setState({
    lastTerminalInputAtByPaneKey: {},
    repos: [TEST_REPO],
    worktreesByRepo: { repo1: [makeWorktree({ id: worktreeId, repoId: 'repo1', path: '/repo1' })] },
    tabsByWorktree: { [worktreeId]: items.slice(0, split ? 2 : 3).map((row) => row.tab) },
    unifiedTabsByWorktree: {},
    ptyIdsByTabId: {},
    terminalLayoutsByTabId: {},
    runtimeAgentOrchestrationByPaneKey: {
      [items[2]!.id]: { dispatchId: 'live', dispatchStatus: 'dispatched' }
    }
  })
  render(
    <SidebarAgentRows
      items={limited ? items.slice(1) : items}
      allFinished={limited ? items.slice(0, 2) : undefined}
      byId={new Map(items.map((row) => [row.id, row]))}
      parents={new Map()}
      byPriority={false}
      statusOpen={false}
      search=""
      now={4_000_000}
      collapsed={new Set()}
      toggleCollapsed={vi.fn()}
      hasUnread={() => false}
      isHighlighted={() => false}
      onActivate={vi.fn()}
    />
  )
  return items
}
const tabs = () => useAppStore.getState().tabsByWorktree[worktreeId]?.map((tab) => tab.id)
it('closes the terminal and dismisses retained evidence on X', () => {
  const rows = mount()
  fireEvent.click(screen.getByLabelText('Close recent'))
  expect(tabs()).toEqual(['old', 'live'])
  expect(useDismissedAgentRows.getState().has(rows[1]!.id)).toBe(true)
})
it('closes a finished terminal through its menu', async () => {
  mount()
  fireEvent.contextMenu(screen.getByText('recent'))
  fireEvent.click(await screen.findByText('Close session'))
  expect(tabs()).toEqual(['old', 'live'])
})
it.each(['completed', 'failed'] as const)(
  'retires an idle hidden %s worker with its PTY and no prompt',
  async (dispatchStatus) => {
    const kill = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('api', { pty: { kill } })
    const rows = mount()
    useAppStore.setState({
      ptyIdsByTabId: { recent: ['idle-pty'] },
      runtimeAgentOrchestrationByPaneKey: {
        [rows[1]!.id]: { dispatchId: 'recent', dispatchStatus }
      }
    })
    expect(isWorkerTabHidden(useAppStore.getState(), worktreeId, 'recent')).toBe(true)
    fireEvent.contextMenu(screen.getByText('recent'))
    fireEvent.click(await screen.findByText('Retire agent'))
    expect(tabs()).toEqual(['old', 'live'])
    expect(kill).toHaveBeenCalledWith('idle-pty')
    expect(useRunningTerminalCloseConfirmStore.getState().runningTerminalCloseConfirm).toBeNull()
    expect(useDismissedAgentRows.getState().has(rows[1]!.id)).toBe(true)
  }
)
it.each(['X', 'Clear finished'])('%s closes only the finished worker on a shared tab', (action) => {
  const rows = mount(false, true)
  const sibling = rows[2]!.id
  useAppStore.setState({
    runtimeAgentOrchestrationByPaneKey: {
      [rows[1]!.id]: { dispatchId: 'recent', dispatchStatus: 'completed' },
      [sibling]: { dispatchId: 'sibling', dispatchStatus: 'dispatched' }
    },
    terminalLayoutsByTabId: {
      recent: {
        root: {
          type: 'split',
          direction: 'horizontal',
          first: { type: 'leaf', leafId: '11111111-1111-4111-8111-111111111111' },
          second: { type: 'leaf', leafId: '22222222-2222-4222-8222-222222222222' }
        },
        activeLeafId: null,
        expandedLeafId: null
      }
    }
  })
  vi.mocked(callRuntimeRpc).mockResolvedValue({
    dispatchId: 'recent',
    alreadySettled: true,
    state: 'succeeded',
    processAction: 'closed_agent_terminal'
  })
  fireEvent.click(
    action === 'X' ? screen.getByLabelText('Close recent') : screen.getByText('Clear finished')
  )
  expect(callRuntimeRpc).toHaveBeenCalledExactlyOnceWith(
    { kind: 'local' },
    'orchestration.workerStop',
    { dispatch: 'recent' }
  )
  expect(tabs()).toEqual(action === 'X' ? ['old', 'recent'] : ['recent'])
})
it('does not turn a stale split row into a close of the surviving worker', () => {
  const items = mount(false, true)
  const leafId = '22222222-2222-4222-8222-222222222222'
  useAppStore.setState({
    terminalLayoutsByTabId: {
      recent: { root: { type: 'leaf', leafId }, activeLeafId: leafId, expandedLeafId: null }
    }
  })
  fireEvent.click(screen.getByLabelText('Close recent'))
  expect(useRunningTerminalCloseConfirmStore.getState().runningTerminalCloseConfirm).toBeNull()
  expect(callRuntimeRpc).not.toHaveBeenCalled()
  expect(tabs()).toEqual(['old', 'recent'])
  const state = useAppStore.getState()
  const { inputs } = readSidebarAgentRows(state)
  const tree = buildSidebarAgentTree(
    items.slice(1).map((row) => row.agent!),
    { ...inputs, acknowledgedAgentsByPaneKey: {} }
  )
  const rows = buildSidebarAgentList(
    tree,
    { ...inputs, dismissed: useDismissedAgentRows.getState() },
    selectRaProjectState(state),
    new Map(),
    [],
    {}
  )
  expect(rows.filter((r) => r.tab.id === 'recent').map((row) => row.id)).toEqual([items[2]!.id])
})

it('removes only the unstarted split pane after a restart', async () => {
  const items = mount(false, true)
  const first = '11111111-1111-4111-8111-111111111111'
  const second = '22222222-2222-4222-8222-222222222222'
  useAppStore.setState({
    terminalLayoutsByTabId: {
      recent: {
        root: {
          type: 'split',
          direction: 'horizontal',
          first: { type: 'leaf', leafId: first },
          second: { type: 'leaf', leafId: second }
        },
        activeLeafId: first,
        expandedLeafId: null,
        ptyIdsByLeafId: { [second]: 'live' }
      }
    }
  })
  vi.mocked(callRuntimeRpc).mockRejectedValueOnce(
    Object.assign(new Error('No terminal'), { code: 'terminal_not_found' })
  )
  fireEvent.click(screen.getByLabelText('Close recent'))
  await new Promise((resolve) => setImmediate(resolve))
  expect(useAppStore.getState().terminalLayoutsByTabId.recent).toMatchObject({
    root: { type: 'leaf', leafId: second },
    activeLeafId: second,
    ptyIdsByLeafId: { [second]: 'live' }
  })
  expect(useDismissedAgentRows.getState().has(items[1]!.id)).toBe(true)
  expect(tabs()).toEqual(['old', 'recent'])
})

it.each(['X', 'Retire agent', 'Clear finished'])(
  'uses only the selected leaf for a split agent without a dispatch on %s',
  async (action) => {
    const rows = mount(false, action !== 'Clear finished')
    const first = '11111111-1111-4111-8111-111111111111'
    const second = '22222222-2222-4222-8222-222222222222'
    useAppStore.setState({
      terminalLayoutsByTabId: {
        recent: {
          root: {
            type: 'split',
            direction: 'horizontal',
            first: { type: 'leaf', leafId: first },
            second: { type: 'leaf', leafId: second }
          },
          activeLeafId: second,
          expandedLeafId: null,
          ptyIdsByLeafId: { [first]: 'one', [second]: 'two' }
        }
      }
    })
    vi.mocked(callRuntimeRpc)
      .mockResolvedValueOnce({ terminal: { handle: 'term_one', ptyId: 'one' } })
      .mockResolvedValueOnce({ close: { handle: 'term_one', ptyKilled: true } })
    if (action === 'Retire agent') {
      fireEvent.contextMenu(screen.getByText('recent'))
      fireEvent.click(await screen.findByText('Retire agent'))
    } else if (action === 'Clear finished') {
      fireEvent.click(screen.getByText('Clear finished'))
    } else {
      fireEvent.click(screen.getByLabelText('Close recent'))
    }
    useRunningTerminalCloseConfirmStore.getState().confirmRunningTerminalClose()
    await vi.waitFor(() => expect(useDismissedAgentRows.getState().has(rows[1]!.id)).toBe(true))
    expect(vi.mocked(callRuntimeRpc).mock.calls).toEqual([
      [{ kind: 'local' }, 'terminal.resolvePane', { paneKey: rows[1]!.id, worktreeId }],
      [{ kind: 'local' }, 'terminal.close', { terminal: 'term_one' }]
    ])
    expect(tabs()).toEqual(action === 'Clear finished' ? ['recent', 'live'] : ['old', 'recent'])
  }
)

it.each(['missing', 'split'])(
  'explicitly closes a kept finished worker with a %s tab',
  async (shape) => {
    const rows = mount(false, true)
    const paneKey = rows[1]!.id
    useAppStore.setState({
      ...(shape === 'missing'
        ? { tabsByWorktree: {} }
        : {
            terminalLayoutsByTabId: {
              recent: {
                root: {
                  type: 'split',
                  direction: 'horizontal',
                  first: { type: 'leaf', leafId: '11111111-1111-4111-8111-111111111111' },
                  second: { type: 'leaf', leafId: '22222222-2222-4222-8222-222222222222' }
                },
                activeLeafId: null,
                expandedLeafId: null
              }
            }
          }),
      runtimeAgentOrchestrationByPaneKey: {
        [paneKey]: { dispatchId: 'recent', dispatchStatus: 'completed' }
      }
    })
    vi.mocked(callRuntimeRpc)
      .mockResolvedValueOnce({
        dispatchId: 'recent',
        state: 'succeeded',
        alreadySettled: true,
        keptOpen: true,
        processAction: 'none',
        warning: 'Worker terminal retained: user_kept'
      })
      .mockResolvedValueOnce({ autoClose: null })
      .mockResolvedValueOnce({
        dispatchId: 'recent',
        state: 'succeeded',
        alreadySettled: true,
        processAction: 'closed_agent_terminal'
      })
    fireEvent.click(screen.getByLabelText('Close recent'))
    await vi.waitFor(() => expect(useDismissedAgentRows.getState().has(paneKey)).toBe(true))
    expect(vi.mocked(callRuntimeRpc).mock.calls).toEqual([
      [{ kind: 'local' }, 'orchestration.workerStop', { dispatch: 'recent' }],
      [{ kind: 'local' }, 'orchestration.workerKeepOpen', { paneKey, keep: false }],
      [{ kind: 'local' }, 'orchestration.workerStop', { dispatch: 'recent' }]
    ])
    expect(tabs()).toEqual(shape === 'split' ? ['old', 'recent'] : undefined)
  }
)

it.each(['cancel', 'confirm', 'replacement'])('guards the pinned worker on %s', async (action) => {
  const rows = mount()
  useAppStore.setState({
    unifiedTabsByWorktree: {
      [worktreeId]: [
        makeUnifiedTab({ id: 'pinned', entityId: 'live', worktreeId, groupId: 'g', isPinned: true })
      ]
    }
  })
  vi.mocked(callRuntimeRpc).mockResolvedValueOnce({
    dispatchId: 'live',
    state: 'stopped',
    processAction: 'closed_agent_terminal'
  })
  fireEvent.click(screen.getByLabelText('Close live'))
  expect(callRuntimeRpc).not.toHaveBeenCalled()
  const state = useAppStore.getState()
  expect(state.pinnedTabCloseConfirm).toBeTruthy()
  if (action === 'replacement') {
    useAppStore.setState({
      runtimeAgentOrchestrationByPaneKey: {
        [rows[2]!.id]: { dispatchId: 'replacement', dispatchStatus: 'dispatched' }
      }
    })
  }
  if (action === 'cancel') {
    state.dismissPinnedTabClose()
  } else {
    state.confirmPinnedTabClose()
  }
  if (action === 'confirm') {
    await vi.waitFor(() => expect(useDismissedAgentRows.getState().has(rows[2]!.id)).toBe(true))
    expect(callRuntimeRpc).toHaveBeenCalledExactlyOnceWith(
      { kind: 'local' },
      'orchestration.workerStop',
      { dispatch: 'live' }
    )
  } else {
    expect(callRuntimeRpc).not.toHaveBeenCalled()
    expect(tabs()).toContain('live')
  }
})
it('asks before stopping a pending worker without a local tab', () => {
  const rows = mount()
  useAppStore.setState({
    tabsByWorktree: {},
    runtimeAgentOrchestrationByPaneKey: {
      [rows[2]!.id]: { dispatchId: 'live', dispatchStatus: 'pending' }
    }
  })
  vi.mocked(callRuntimeRpc).mockResolvedValue({
    dispatchId: 'live',
    state: 'stopped',
    processAction: 'closed_agent_terminal'
  })
  fireEvent.click(screen.getByLabelText('Close live'))
  expect(callRuntimeRpc).not.toHaveBeenCalled()
  useRunningTerminalCloseConfirmStore.getState().confirmRunningTerminalClose()
  expect(callRuntimeRpc).toHaveBeenCalledWith({ kind: 'local' }, 'orchestration.workerStop', {
    dispatch: 'live'
  })
})
it('requires one confirmation before sending workerStop even without a bound PTY', () => {
  mount()
  vi.mocked(callRuntimeRpc).mockResolvedValue({
    dispatchId: 'live',
    state: 'stopped',
    processAction: 'closed_agent_terminal'
  })
  fireEvent.click(screen.getByLabelText('Close live'))
  expect(callRuntimeRpc).not.toHaveBeenCalled()
  useRunningTerminalCloseConfirmStore.getState().confirmRunningTerminalClose()
  expect(callRuntimeRpc).toHaveBeenCalledWith({ kind: 'local' }, 'orchestration.workerStop', {
    dispatch: 'live'
  })
  expect(useRunningTerminalCloseConfirmStore.getState().runningTerminalCloseConfirm).toBeNull()
})
it('clears both folded and visible finished sessions without stopping live work', () => {
  mount()
  fireEvent.click(screen.getByText('Clear finished'))
  expect(tabs()).toEqual(['live'])
  expect(callRuntimeRpc).not.toHaveBeenCalled()
})
it('clears the whole company group even when Show more hides some rows', () => {
  mount(true)
  fireEvent.click(screen.getByText('Clear finished'))
  expect(tabs()).toEqual(['live'])
})
it('folds only older workers and lets the user reopen them', () => {
  mount()
  expect(screen.queryByText('old')).toBeNull()
  expect(screen.getByText('recent')).toBeTruthy()
  fireEvent.click(screen.getByText(/Show older workers/))
  expect(screen.getByText('old')).toBeTruthy()
})

it.each(['Clear finished', 'X'])(
  'protects a new agy turn on %s even with a stale Done row',
  async (action) => {
    const kill = vi.fn()
    vi.stubGlobal('api', { pty: { kill } })
    const rows = mount()
    const key = rows[1]!.id
    useAppStore.setState({
      tabsByWorktree: {
        [worktreeId]: [
          makeTab({
            id: 'recent',
            worktreeId,
            title: '\u280b agy',
            launchAgent: 'antigravity',
            ptyId: 'busy'
          })
        ]
      },
      ptyIdsByTabId: { recent: ['busy'] },
      terminalLayoutsByTabId: {
        recent: {
          root: { type: 'leaf', leafId: key.split(':')[1]! },
          activeLeafId: null,
          expandedLeafId: null
        }
      },
      runtimeAgentOrchestrationByPaneKey: {
        [key]: { dispatchId: 'recent', dispatchStatus: 'completed', dispatchCompletedAt: 1000 }
      }
    })
    useAppStore.getState().recordTerminalInput(key, 1001)
    expect
      .soft(
        readSidebarAgentRows(useAppStore.getState()).rows.find((row) => row.paneKey === key)?.state
      )
      .toBe('working')
    fireEvent.click(
      action === 'X' ? screen.getByLabelText('Close recent') : screen.getByText('Clear finished')
    )
    if (action === 'X') {
      await vi.waitFor(() =>
        expect(
          useRunningTerminalCloseConfirmStore.getState().runningTerminalCloseConfirm?.terminalTabId
        ).toBe('recent')
      )
    } else {
      expect(useRunningTerminalCloseConfirmStore.getState().runningTerminalCloseConfirm).toBeNull()
    }
    expect(tabs()).toEqual(['recent'])
    expect(kill).not.toHaveBeenCalled()
  }
)
