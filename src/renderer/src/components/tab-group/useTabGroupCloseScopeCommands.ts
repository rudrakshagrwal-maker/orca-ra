import { useCallback } from 'react'
import { useAppStore } from '../../store'
import { captureWorkspaceEmptiedReaction } from './workspace-emptied-reaction'
import { isEditorTabContentType } from '@/store/slices/editor/tabs/editor-tab-content-type'
import { isWorkerTabHidden } from '../terminal/worker-tab-visibility'
import { guardBulkWorkerClose, runningAgentsInTabs } from '../terminal/terminal-tab-bulk-actions'
import { useBulkTabCloseConfirmation } from '../use-bulk-tab-close-confirmation'
import type { BulkTabCloseScope } from '../../../../shared/bulk-tab-close-confirmation'
import { otherUnpinnedTabs } from '@/lib/workspace/tabs/workspace-tab-commands'

export function useTabGroupCloseScopeCommands({
  groupId,
  worktreeId,
  closeItem,
  closeMany
}: {
  groupId: string
  worktreeId: string
  closeItem: (itemId: string, opts?: { skipEmptyCheck?: boolean }) => void
  closeMany: (itemIds: string[]) => void
}) {
  const closeEmptyGroup = useAppStore((state) => state.closeEmptyGroup)
  const confirmBulkClose = useBulkTabCloseConfirmation(worktreeId)
  const selectTabIds = useCallback(
    (scope: BulkTabCloseScope, itemId?: string): string[] => {
      const state = useAppStore.getState()
      const group = (state.groupsByWorktree[worktreeId] ?? []).find(
        (candidate) => candidate.id === groupId
      )
      if (!group) {
        return []
      }
      const tabs = (state.unifiedTabsByWorktree[worktreeId] ?? []).filter(
        (tab) => tab.groupId === groupId && !isWorkerTabHidden(state, worktreeId, tab.id)
      )
      if (scope === 'editors') {
        return tabs
          .filter((tab) => isEditorTabContentType(tab.contentType) && !tab.isPinned)
          .map((tab) => tab.id)
      }
      const item = tabs.find((tab) => tab.id === itemId)
      if (!item) {
        return []
      }
      if (scope === 'others') {
        return otherUnpinnedTabs(tabs, item).map((tab) => tab.id)
      }
      const index = group.tabOrder.indexOf(item.id)
      if (index === -1) {
        return []
      }
      const order =
        scope === 'right' ? group.tabOrder.slice(index + 1) : group.tabOrder.slice(0, index)
      const closableIds = new Set(tabs.filter((tab) => !tab.isPinned).map((tab) => tab.id))
      return order.filter((id) => closableIds.has(id))
    },
    [groupId, worktreeId]
  )

  const closeGroup = useCallback(() => {
    const whenEmptied = captureWorkspaceEmptiedReaction(worktreeId)
    const survivor = () =>
      useAppStore.getState().groupsByWorktree[worktreeId]?.find((group) => group.id !== groupId)
    const state = useAppStore.getState()
    const items = (state.unifiedTabsByWorktree[worktreeId] ?? []).filter(
      (item) => item.groupId === groupId && !item.isPinned
    )
    const ids = items.map((tab) => tab.id)
    const hidden = new Set(ids.filter((id) => isWorkerTabHidden(state, worktreeId, id)))
    const lastGroup = !survivor()
    const targets = lastGroup ? ids : ids.filter((id) => !hidden.has(id))
    const count = lastGroup && hidden.size ? runningAgentsInTabs(worktreeId, [...hidden]) : 0
    const close = (confirmed: boolean) => {
      const latest = useAppStore.getState()
      const destination = survivor()
      const remaining: string[] = []
      for (const tab of latest.unifiedTabsByWorktree[worktreeId] ?? []) {
        if (tab.groupId !== groupId) {
          continue
        }
        if (isWorkerTabHidden(latest, worktreeId, tab.id)) {
          if (destination) {
            latest.moveUnifiedTabToGroup(tab.id, destination.id, { activate: false })
            continue
          }
          if (!hidden.has(tab.id)) {
            continue
          }
        }
        if (!tab.isPinned && targets.includes(tab.id)) {
          remaining.push(tab.id)
        }
      }
      if (confirmed) {
        closeMany(remaining)
      } else {
        for (const id of remaining) {
          closeItem(id, { skipEmptyCheck: true })
        }
      }
      closeEmptyGroup(worktreeId, groupId)
      whenEmptied()
    }
    if (!guardBulkWorkerClose(worktreeId, targets, 'Tab group', () => close(true), count)) {
      close(false)
    }
  }, [closeEmptyGroup, closeItem, closeMany, groupId, worktreeId])

  const closeAllEditorTabsInGroup = useCallback(() => {
    confirmBulkClose(
      'editors',
      () => selectTabIds('editors'),
      (ids) => {
        for (const id of ids) {
          closeItem(id)
        }
      }
    )
  }, [closeItem, confirmBulkClose, selectTabIds])

  const closeOthers = useCallback(
    (itemId: string) => {
      // Why: store closeOtherTabs strands dirty files if the save dialog is cancelled; route via closeMany to stay dirty-aware.
      confirmBulkClose('others', () => selectTabIds('others', itemId), closeMany)
    },
    [closeMany, confirmBulkClose, selectTabIds]
  )

  const closeInDirection = useCallback(
    (itemId: string, direction: 'left' | 'right') => {
      confirmBulkClose(direction, () => selectTabIds(direction, itemId), closeMany)
    },
    [closeMany, confirmBulkClose, selectTabIds]
  )

  const closeToRight = useCallback(
    (itemId: string) => closeInDirection(itemId, 'right'),
    [closeInDirection]
  )
  const closeToLeft = useCallback(
    (itemId: string) => closeInDirection(itemId, 'left'),
    [closeInDirection]
  )

  return { closeGroup, closeAllEditorTabsInGroup, closeOthers, closeToRight, closeToLeft }
}
