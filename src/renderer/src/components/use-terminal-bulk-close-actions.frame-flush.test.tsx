// @vitest-environment happy-dom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

const confirm = vi.hoisted(() => vi.fn())
vi.mock('./confirmation-dialog-context', () => ({ useConfirmationDialog: () => confirm }))

import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  structuredAgentSessionPaneKey,
  structuredAgentSessionTabId
} from '../../../shared/agent-session/view/structured-agent-session-projection'
import { useAppStore } from '../store'
import { makeOpenFile } from '../store/slices/editor/types/open-file.test-fixture'
import { makeTab } from '../store/terminals/terminal-tab.test-fixture'
import { makeUnifiedTab } from '../store/slices/tabs/tab-group.test-fixture'
import { registerEditorFrameFlush } from './editor/save/flush/editor-pending-flush'
import { useTerminalBulkCloseActions } from './use-terminal-bulk-close-actions'

vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: vi.fn() }))

const worktreeId = 'wt'
const drainMicrotasks = () => new Promise((resolve) => setImmediate(resolve))
let removeFrame = () => {}
afterEach(() => {
  removeFrame()
  cleanup()
})

// Why: only tabs with a mounted frame wait on its flush deadline.
it('closes a terminal at once while a framed editor waits for its flush', async () => {
  let answer: (flushed: boolean) => void = () => {}
  removeFrame = registerEditorFrameFlush('doc', () => new Promise((resolve) => (answer = resolve)))
  useAppStore.setState({
    tabBarOrderByWorktree: { [worktreeId]: ['keep', 'term', 'doc'] },
    tabsByWorktree: { [worktreeId]: [makeTab({ id: 'term', worktreeId })] },
    openFiles: [makeOpenFile({ id: 'doc', worktreeId })],
    unifiedTabsByWorktree: {
      [worktreeId]: [
        makeUnifiedTab({ id: 'term', worktreeId, groupId: 'g' }),
        makeUnifiedTab({ id: 'doc', worktreeId, groupId: 'g', contentType: 'editor' })
      ]
    }
  })
  const closeTab = vi.spyOn(useAppStore.getState(), 'closeTab').mockImplementation(() => {})
  const closeFile = vi.fn()
  const closeUnifiedTabs = vi
    .spyOn(useAppStore.getState(), 'closeUnifiedTabs')
    .mockImplementation(() => {})
  const { result } = renderHook(() =>
    useTerminalBulkCloseActions({
      activeWorktreeId: worktreeId,
      closeBrowserTab: vi.fn(),
      closeFile,
      closeTab,
      queueEditorCloseRequests: vi.fn()
    })
  )

  confirm.mockResolvedValueOnce(true)
  result.current.handleCloseOthers('keep')
  await drainMicrotasks()
  expect(closeTab).toHaveBeenCalledWith('term', expect.objectContaining({ reason: 'user' }))
  expect(closeFile).not.toHaveBeenCalled()

  answer(true)
  await drainMicrotasks()
  expect(closeUnifiedTabs).toHaveBeenLastCalledWith(['doc'])
  closeUnifiedTabs.mockRestore()
  closeTab.mockRestore()
})

it('keeps a hidden worker open when closing both sides of the tab bar', async () => {
  useAppStore.setState({
    tabBarOrderByWorktree: { [worktreeId]: ['keep', 'hide'] },
    tabsByWorktree: { [worktreeId]: [makeTab({ id: 'hide', worktreeId, title: 'worker-task_1' })] },
    unifiedTabsByWorktree: {
      [worktreeId]: [makeUnifiedTab({ id: 'hide', worktreeId, groupId: 'g' })]
    }
  })
  const closeTab = vi.spyOn(useAppStore.getState(), 'closeTab').mockImplementation(() => {})
  const { result } = renderHook(() =>
    useTerminalBulkCloseActions({
      activeWorktreeId: worktreeId,
      closeBrowserTab: vi.fn(),
      closeFile: vi.fn(),
      closeTab,
      queueEditorCloseRequests: vi.fn()
    })
  )
  try {
    confirm.mockResolvedValue(true)
    result.current.handleCloseOthers('keep')
    await drainMicrotasks()
    expect(closeTab).not.toHaveBeenCalled()
  } finally {
    closeTab.mockRestore()
  }
})

it('stops a chat worker before retiring its tab and keeps the pinned worker', async () => {
  const id = structuredAgentSessionTabId('chat')
  const tab = makeUnifiedTab({
    id,
    entityId: 'chat',
    worktreeId,
    groupId: 'g',
    contentType: 'agent-session',
    agentSessionAgent: 'codex',
    executionHostId: 'local'
  })
  useAppStore.setState({
    tabBarOrderByWorktree: { [worktreeId]: ['keep', id, 'pinned'] },
    tabsByWorktree: {},
    unifiedTabsByWorktree: {
      [worktreeId]: [tab, { ...tab, id: 'pinned', entityId: 'protected', isPinned: true }]
    },
    runtimeAgentOrchestrationByPaneKey: {
      [structuredAgentSessionPaneKey(id, 'chat')]: {
        dispatchId: 'ctx_worker',
        dispatchStatus: 'dispatched'
      }
    }
  })
  const retire = vi
    .spyOn(useAppStore.getState(), 'closeUnifiedTab')
    .mockReturnValue({ closedTabId: id, wasLastTab: true, worktreeId })
  vi.mocked(callRuntimeRpc).mockResolvedValueOnce({
    dispatchId: 'ctx_worker',
    state: 'stopped',
    processAction: 'none'
  })
  const { result } = renderHook(() =>
    useTerminalBulkCloseActions({
      activeWorktreeId: worktreeId,
      closeBrowserTab: vi.fn(),
      closeFile: vi.fn(),
      closeTab: vi.fn(),
      queueEditorCloseRequests: vi.fn()
    })
  )
  confirm.mockResolvedValueOnce(false)
  result.current.handleCloseOthers('keep')
  await drainMicrotasks()
  expect(callRuntimeRpc).not.toHaveBeenCalled()
  confirm.mockResolvedValueOnce(true)
  result.current.handleCloseOthers('keep')
  expect(retire).not.toHaveBeenCalled()
  await drainMicrotasks()
  expect(callRuntimeRpc).toHaveBeenCalledWith({ kind: 'local' }, 'orchestration.workerStop', {
    dispatch: 'ctx_worker'
  })
  expect(retire).toHaveBeenCalledExactlyOnceWith(id)
  retire.mockRestore()
})
