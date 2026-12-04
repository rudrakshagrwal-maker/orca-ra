// RA: Shared presentation subscription never creates a renderer or terminal provider.
import { useRef, useSyncExternalStore } from 'react'
import { useAppStore } from '@/store'
import { selectWorktreeAgentOrchestration } from '../sidebar/workspace-card/activity/worktree-agent-orchestration-index'
import { isWorkerTabHidden, subscribeWorkerVisibility, workerVisibilityRevision } from './worker-tab-visibility'
export function useWorkerTabHidden(worktreeId: string, tabId: string): boolean {
  useSyncExternalStore(subscribeWorkerVisibility, workerVisibilityRevision)
  return useAppStore((state) => isWorkerTabHidden(state, worktreeId, tabId))
}
export function useHiddenWorkerTabSignature(worktreeId: string): string {
  const revision = useSyncExternalStore(subscribeWorkerVisibility, workerVisibilityRevision)
  const last = useRef<{ inputs: readonly unknown[]; signature: string } | null>(null)
  return useAppStore((state) => {
    const tabs = state.tabsByWorktree[worktreeId]
    const unified = state.unifiedTabsByWorktree[worktreeId]
    const inputs = [
      worktreeId, tabs, unified, selectWorktreeAgentOrchestration(state, worktreeId),
      state.settings?.workerTabsShown, revision
    ]
    const previous = last.current
    if (previous && inputs.every((value, index) => value === previous.inputs[index])) {
      return previous.signature
    }
    // RA: legacy restored terminal rows can precede their unified tab projection.
    const ids = new Set((tabs ?? []).map((tab) => tab.id))
    for (const tab of unified ?? []) { ids.add(tab.id); ids.add(tab.entityId) }
    const signature = JSON.stringify([...ids].filter((id) => isWorkerTabHidden(state, worktreeId, id)))
    last.current = { inputs, signature }
    return signature
  })
}
