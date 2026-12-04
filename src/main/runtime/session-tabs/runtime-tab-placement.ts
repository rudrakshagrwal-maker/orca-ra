import type { WorkspaceSessionState } from '../../../shared/workspace-session/workspace-session-state-types'
import { parsePaneKey } from '../../../shared/workspace-layout/stable-pane-id'

/** Resolve the caller's tab against the destination workspace's layout. */
export function resolveRuntimeTabPlacement(
  session: WorkspaceSessionState | null | undefined,
  worktreeId: string,
  source: { paneKey?: string | null; agentSessionId?: string }
): { groupId: string; afterTabId: string } | undefined {
  const pane = source.paneKey ? parsePaneKey(source.paneKey) : null
  if (!pane && !source.agentSessionId) {
    return undefined
  }
  const tabs = session?.unifiedTabs?.[worktreeId] ?? []
  const anchor =
    tabs.find(
      (tab) => tab.contentType === 'agent-session' && tab.entityId === source.agentSessionId
    ) ??
    tabs.find(
      (tab) =>
        tab.contentType === 'terminal' && (tab.id === pane?.tabId || tab.entityId === pane?.tabId)
    )
  if (!anchor) {
    return undefined
  }
  const group = session?.tabGroups?.[worktreeId]?.find(
    (candidate) => candidate.id === anchor.groupId && candidate.tabOrder.includes(anchor.id)
  )
  return group ? { groupId: group.id, afterTabId: anchor.id } : undefined
}
