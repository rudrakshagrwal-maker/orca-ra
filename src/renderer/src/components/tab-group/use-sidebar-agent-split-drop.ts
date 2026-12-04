import { useEffect, useState } from 'react'
import { useAppStore } from '@/store'
import { parsePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { acquireWebviewsDragPassthrough } from '../browser-pane/host-guest/webview-drag-passthrough'
import {
  findTabGroupPanelUnderPointer,
  resolvePanelEdgePaneColumnSplit,
  type ActivePaneColumnSplitTarget
} from './tab-group-panel-split-target'
import { commitPaneColumnSplit } from './tab-drag-drop-commit'
import type { TabDragItemData } from './tab-drag-data'

const AGENT_TYPE = 'application/x-orca-agent'

export function useSidebarAgentSplitDrop(worktreeId: string, enabled: boolean) {
  const [preview, setPreview] = useState<ActivePaneColumnSplitTarget | null>(null)
  useEffect(() => {
    if (!enabled) {
      return
    }
    let drag: TabDragItemData | null = null
    let releaseWebviews: (() => void) | undefined

    function clear(): void {
      drag = null
      releaseWebviews?.()
      releaseWebviews = undefined
      setPreview(null)
    }

    function start(event: DragEvent): void {
      const id = event.dataTransfer?.getData(AGENT_TYPE)
      if (!id) {
        return
      }
      const terminalId = parsePaneKey(id)?.tabId ?? id
      const store = useAppStore.getState()
      const tab = store.unifiedTabsByWorktree[worktreeId]?.find(
        ({ id: tabId, entityId }) => tabId === terminalId || entityId === terminalId
      )
      if (!tab || (tab.contentType !== 'terminal' && tab.contentType !== 'agent-session')) {
        return
      }
      drag = {
        kind: 'tab',
        worktreeId,
        groupId: tab.groupId,
        unifiedTabId: tab.id,
        visibleTabId: terminalId,
        tabType: tab.contentType,
        label: tab.label
      }
      releaseWebviews = acquireWebviewsDragPassthrough()
    }

    function resolve(event: DragEvent): ActivePaneColumnSplitTarget | null {
      if (!drag || !event.dataTransfer?.types.includes(AGENT_TYPE)) {
        return null
      }
      const pointer = { x: event.clientX, y: event.clientY }
      const target = findTabGroupPanelUnderPointer(worktreeId, pointer)
      if (!target) {
        return null
      }
      const { groupsByWorktree, layoutByWorktree } = useAppStore.getState()
      return resolvePanelEdgePaneColumnSplit({
        activeDrag: drag,
        targetGroupId: target.groupId,
        worktreeId,
        pointer,
        groupsByWorktree,
        layoutByWorktree,
        panelRect: target.panelRect
      })
    }

    function over(event: DragEvent): void {
      if (!drag) {
        return
      }
      const target = resolve(event)
      if (target) {
        event.preventDefault()
        if (event.dataTransfer) {
          event.dataTransfer.dropEffect = 'move'
        }
      }
      setPreview((previous) =>
        previous?.groupId === target?.groupId &&
        previous?.zone === target?.zone &&
        previous?.panelRect?.left === target?.panelRect?.left &&
        previous?.panelRect?.top === target?.panelRect?.top
          ? previous
          : target
      )
    }

    function drop(event: DragEvent): void {
      const target = resolve(event)
      if (drag && target) {
        event.preventDefault()
        event.stopPropagation()
        commitPaneColumnSplit(drag, target, useAppStore.getState().dropUnifiedTab)
      }
      clear()
    }

    function leave(event: DragEvent): void {
      if (!event.relatedTarget) {
        setPreview(null)
      }
    }

    window.addEventListener('dragstart', start)
    window.addEventListener('dragover', over, true)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop, true)
    window.addEventListener('dragend', clear)
    return () => {
      window.removeEventListener('dragstart', start)
      window.removeEventListener('dragover', over, true)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop, true)
      window.removeEventListener('dragend', clear)
      clear()
    }
  }, [worktreeId, enabled])
  return enabled ? preview : null
}
