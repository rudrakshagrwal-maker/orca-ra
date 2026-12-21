import { parsePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { layoutContainsLeafId } from '../../../../shared/workspace-layout/terminal-pane-tree'
import { useAppStore } from '@/store'
import {
  guardPinnedTabClose,
  isUnifiedTabPinned,
  shouldConfirmPinnedTabClose,
  resolvePinnedTabLabel
} from '@/store/slices/tabs/closing/pinned-tab-close-guard'
import { createWorkspaceTabCloseCommands } from '../tab-group/workspace-tab-close-commands'
import { closeTerminalTab } from '../terminal/terminal-tab-actions'
import { useRunningTerminalCloseConfirmStore } from '@/store/slices/tabs/closing/running-terminal-close-confirm'
import {
  canonicalOrchestrationForRow,
  hasLaterPaneActivity
} from '@/runtime/agent-orchestration/visible-agent-orchestration'
import { requestWorkerPaneClose } from '../terminal/worker-pane-close'
import { workersForTab, isSettledWorker, stopWorkersBeforeClose } from '../terminal/worker-tab-stop'
import { dismissAgentRow } from './sidebar-agent-dismissals'
import type { SidebarRow } from './sidebar-agent-list'

export function closeAgentRow({
  tab,
  agent,
  closed = false,
  dismissOnly,
  clearFinished = false,
  onlySettledPane = false
}: Pick<SidebarRow, 'tab' | 'agent' | 'dismissOnly'> & {
  closed?: boolean
  clearFinished?: boolean
  onlySettledPane?: boolean
}): void {
  // Neither a placeholder nor an in-pane child owns the tab carried by its row.
  if (agent && (closed || agent.rowSource === 'subagent' || dismissOnly)) {
    dismissAgentRow(agent, closed)
    return
  }
  const state = useAppStore.getState()
  const { worktreeId, id } = tab
  const tabs = state.unifiedTabsByWorktree[worktreeId] ?? []
  const context = agent && canonicalOrchestrationForRow(state, agent.paneKey)
  const missing =
    !state.tabsByWorktree[worktreeId]?.some((item) => item.id === id) &&
    !tabs.some(
      (item) => item.id === id || (item.contentType === 'terminal' && item.entityId === id)
    )
  const root = state.terminalLayoutsByTabId?.[id]?.root
  const pane = agent && parsePaneKey(agent.activationPaneKey ?? agent.paneKey)
  if (agent && root && pane && !layoutContainsLeafId(root, pane.leafId)) {
    dismissAgentRow(agent)
    return
  }
  const split = root?.type === 'split'
  const settled = !!context?.dispatchId && isSettledWorker(context.dispatchStatus)
  if (
    clearFinished &&
    agent &&
    ((context?.dispatchId && !settled) ||
      hasLaterPaneActivity(
        state,
        agent.paneKey,
        context?.dispatchId ? context.dispatchCompletedAt : agent.entry.updatedAt
      ))
  ) {
    return
  }
  if (onlySettledPane && (!settled || !split)) {
    return
  }
  const confirmStop = (onConfirm: () => void) =>
    useRunningTerminalCloseConfirmStore.getState().requestRunningTerminalCloseConfirm({
      terminalTabId: id,
      tabLabel: tab.customTitle || tab.title,
      copyKind: 'agent',
      onConfirm
    })
  if (agent && (split || (missing && context?.dispatchId))) {
    requestWorkerPaneClose(
      worktreeId,
      id,
      agent.activationPaneKey ?? agent.paneKey,
      tab.customTitle || tab.title,
      () => dismissAgentRow(agent)
    )
    return
  }
  const workers = workersForTab(state, worktreeId, id)
  const pinPrompt = isUnifiedTabPinned(state, worktreeId, id) && shouldConfirmPinnedTabClose(state)
  if (workers.size && !pinPrompt) {
    confirmStop(() => {
      const live = workersForTab(useAppStore.getState(), worktreeId, id)
      if ([...live].some(([key, owner]) => workers.get(key) !== owner)) {
        return
      }
      closeConfirmed()
    })
    return
  }
  closeConfirmed()

  function closeConfirmed(): void {
    const chat = tabs.find((item) => item.contentType === 'agent-session' && item.id === id)
    if (chat) {
      guardPinnedTabClose({
        isPinned: !!chat.isPinned,
        tabLabel: resolvePinnedTabLabel(state, worktreeId, id),
        onClose: () =>
          createWorkspaceTabCloseCommands({ worktreeId, groupTabs: [chat] }).closeItem(id, {
            skipRunningProcessConfirm: settled || workers.size > 0
          })
      })
      return
    }
    if (agent && missing) {
      const dismiss = () => dismissAgentRow(agent)
      if (!stopWorkersBeforeClose(useAppStore.getState, worktreeId, id, dismiss)) {
        dismiss()
      }
      return
    }
    closeTerminalTab(id, {
      reason: 'user',
      captureRecentlyClosed: true,
      beforeClose: () => {
        const current = useAppStore.getState().terminalLayoutsByTabId?.[id]?.root
        return (
          !agent ||
          !current ||
          (current.type === 'leaf' && (!pane || current.leafId === pane.leafId))
        )
      },
      skipRunningProcessConfirm: !!workers.size,
      onClosed: () => {
        if (agent) {
          dismissAgentRow(agent)
        }
      }
    })
  }
}
