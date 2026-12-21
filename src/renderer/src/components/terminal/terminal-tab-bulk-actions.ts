import {
  hasLaterPaneActivity,
  selectVisibleAgentOrchestration
} from '@/runtime/agent-orchestration/visible-agent-orchestration'
import { hasUnroutableTerminalWorktreeOwner } from '@/lib/workspace/ownership/terminal-worktree-route'
import { useAppStore } from '@/store'
import { useRunningTerminalCloseConfirmStore } from '@/store/slices/tabs/closing/running-terminal-close-confirm'
import { isUnifiedTabPinned } from '@/store/slices/tabs/closing/pinned-tab-close-guard'
import { parseAgentStatusPaneIdentity } from '../../../../shared/agent-status/identity/agent-status-worktree-attribution'
import { parsePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { layoutContainsLeafId } from '../../../../shared/workspace-layout/terminal-pane-tree'
import { freshActivityLiveAgentState } from '../activity/activity-event-state'
import { selectWorktreeAgentOrchestration } from '../sidebar/workspace-card/activity/worktree-agent-orchestration-index'
import { isSettledWorker } from './worker-tab-stop'
import { closeTerminalTab } from './terminal-tab-actions'
import { isWorkerTabHidden } from './worker-tab-visibility'

function runningPanesInTabs(worktreeId: string, ids: string[]): Set<string> {
  const state = useAppStore.getState()
  const tabs = state.unifiedTabsByWorktree[worktreeId] ?? []
  const contexts = selectWorktreeAgentOrchestration(state, worktreeId)
  const statuses = state.agentStatusByPaneKey ?? {}
  const foreground = state.paneForegroundAgentByPaneKey ?? {}
  const launching = new Set(
    (state.tabsByWorktree[worktreeId] ?? []).flatMap((tab) => {
      const launch = tab.agentLaunchPane
      return launch && !launch.outcome ? [`${tab.id}:${launch.leafId}`] : []
    })
  )
  const keys = new Set([
    ...launching,
    ...Object.keys(contexts),
    ...Object.keys(statuses),
    ...Object.keys(foreground)
  ])
  const now = Date.now()
  const running = [...keys].filter((key) => {
    const context = contexts[key]
    if (context?.dispatchId) {
      return (
        !isSettledWorker(context.dispatchStatus) ||
        hasLaterPaneActivity(state, key, context.dispatchCompletedAt)
      )
    }
    const pane = parsePaneKey(key)
    const root = pane && state.terminalLayoutsByTabId?.[pane.tabId]?.root
    if (pane && root && !layoutContainsLeafId(root, pane.leafId)) {
      return false
    }
    const process = foreground[key]
    const entry = statuses[key]
    return (
      !process?.shellForeground &&
      (launching.has(key) ||
        (process?.agent && process.agentEvidence === 'process-read') ||
        (entry &&
          (!entry.worktreeId || entry.worktreeId === worktreeId) &&
          freshActivityLiveAgentState(entry, now)))
    )
  })
  const selected = new Set<string>()
  for (const id of ids) {
    const tab = tabs.find((item) => item.id === id || item.entityId === id)
    if (tab && tab.contentType !== 'terminal' && tab.contentType !== 'agent-session') {
      continue
    }
    const tabId = tab?.contentType === 'terminal' ? tab.entityId : (tab?.id ?? id)
    for (const key of running) {
      if (parseAgentStatusPaneIdentity(key, tab)?.tabId === tabId) {
        selected.add(key)
      }
    }
  }
  return selected
}

export function runningAgentsInTabs(worktreeId: string, ids: string[]): number {
  return runningPanesInTabs(worktreeId, ids).size
}

// Worker stop follows dispatch ancestry, including helpers outside the closing group.
export function bulkWorkerImpact(worktreeId: string, ids: string[]) {
  const selected = runningPanesInTabs(worktreeId, ids)
  const state = useAppStore.getState()
  const contexts = selectVisibleAgentOrchestration(state)
  const byHandle = new Map<string, string>()
  for (const key of Object.keys(contexts)) {
    const handle = state.agentStatusByPaneKey?.[key]?.terminalHandle
    if (handle) {
      byHandle.set(handle, key)
    }
  }
  const helpers = new Set<string>()
  let agents = selected.size
  for (const [key, context] of Object.entries(contexts)) {
    if (!context.dispatchId || isSettledWorker(context.dispatchStatus)) {
      continue
    }
    const seen = new Set([key])
    let parent = context.parentPaneKey ?? byHandle.get(context.parentTerminalHandle ?? '')
    while (parent && contexts[parent]?.dispatchId && !seen.has(parent)) {
      if (selected.has(parent)) {
        helpers.add(context.dispatchId)
        if (selected.has(key)) {
          agents--
        }
        break
      }
      seen.add(parent)
      const ancestor = contexts[parent]
      parent = ancestor.parentPaneKey ?? byHandle.get(ancestor.parentTerminalHandle ?? '')
    }
  }
  const owners = agents === 1 ? '1 agent and its' : `${agents} agents and their`
  const label =
    agents && helpers.size
      ? `${owners} ${helpers.size} helper${helpers.size === 1 ? '' : 's'}`
      : null
  const workers = new Set(helpers)
  for (const key of selected) {
    workers.add(contexts[key]?.dispatchId ?? key)
  }
  return { label, workers }
}

export function hasNewBulkWorkers(previous: Set<string>, current: Set<string>): boolean {
  return [...current].some((id) => !previous.has(id))
}

// Desktop commands and whole-group closes have no tab-bar confirmation of their own.
export function guardBulkWorkerClose(
  worktreeId: string,
  ids: string[],
  tabLabel: string,
  onConfirm: () => void,
  hiddenCount = 0
): boolean {
  const { label, workers } = bulkWorkerImpact(worktreeId, ids)
  if (!workers.size) {
    return false
  }
  const original = tabLabel
  const hidden = `${hiddenCount} hidden agent${hiddenCount === 1 ? '' : 's'}`
  if (label) {
    tabLabel += ` and stop ${label}`
    if (hiddenCount) {
      tabLabel += ` (including ${hidden})`
    }
  } else if (hiddenCount) {
    tabLabel += ` and stop ${hidden}`
  }
  useRunningTerminalCloseConfirmStore.getState().requestRunningTerminalCloseConfirm({
    terminalTabId: JSON.stringify(['bulk', worktreeId, ...ids]),
    tabLabel,
    copyKind: 'bulk',
    onConfirm: () => {
      if (
        hasNewBulkWorkers(workers, bulkWorkerImpact(worktreeId, ids).workers) &&
        guardBulkWorkerClose(worktreeId, ids, original, onConfirm, hiddenCount)
      ) {
        return
      }
      onConfirm()
    }
  })
  return true
}

export function closeOtherTerminalTabs(tabId: string, activeWorktreeId: string | null): void {
  if (!activeWorktreeId) {
    return
  }
  const state = useAppStore.getState()
  if (hasUnroutableTerminalWorktreeOwner(state, activeWorktreeId)) {
    return
  }
  const targets = (state.tabsByWorktree[activeWorktreeId] ?? []).filter(
    (tab) =>
      tab.id !== tabId &&
      !isUnifiedTabPinned(state, activeWorktreeId, tab.id) &&
      !isWorkerTabHidden(state, activeWorktreeId, tab.id)
  )
  const close = () => {
    state.setActiveTab(tabId)
    for (const tab of targets) {
      const latest = useAppStore.getState()
      if (isWorkerTabHidden(latest, activeWorktreeId, tab.id)) {
        continue
      }
      closeTerminalTab(tab.id, {
        reason: 'user',
        skipRunningProcessConfirm: true,
        rejectPinned: true
      })
    }
  }
  if (
    !guardBulkWorkerClose(
      activeWorktreeId,
      targets.map((tab) => tab.id),
      'Other tabs',
      close
    )
  ) {
    close()
  }
}
