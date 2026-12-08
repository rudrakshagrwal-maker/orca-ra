import { buildAgentRowLineageTree } from '@/components/dashboard/agent-row-lineage-model'
import {
  dashboardRowBucketProjection,
  type AgentRowUnreadState,
  readAgentRowTurnRecords
} from '@/components/dashboard/dashboard-row-bucket'
import type { DashboardAgentRow } from '@/components/dashboard/useDashboardData'
import type { AgentStatusOrchestrationContext } from '../../../../shared/agent-status/contracts/agent-status-types'
import { buildCollapsedChildAgentSignalStates } from './workspace-card/activity/worktree-card-idle-child-agents'
import {
  getAgentDotState,
  SUMMARY_STATE_ORDER
} from './workspace-card/activity/worktree-card-agent-summary'
import type { TerminalTab } from '../../../../shared/workspace-layout/terminal-tab-types'
import { parsePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import type { SidebarRow } from './sidebar-agent-list'

export function projectSidebarAgentTree(
  items: SidebarRow[],
  byId: ReadonlyMap<string, SidebarRow>,
  parents: ReadonlyMap<string, string>
) {
  const matchingIds = new Set(items.map(({ id }) => id))
  const parentInProject = (id: string) => {
    const parent = parents.get(id)
    if (!parent || matchingIds.has(parent)) {
      return parent
    }
    const parentRow = byId.get(parent)
    return !parentRow || parentRow.companyId === byId.get(id)?.companyId ? parent : undefined
  }
  const included = new Set<string>()
  for (const item of items) {
    for (let id: string | undefined = item.id; id && !included.has(id); id = parentInProject(id)) {
      included.add(id)
    }
  }
  const workersByParent = new Map<string, SidebarRow[]>()
  const roots: SidebarRow[] = []
  for (const id of included) {
    const row = byId.get(id)
    if (!row) {
      continue
    }
    const seen = new Set([id])
    let parent: string | undefined
    for (let up = parentInProject(id); up; up = parentInProject(up)) {
      if (seen.has(up)) {
        parent = undefined
        break
      }
      seen.add(up)
      if (!parent && byId.has(up)) {
        parent = up
      }
    }
    if (!parent) {
      roots.push(row)
    } else {
      const workers = workersByParent.get(parent) ?? []
      workers.push(row)
      workersByParent.set(parent, workers)
    }
  }
  return { roots, workersByParent }
}

// RA: start order is independent of status, turn timestamps and acknowledgements.
export function buildSidebarAgentTree(
  rows: DashboardAgentRow[],
  state: AgentRowUnreadState & { tabsByWorktree?: Record<string, TerminalTab[]> },
  contexts: Record<string, AgentStatusOrchestrationContext> = {}
) {
  // RA: missing parents get a dim placeholder, never a promoted child.
  const allRows = [...rows]
  const byPane = new Map(rows.map((row) => [row.paneKey, row]))
  const byHandle = new Map(
    rows.filter((row) => row.entry.terminalHandle).map((row) => [row.entry.terminalHandle!, row])
  )
  const closedParentPaneKeys = new Set<string>()
  const tabsById = new Map(
    Object.values(state.tabsByWorktree ?? {})
      .flat()
      .map((tab) => [tab.id, tab])
  )
  for (const row of allRows) {
    const context = row.entry.orchestration
    const handle = context?.parentTerminalHandle || context?.coordinatorHandle
    const parentKey =
      context?.parentPaneKey ||
      (handle ? (byHandle.get(handle)?.paneKey ?? `closed-parent:${handle}`) : undefined)
    if (!parentKey || parentKey === row.paneKey || byPane.has(parentKey)) {
      continue
    }
    const tab = tabsById.get(parsePaneKey(parentKey)?.tabId ?? '')
    const title =
      tab?.customTitle?.trim() ||
      tab?.title.trim() ||
      context?.parentTitle?.trim() ||
      handle ||
      'Agent'
    const parent: DashboardAgentRow = {
      ...row,
      paneKey: parentKey,
      state: 'idle',
      rowSource: 'live',
      startedAt: tab?.createdAt ?? row.startedAt,
      tab: tab ?? { ...row.tab, title, customTitle: null },
      activationPaneKey: undefined,
      childRow: undefined,
      entry: {
        paneKey: parentKey,
        terminalHandle: handle,
        state: 'done', // RA: idle is a derived row state, never a wire status.
        prompt: '',
        updatedAt: row.entry.updatedAt,
        stateStartedAt: row.entry.stateStartedAt,
        stateHistory: [],
        orchestration: contexts[parentKey]
      }
    }
    // RA: a parent awaiting status hydration is still a live, focusable tab.
    if (!tab) {
      closedParentPaneKeys.add(parentKey)
    }
    byPane.set(parentKey, parent)
    if (handle) {
      byHandle.set(handle, parent)
    }
    allRows.push(parent)
  }
  const tree = buildAgentRowLineageTree(
    allRows.sort(
      (a, b) =>
        (a.startedAt || a.tab.createdAt) - (b.startedAt || b.tab.createdAt) ||
        a.paneKey.localeCompare(b.paneKey)
    )
  )
  const records = readAgentRowTurnRecords(state)
  const unvisitedPaneKeys = new Set<string>()
  for (const row of rows) {
    const { unseen } = dashboardRowBucketProjection(row, records)
    if (unseen) {
      unvisitedPaneKeys.add(row.paneKey)
    }
  }
  // RA: combine parent and descendant urgency without masking a parent's own permission prompt.
  const descendantStates = new Map(
    buildCollapsedChildAgentSignalStates(tree.childrenByParentPaneKey, true)
  )
  for (const row of allRows) {
    const own = getAgentDotState(row)
    const child = descendantStates.get(row.paneKey)
    if (child && SUMMARY_STATE_ORDER.indexOf(own) < SUMMARY_STATE_ORDER.indexOf(child)) {
      descendantStates.set(row.paneKey, own)
    }
  }
  const agentRows = allRows.filter((row) => !closedParentPaneKeys.has(row.paneKey))
  // RA: count real agents through every level, including below closed placeholders.
  const descendantCounts = new Map<string, number>()
  const countDescendants = (paneKey: string): number => {
    const cached = descendantCounts.get(paneKey)
    if (cached !== undefined) {
      return cached
    }
    descendantCounts.set(paneKey, 0)
    const count = (tree.childrenByParentPaneKey.get(paneKey) ?? []).reduce(
      (total, child) =>
        total + (closedParentPaneKeys.has(child.paneKey) ? 0 : 1) + countDescendants(child.paneKey),
      0
    )
    descendantCounts.set(paneKey, count)
    return count
  }
  for (const paneKey of tree.childrenByParentPaneKey.keys()) {
    countDescendants(paneKey)
  }
  return {
    ...tree,
    agentRows,
    unvisitedPaneKeys,
    closedParentPaneKeys,
    // RA: share the existing descendant urgency projection, including nested orchestrators.
    descendantStates,
    descendantCounts
  }
}
