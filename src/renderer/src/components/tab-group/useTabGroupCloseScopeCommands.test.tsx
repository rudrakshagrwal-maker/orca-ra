// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRunningTerminalCloseConfirmStore } from '@/store/slices/tabs/closing/running-terminal-close-confirm'
import { revealWorkerTab } from '../terminal/worker-tab-visibility'
import { makeTab } from '@/store/terminals/terminal-tab.test-fixture'
import * as commands from '@/lib/workspace/tabs/workspace-tab-commands'
import { runTerminalTabCommand } from '@/hooks/ipc-events/terminal-tab-command'
import { useAppStore } from '@/store'
import { makeTabGroup, makeUnifiedTab } from '../../store/slices/tabs/tab-group.test-fixture'
import type { BulkTabCloseScope } from '../../../../shared/bulk-tab-close-confirmation'
import { useTabGroupCloseScopeCommands } from './useTabGroupCloseScopeCommands'

const confirm = vi.hoisted(() => vi.fn<() => Promise<boolean>>())
vi.mock('../confirmation-dialog-context', () => ({ useConfirmationDialog: () => confirm }))

const worktreeId = 'wt-1'
const groupId = 'group-1'
const left = makeUnifiedTab({ id: 'left', worktreeId, groupId, contentType: 'editor' })
const anchor = makeUnifiedTab({ id: 'anchor', worktreeId, groupId, contentType: 'terminal' })
const right = makeUnifiedTab({ id: 'right', worktreeId, groupId, contentType: 'browser' })
const pinned = makeUnifiedTab({
  id: 'pinned',
  worktreeId,
  groupId,
  contentType: 'editor',
  isPinned: true
})
const group = makeTabGroup({
  id: groupId,
  worktreeId,
  activeTabId: anchor.id,
  tabOrder: [left.id, anchor.id, right.id, pinned.id]
})
const closeItem = vi.fn()
const closeMany = vi.fn()
let settle: (confirmed: boolean) => void

beforeEach(() => {
  vi.clearAllMocks()
  confirm.mockImplementation(
    () =>
      new Promise((resolve) => {
        settle = resolve
      })
  )
  useAppStore.setState({
    terminalLayoutsByTabId: {},
    paneForegroundAgentByPaneKey: {},
    runtimeAgentOrchestrationByPaneKey: {},
    tabsByWorktree: {},
    groupsByWorktree: { [worktreeId]: [group] },
    unifiedTabsByWorktree: { [worktreeId]: [left, anchor, right, pinned] }
  })
})
afterEach(cleanup)

function request(scope: BulkTabCloseScope) {
  const { result } = renderHook(() =>
    useTabGroupCloseScopeCommands({
      worktreeId,
      groupId,
      closeItem,
      closeMany
    })
  )
  const actions = {
    editors: result.current.closeAllEditorTabsInGroup,
    others: () => result.current.closeOthers(anchor.id),
    right: () => result.current.closeToRight(anchor.id),
    left: () => result.current.closeToLeft(anchor.id)
  }
  act(actions[scope])
}

async function confirmRequest(confirmed = true) {
  await act(async () => {
    settle(confirmed)
  })
}

