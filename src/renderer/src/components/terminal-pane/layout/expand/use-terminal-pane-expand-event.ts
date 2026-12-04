import { useEffect } from 'react'
import { TOGGLE_TERMINAL_PANE_EXPAND_EVENT } from '@/constants/terminal'
import type { PaneManager } from '@/lib/pane-manager/pane-manager'
import { useAppStore } from '@/store'

export function useTerminalPaneExpandEvent({
  tabId,
  managerRef,
  toggleExpandPane
}: {
  tabId: string
  managerRef: React.RefObject<PaneManager | null>
  toggleExpandPane: (paneId: number) => void
}): void {
  useEffect(() => {
    const onToggleExpand = (event: Event): void => {
      const detail = (event as CustomEvent<{ tabId?: string; leafId?: string; expanded?: boolean }>)
        .detail
      if (!detail?.tabId || detail.tabId !== tabId) {
        return
      }
      const manager = managerRef.current
      if (!manager) {
        return
      }
      const panes = manager.getPanes()
      if (detail.leafId && detail.expanded !== undefined) {
        const target = manager.getNumericIdForLeaf(detail.leafId)
        if (target == null) {
          return
        }
        const expandedLeaf = useAppStore.getState().terminalLayoutsByTabId[tabId]?.expandedLeafId
        if (
          (detail.expanded && expandedLeaf === detail.leafId) ||
          (!detail.expanded && !expandedLeaf)
        ) {
          event.preventDefault()
          return
        }
        const desired = detail.expanded ? target : manager.getNumericIdForLeaf(expandedLeaf ?? '')
        if (panes.length < 2 || desired == null) {
          return
        }
        toggleExpandPane(desired)
        event.preventDefault()
        return
      }
      if (panes.length < 2) {
        return
      }
      const pane = manager.getActivePane() ?? panes[0]
      if (!pane) {
        return
      }
      toggleExpandPane(pane.id)
    }
    window.addEventListener(TOGGLE_TERMINAL_PANE_EXPAND_EVENT, onToggleExpand)
    return () => window.removeEventListener(TOGGLE_TERMINAL_PANE_EXPAND_EVENT, onToggleExpand)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId])
}
