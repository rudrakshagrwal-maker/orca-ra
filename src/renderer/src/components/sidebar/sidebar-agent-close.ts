import { useAppStore } from '@/store'
import {
  guardPinnedTabClose,
  resolvePinnedTabLabel
} from '@/store/slices/tabs/closing/pinned-tab-close-guard'
import { createWorkspaceTabCloseCommands } from '../tab-group/workspace-tab-close-commands'
import { closeTerminalTab } from '../terminal/terminal-tab-actions'
import { stopWorkersBeforeClose } from '../terminal/worker-tab-stop'
import { dismissAgentRow } from './sidebar-agent-dismissals'
import type { SidebarRow } from './sidebar-agent-list'

export function closeAgentRow({
  tab,
  agent,
  closed = false,
  dismissOnly
}: Pick<SidebarRow, 'tab' | 'agent' | 'dismissOnly'> & { closed?: boolean }): void {
  // Neither a placeholder nor an in-pane child owns the tab carried by its row.
  if (agent && (closed || agent.rowSource === 'subagent' || dismissOnly)) {
    dismissAgentRow(agent, closed)
    return
  }
  const state = useAppStore.getState()
  const { worktreeId, id } = tab
  const tabs = state.unifiedTabsByWorktree[worktreeId] ?? []
  const chat = tabs.find((item) => item.contentType === 'agent-session' && item.id === id)
  if (chat) {
    guardPinnedTabClose({
      isPinned: !!chat.isPinned,
      tabLabel: resolvePinnedTabLabel(state, worktreeId, id),
      onClose: () =>
        createWorkspaceTabCloseCommands({ worktreeId, groupTabs: [chat] }).closeItem(id)
    })
    return
  }
  if (
    agent &&
    !state.tabsByWorktree[worktreeId]?.some((item) => item.id === id) &&
    !tabs.some(
      (item) => item.contentType === 'terminal' && (item.id === id || item.entityId === id)
    )
  ) {
    const dismiss = () => dismissAgentRow(agent)
    if (!stopWorkersBeforeClose(useAppStore.getState, worktreeId, id, dismiss)) {
      dismiss()
    }
    return
  }
  closeTerminalTab(id, { reason: 'user', captureRecentlyClosed: true })
}