describe('group bulk close confirmation', () => {
  function hideWorker() {
    useAppStore.setState({
      tabsByWorktree: { [worktreeId]: [makeTab({ id: 'hidden', worktreeId })] },
      unifiedTabsByWorktree: { [worktreeId]: [left, { ...anchor, entityId: 'hidden' }, right] },
      runtimeAgentOrchestrationByPaneKey: {
        'hidden:11111111-1111-4111-8111-111111111111': {
          dispatchId: 'ctx',
          dispatchStatus: 'dispatched'
        }
      }
    })
  }
  it.each(['others', 'right', 'left'] as const)('excludes a hidden tab from %s', async (scope) => {
    hideWorker()
    const { result } = renderHook(() =>
      useTabGroupCloseScopeCommands({ worktreeId, groupId, closeItem, closeMany })
    )
    if (scope === 'others') {
      result.current.closeOthers(left.id)
    } else if (scope === 'right') {
      result.current.closeToRight(left.id)
    } else {
      result.current.closeToLeft(right.id)
    }
    await confirmRequest()
    expect(closeMany).toHaveBeenCalledExactlyOnceWith([scope === 'left' ? 'left' : 'right'])
  })
  it('does not warn about agents for an editor and a browser', () => {
    request('others')
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ description: expect.not.stringMatching(/agent/i) })
    )
  })
  it.each(['close-other-tabs', 'close-tabs-to-right'] as const)(
    'limits desktop %s to visible tabs',
    async (action) => {
      hideWorker()
      const dispatch = vi.spyOn(commands, 'dispatchWorkspaceTabCommand').mockReturnValue(true)
      const dialog = useRunningTerminalCloseConfirmStore.getState()
      try {
        const result = await runTerminalTabCommand({
          action,
          worktreeId,
          tabId: left.id,
          unified: true
        })
        expect(result.requestedCloseTabIds).toEqual(['right'])
        expect(dispatch).toHaveBeenCalledExactlyOnceWith({
          type: 'close',
          target: { kind: 'tab', worktreeId, tabId: 'right' },
          bulk: true
        })
      } finally {
        dispatch.mockRestore()
        dialog.dismissRunningTerminalClose()
      }
    }
  )
  it('does not warn about a pane that has left the tab', () => {
    useAppStore.setState({
      terminalLayoutsByTabId: {
        anchor: {
          root: { type: 'leaf', leafId: '22222222-2222-4222-8222-222222222222' },
          activeLeafId: null,
          expandedLeafId: null
        }
      },
      paneForegroundAgentByPaneKey: {
        'anchor:11111111-1111-4111-8111-111111111111': {
          agent: 'codex',
          agentEvidence: 'process-read',
          shellForeground: false
        }
      }
    })
    const { result } = renderHook(() =>
      useTabGroupCloseScopeCommands({ worktreeId, groupId, closeItem, closeMany })
    )
    act(() => result.current.closeGroup())
    const dialog = useRunningTerminalCloseConfirmStore.getState()
    dialog.dismissRunningTerminalClose()
    expect(dialog.runningTerminalCloseConfirm).toBeNull()
  })
  it.each(['others', 'right', 'group'] as const)(
    'rechecks helpers before closing %s',
    async (scope) => {
      revealWorkerTab('parent')
      const pane = (id: string) => `${id}:11111111-1111-4111-8111-111111111111`
      const worker = { dispatchStatus: 'dispatched' as const, parentPaneKey: pane('parent') }
      const contexts = {
        [pane('parent')]: { dispatchId: 'parent', dispatchStatus: 'dispatched' as const },
        [pane('other')]: { ...worker, dispatchId: 'first' }
      }
      useAppStore.setState({
        groupsByWorktree: { [worktreeId]: [group, makeTabGroup({ id: 'next', worktreeId })] },
        tabsByWorktree: {
          [worktreeId]: ['parent', 'other'].map((id) => makeTab({ id, worktreeId }))
        },
        unifiedTabsByWorktree: {
          [worktreeId]: [
            left,
            { ...anchor, entityId: 'parent' },
            { ...anchor, id: 'other', entityId: 'other', groupId: 'next' }
          ]
        },
        runtimeAgentOrchestrationByPaneKey: contexts
      })
      const { result } = renderHook(() =>
        useTabGroupCloseScopeCommands({ worktreeId, groupId, closeItem, closeMany })
      )
      act(() =>
        scope === 'group'
          ? result.current.closeGroup()
          : scope === 'others'
            ? result.current.closeOthers(left.id)
            : result.current.closeToRight(left.id)
      )
      const dialog = useRunningTerminalCloseConfirmStore
      if (scope !== 'group') {
        expect
          .soft(confirm)
          .toHaveBeenCalledWith(
            expect.objectContaining({ description: expect.stringContaining('1 helper') })
          )
      }
      useAppStore.setState({
        runtimeAgentOrchestrationByPaneKey: {
          ...contexts,
          [pane('new')]: { ...worker, dispatchId: 'second' }
        }
      })
      if (scope === 'group') {
        act(() => dialog.getState().confirmRunningTerminalClose())
      } else {
        await confirmRequest()
      }
      expect.soft(closeMany).not.toHaveBeenCalled()
      if (scope === 'group') {
        expect.soft(dialog.getState().runningTerminalCloseConfirm?.tabLabel).toContain('2 helpers')
        dialog.getState().dismissRunningTerminalClose()
      } else {
        expect
          .soft(confirm)
          .toHaveBeenLastCalledWith(
            expect.objectContaining({ description: expect.stringContaining('2 helpers') })
          )
        await confirmRequest(false)
      }
    }
  )

  it.each([true, false])(
    'counts helpers once on group close with a surviving group %s',
    (survives) => {
      revealWorkerTab('parent')
      const pane = (id: string) => `${id}:11111111-1111-4111-8111-111111111111`
      const worker = { dispatchStatus: 'dispatched' as const, parentPaneKey: pane('parent') }
      useAppStore.setState({
        groupsByWorktree: {
          [worktreeId]: survives ? [group, makeTabGroup({ id: 'next', worktreeId })] : [group]
        },
        tabsByWorktree: {
          [worktreeId]: ['parent', 'hidden', 'other'].map((id) => makeTab({ id, worktreeId }))
        },
        unifiedTabsByWorktree: {
          [worktreeId]: [
            { ...anchor, entityId: 'parent' },
            { ...anchor, id: 'hidden', entityId: 'hidden' },
            { ...anchor, id: 'other', entityId: 'other', groupId: survives ? 'next' : groupId }
          ]
        },
        runtimeAgentOrchestrationByPaneKey: {
          [pane('parent')]: { dispatchId: 'parent', dispatchStatus: 'dispatched' },
          [pane('hidden')]: { ...worker, dispatchId: 'helper1' },
          [pane('other')]: { ...worker, dispatchId: 'helper2' },
          [pane('finished')]: { ...worker, dispatchId: 'finished', dispatchStatus: 'completed' }
        }
      })
      const { result } = renderHook(() =>
        useTabGroupCloseScopeCommands({ worktreeId, groupId, closeItem, closeMany })
      )
      act(() => result.current.closeGroup())
      const dialog = useRunningTerminalCloseConfirmStore.getState()
      try {
        expect(closeMany).not.toHaveBeenCalled()
        expect(dialog.runningTerminalCloseConfirm?.tabLabel).toContain('1 agent and its 2 helpers')
        act(() => dialog.confirmRunningTerminalClose())
        expect(closeMany).toHaveBeenCalledExactlyOnceWith(
          survives ? ['anchor'] : ['anchor', 'hidden', 'other']
        )
      } finally {
        dialog.dismissRunningTerminalClose()
      }
    }
  )

  it('asks before closing a hidden launch that has no dispatch or hook yet', () => {
    hideWorker()
    useAppStore.setState({
      tabsByWorktree: {
        [worktreeId]: [
          makeTab({
            id: 'hidden',
            worktreeId,
            title: 'worker-task_1',
            launchAgent: 'antigravity',
            agentLaunchPane: { leafId: '11111111-1111-4111-8111-111111111111' }
          })
        ]
      },
      runtimeAgentOrchestrationByPaneKey: {}
    })
    const { result } = renderHook(() =>
      useTabGroupCloseScopeCommands({ worktreeId, groupId, closeItem, closeMany })
    )
    act(() => result.current.closeGroup())
    const dialog = useRunningTerminalCloseConfirmStore.getState()
    dialog.dismissRunningTerminalClose()
    expect(dialog.runningTerminalCloseConfirm?.tabLabel).toContain('1 hidden agent')
    expect(closeItem).not.toHaveBeenCalled()
  })
  it('counts each hidden pane once and uses a group opened during confirmation', () => {
    hideWorker()
    const agent = { agent: 'codex', agentEvidence: 'process-read', shellForeground: false } as const
    useAppStore.setState({
      paneForegroundAgentByPaneKey: {
        'hidden:11111111-1111-4111-8111-111111111111': agent,
        'hidden:22222222-2222-4222-8222-222222222222': agent
      }
    })
    const { result } = renderHook(() =>
      useTabGroupCloseScopeCommands({ worktreeId, groupId, closeItem, closeMany })
    )
    act(() => result.current.closeGroup())
    const dialog = useRunningTerminalCloseConfirmStore.getState()
    expect.soft(dialog.runningTerminalCloseConfirm?.tabLabel).toContain('2 hidden agents')
    useAppStore.setState({
      groupsByWorktree: { [worktreeId]: [group, makeTabGroup({ id: 'next', worktreeId })] }
    })
    act(() => dialog.confirmRunningTerminalClose())
    expect(closeMany).toHaveBeenCalledExactlyOnceWith(['left', 'right'])
    expect(
      useAppStore.getState().unifiedTabsByWorktree[worktreeId]?.find((t) => t.id === 'anchor')
        ?.groupId
    ).toBe('next')
  })
  it.each([false, true])(
    'protects hidden workers on group close with surviving group %s',
    (survives) => {
      hideWorker()
      if (survives) {
        useAppStore.setState({
          groupsByWorktree: { [worktreeId]: [group, makeTabGroup({ id: 'next', worktreeId })] }
        })
      }
      const { result } = renderHook(() =>
        useTabGroupCloseScopeCommands({ worktreeId, groupId, closeItem, closeMany })
      )
      const dialog = useRunningTerminalCloseConfirmStore.getState()
      try {
        act(() => result.current.closeGroup())
        const pending = useRunningTerminalCloseConfirmStore.getState().runningTerminalCloseConfirm
        if (survives) {
          expect(pending).toBeNull()
          expect(
            useAppStore.getState().unifiedTabsByWorktree[worktreeId]?.find((t) => t.id === 'anchor')
              ?.groupId
          ).toBe('next')
          expect(closeItem).not.toHaveBeenCalledWith('anchor', expect.anything())
        } else {
          expect(pending?.tabLabel).toContain('1 hidden agent')
          act(() => dialog.confirmRunningTerminalClose())
          expect(closeMany).toHaveBeenCalledExactlyOnceWith(['left', 'anchor', 'right'])
          expect(
            useRunningTerminalCloseConfirmStore.getState().runningTerminalCloseConfirm
          ).toBeNull()
        }
      } finally {
        dialog.dismissRunningTerminalClose()
      }
    }
  )
  it.each(['group', 'close-other-tabs', 'close-tabs-to-right'] as const)(
    'waits for consent before %s can stop a worker',
    async (action) => {
      revealWorkerTab('worker')
      const worker = { ...anchor, entityId: 'worker' }
      useAppStore.setState({
        tabsByWorktree: { [worktreeId]: [makeTab({ id: 'worker', worktreeId })] },
        unifiedTabsByWorktree: { [worktreeId]: [left, worker, pinned] },
        runtimeAgentOrchestrationByPaneKey: {
          'worker:11111111-1111-4111-8111-111111111111': {
            dispatchId: 'ctx',
            dispatchStatus: 'dispatched'
          }
        }
      })
      const dispatch = vi.spyOn(commands, 'dispatchWorkspaceTabCommand').mockReturnValue(true)
      const { result } = renderHook(() =>
        useTabGroupCloseScopeCommands({ worktreeId, groupId, closeItem, closeMany })
      )
      const requestClose = async () => {
        if (action === 'group') {
          act(() => result.current.closeGroup())
        } else {
          await runTerminalTabCommand({ action, worktreeId, tabId: left.id, unified: true })
        }
      }
      const dialog = useRunningTerminalCloseConfirmStore.getState()
      try {
        await requestClose()
        expect(closeMany).not.toHaveBeenCalled()
        expect(closeItem).not.toHaveBeenCalled()
        expect(dispatch).not.toHaveBeenCalled()
        expect(
          useRunningTerminalCloseConfirmStore.getState().runningTerminalCloseConfirm
        ).toBeTruthy()
        dialog.dismissRunningTerminalClose()
        expect(dispatch).not.toHaveBeenCalled()
        expect(closeMany).not.toHaveBeenCalled()
        await requestClose()
        act(() => dialog.confirmRunningTerminalClose())
        if (action === 'group') {
          expect(closeMany).toHaveBeenCalledExactlyOnceWith(['left', 'anchor'])
        } else {
          expect(dispatch).toHaveBeenCalledExactlyOnceWith({
            type: 'close',
            target: { kind: 'tab', worktreeId, tabId: 'anchor' },
            bulk: true
          })
        }
        expect(
          useRunningTerminalCloseConfirmStore.getState().runningTerminalCloseConfirm
        ).toBeNull()
      } finally {
        dispatch.mockRestore()
        dialog.dismissRunningTerminalClose()
      }
    }
  )
  it.each(['editors', 'others', 'right', 'left'] as const)(
    'waits for confirmation and leaves tabs untouched on cancelling %s',
    async (scope) => {
      request(scope)
      expect(confirm).toHaveBeenCalledOnce()
      expect(closeItem).not.toHaveBeenCalled()
      expect(closeMany).not.toHaveBeenCalled()
      await confirmRequest(false)
      expect(closeItem).not.toHaveBeenCalled()
      expect(closeMany).not.toHaveBeenCalled()
    }
  )

  it.each(['others', 'right', 'left'] as const)(
    'abandons %s when the anchor is removed while the dialog is open',
    async (scope) => {
      request(scope)
      act(() =>
        useAppStore.setState({
          unifiedTabsByWorktree: {
            [worktreeId]: [left, right, pinned]
          }
        })
      )
      await confirmRequest()
      expect(closeMany).not.toHaveBeenCalled()
    }
  )

  it.each(['editors', 'others', 'right', 'left'] as const)(
    'abandons %s when the original group disappears',
    async (scope) => {
      request(scope)
      act(() => useAppStore.setState({ groupsByWorktree: {} }))
      await confirmRequest()
      expect(closeMany).not.toHaveBeenCalled()
      expect(closeItem).not.toHaveBeenCalled()
    }
  )

  it('skips editors pinned while confirmation is pending', async () => {
    request('editors')
    act(() =>
      useAppStore.setState({
        unifiedTabsByWorktree: {
          [worktreeId]: [{ ...left, isPinned: true }, anchor, right, pinned]
        }
      })
    )
    await confirmRequest()
    expect(closeItem).not.toHaveBeenCalled()
  })

  it('excludes moved tabs and tabs created after the request', async () => {
    request('others')
    const added = makeUnifiedTab({ id: 'added', worktreeId, groupId })
    act(() =>
      useAppStore.setState({
        unifiedTabsByWorktree: {
          [worktreeId]: [{ ...left, groupId: 'other-group' }, anchor, right, pinned, added]
        }
      })
    )
    await confirmRequest()
    expect(closeMany).toHaveBeenCalledExactlyOnceWith([right.id])
  })

  it.each(['right', 'left'] as const)(
    'excludes tabs that cross the %s boundary while confirmation is pending',
    async (scope) => {
      request(scope)
      act(() =>
        useAppStore.setState({
          groupsByWorktree: {
            [worktreeId]: [{ ...group, tabOrder: [right.id, anchor.id, left.id, pinned.id] }]
          }
        })
      )
      await confirmRequest()
      expect(closeMany).not.toHaveBeenCalled()
    }
  )

  it('keeps the original workspace and handler when the hook changes scope', async () => {
    const otherCloseMany = vi.fn()
    const { result, rerender } = renderHook(
      (props) => useTabGroupCloseScopeCommands({ groupId, closeItem, ...props }),
      { initialProps: { worktreeId, closeMany } }
    )
    act(() => result.current.closeOthers(anchor.id))
    rerender({ worktreeId: 'wt-2', closeMany: otherCloseMany })
    await confirmRequest()
    expect(closeMany).toHaveBeenCalledExactlyOnceWith([left.id, right.id])
    expect(otherCloseMany).not.toHaveBeenCalled()
  })
})
