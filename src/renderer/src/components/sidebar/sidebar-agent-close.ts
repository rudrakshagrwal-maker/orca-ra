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
import { toast } from 'sonner'
import {
  canonicalOrchestrationForRow,
  orchestrationProducer
} from '@/runtime/agent-orchestration/visible-agent-orchestration'
import {
  workersForTab,
  isSettledWorker,
  stopWorker,
  stopWorkersBeforeClose
} from '../terminal/worker-tab-stop'
import { dismissAgentRow } from './sidebar-agent-dismissals'
import type { SidebarRow } from './sidebar-agent-list'

export function closeAgentRow({
  tab,
  agent,
  closed = false,
  dismissOnly,
  onlySettledPane = false
}: Pick<SidebarRow, 'tab' | 'agent' | 'dismissOnly'> & {
  closed?: boolean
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
  const split = state.terminalLayoutsByTabId?.[id]?.root?.type === 'split'
  const settled = !!context?.dispatchId && isSettledWorker(context.dispatchStatus)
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
  // Only the host can close a worker without a local tab or isolate it from sibling panes.
  if (agent && context?.dispatchId && (split || missing)) {
    const dispatch = context.dispatchId
    const owner = orchestrationProducer(context)
    const close = () => {
      const current = canonicalOrchestrationForRow(useAppStore.getState(), agent.paneKey)
      if (current?.dispatchId !== dispatch || orchestrationProducer(current) !== owner) {
        return
      }
      void stopWorker(dispatch, owner)
        .then((result) => {
          if (result.warning && result.processAction === 'none') {
            toast.error(result.warning)
            return
          }
          const latest = useAppStore.getState()
          if (
            split &&
            canonicalOrchestrationForRow(latest, agent.paneKey) === current &&
            result.processAction !== 'none'
          ) {
            latest.dropAgentStatus(agent.paneKey, { paneRemoved: true })
          }
          dismissAgentRow(agent)
        })
        .catch((error: unknown) =>
          toast.error(error instanceof Error ? error.message : 'Could not stop the worker.')
        )
    }
    if (settled) {
      close()
    } else {
      confirmStop(close)
    }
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
      skipRunningProcessConfirm: !!workers.size,
      onClosed: () => {
        if (agent) {
          dismissAgentRow(agent)
        }
      }
    })
  }
}
