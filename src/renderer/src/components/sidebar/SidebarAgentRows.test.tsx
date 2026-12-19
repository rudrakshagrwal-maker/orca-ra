// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { useRunningTerminalCloseConfirmStore } from '@/store/slices/tabs/closing/running-terminal-close-confirm'
import { TEST_REPO } from '@/store/repos/repo.test-fixture'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { isWorkerTabHidden } from '../terminal/worker-tab-visibility'
import { makeTab } from '@/store/terminals/terminal-tab.test-fixture'
import { makePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { SidebarAgentRows } from './SidebarAgentRows'
import type { SidebarRow } from './sidebar-agent-list'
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
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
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
    repos: [TEST_REPO],
    worktreesByRepo: { repo1: [makeWorktree({ id: worktreeId, repoId: 'repo1', path: '/repo1' })] },
    tabsByWorktree: { [worktreeId]: items.slice(0, split ? 2 : 3).map((row) => row.tab) },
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
