// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'
import { useAppStore } from '@/store'
import { makeTabGroup, makeUnifiedTab } from '@/store/slices/tabs/tab-group.test-fixture'
import { makeTab } from '@/store/terminals/terminal-tab.test-fixture'
import { projectTabGroupLayoutLeaves } from '../../../../../shared/workspace-layout/tab-group-layout-tree'
import { visibleTabGroupLayout } from '../../tab-group/visible-tab-group-layout'
import TerminalPaneHeaderOverlay from './TerminalPaneHeaderOverlay'

const worktreeId = 'workspace'
const leafId = '11111111-1111-4111-8111-111111111111'
const leaf = (groupId: string) => ({ type: 'leaf', groupId }) as const
const layout = {
  type: 'split',
  direction: 'horizontal',
  first: { type: 'split', direction: 'horizontal', first: leaf('left'), second: leaf('board') },
  second: leaf('right')
} as const

beforeEach(() => {
  useAppStore.setState({
    activeWorktreeId: worktreeId,
    activeGroupIdByWorktree: { workspace: 'left' },
    layoutByWorktree: { workspace: layout },
    groupsByWorktree: {
      workspace: [
        makeTabGroup({ id: 'left', worktreeId, activeTabId: 'a', tabOrder: ['a', 'worker'] }),
        makeTabGroup({ id: 'board', worktreeId, activeTabId: 'file', tabOrder: ['file'] }),
        makeTabGroup({ id: 'right', worktreeId, activeTabId: 'b', tabOrder: ['b'] })
      ]
    },
    unifiedTabsByWorktree: {
      workspace: [
        makeUnifiedTab({ id: 'a', entityId: 'orca', worktreeId, groupId: 'left' }),
        makeUnifiedTab({ id: 'worker', worktreeId, groupId: 'left', contentType: 'agent-session' }),
        makeUnifiedTab({ id: 'file', worktreeId, groupId: 'board', contentType: 'editor' }),
        makeUnifiedTab({ id: 'b', worktreeId, groupId: 'right' })
      ]
    },
    tabsByWorktree: {
      workspace: [
        makeTab({
          id: 'orca',
          worktreeId,
          title: 'Claude Code',
          customTitle: 'Orca work',
          launchAgent: 'claude',
          agentLaunchPane: { leafId }
        }),
        makeTab({ id: 'b', worktreeId, title: 'Move Claude files to vault' })
      ]
    }
  })
})
afterEach(cleanup)

function visibleLayout() {
  const state = useAppStore.getState()
  return visibleTabGroupLayout(
    state.layoutByWorktree.workspace,
    state.groupsByWorktree.workspace,
    state.unifiedTabsByWorktree.workspace
  )
}

function header(tabId = 'orca', innerSplit = false) {
  const pane = { id: 1, leafId, container: document.createElement('div') } as unknown as ManagedPane
  const other = {
    id: 2,
    leafId: '22222222-2222-4222-8222-222222222222',
    container: document.createElement('div')
  } as unknown as ManagedPane
  const onClosePane = vi.fn()
  const onZoomPane = vi.fn()
  const view = render(
    <TerminalPaneHeaderOverlay
      tabId={tabId}
      worktreeId={worktreeId}
      cwd="/"
      paneCwdRef={{ current: new Map() }}
      isTabPinned={false}
      paneCount={innerSplit ? 2 : 1}
      activePaneId={1}
      expandedPaneId={null}
      panes={innerSplit ? [pane, other] : [pane]}
      paneTitles={{}}
      paneTitleOverlayRects={{ 1: { left: 0, top: 0, width: 400 } }}
      renamingPaneId={null}
      renameValue=""
      renameInputRef={{ current: null }}
      terminalContentVisible
      hiddenStartupStyle={{}}
      managerRef={{ current: null }}
      paneTransportsRef={{ current: new Map() }}
      onClosePane={onClosePane}
      onRemoveTitle={vi.fn()}
      onZoomPane={onZoomPane}
      onPaneTitleContextMenu={vi.fn()}
      onStartRename={vi.fn()}
      onRenameValueChange={vi.fn()}
      onRenameSubmit={vi.fn()}
      onRenameCancel={vi.fn()}
      onRenameBlur={vi.fn()}
    />
  )
  return { view, onClosePane, onZoomPane }
}

it('gives each terminal half the width when a restored editor cannot be drawn', () => {
  expect(
    projectTabGroupLayoutLeaves(visibleLayout()).map(({ groupId, rect }) => [
      groupId,
      rect.left,
      rect.right
    ])
  ).toEqual([
    ['left', 0, 0.5],
    ['right', 0.5, 1]
  ])
})

it.each([
  ['orca', 'Orca work'],
  ['b', 'Move Claude files to vault']
])('shows the name of tab %s in its header', (id, title) => {
  expect(header(id).view.getByText(title)).toBeTruthy()
})

it('moves the whole group behind the visible sibling and leaves the agent running', () => {
  const { view, onClosePane } = header()
  fireEvent.click(view.getByRole('button', { name: 'Remove from split' }))
  expect(onClosePane).not.toHaveBeenCalled()
  expect(visibleLayout()).toEqual(leaf('right'))
  const state = useAppStore.getState()
  expect(state.activeTabId).toBe('b')
  expect(state.groupsByWorktree.workspace.find((group) => group.id === 'right')).toMatchObject({
    activeTabId: 'b',
    tabOrder: ['b', 'a', 'worker']
  })
})

it('keeps the left terminal selected when removing the right split', () => {
  const { view, onClosePane } = header('b')
  fireEvent.click(view.getByRole('button', { name: 'Remove from split' }))
  expect(onClosePane).not.toHaveBeenCalled()
  expect(visibleLayout()).toEqual(leaf('left'))
  expect(useAppStore.getState().activeTabId).toBe('orca')
})

it('shows the other terminal when both panes share one tab', () => {
  useAppStore.setState({ layoutByWorktree: { workspace: leaf('left') } })
  const { view, onClosePane, onZoomPane } = header('orca', true)
  fireEvent.click(view.getByRole('button', { name: 'Show other pane' }))
  expect(onClosePane).not.toHaveBeenCalled()
  expect(onZoomPane).toHaveBeenCalledWith(2)
})

it('still requests a tab close when the only other group is a disabled editor', () => {
  useAppStore.setState({ layoutByWorktree: { workspace: layout.first } })
  const { view, onClosePane } = header()
  fireEvent.click(view.getByRole('button', { name: 'Close tab' }))
  expect(onClosePane).toHaveBeenCalledWith(1)
})
