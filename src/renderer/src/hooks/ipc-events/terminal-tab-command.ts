import { isWorkerTabHidden } from '@/components/terminal/worker-tab-visibility'
import { guardBulkWorkerClose } from '@/components/terminal/terminal-tab-bulk-actions'
import { TOGGLE_TERMINAL_PANE_EXPAND_EVENT } from '@/constants/terminal'
import { handleSwitchTabAcrossAllTypes } from '@/hooks/ipc-tab-switch'
import { activateTabNumberShortcut } from '@/lib/keyboard/tab-number-shortcuts'
import { revealWorkspaceSurface } from '@/lib/workspace/activation/workspace-surface-reveal'
import {
  dispatchWorkspaceTabCommand,
  otherUnpinnedTabs
} from '@/lib/workspace/tabs/workspace-tab-commands'
import { useAppStore } from '@/store'
import type {
  DesktopTabCommand,
  DesktopTabCommandResult
} from '../../../../shared/terminal-tab-command'
import { hasUnsentBrowserNotes } from '@/store/slices/browser/annotations/browser-page-annotation'
import { moveTabToGroup } from '@/components/tab-bar/tab-move-to-pane-column'
import { isDesktopPaneCommand, runDesktopPaneCommand } from './desktop-pane-command'

export async function runTerminalTabCommand(
  command: DesktopTabCommand
): Promise<DesktopTabCommandResult> {
  const store = useAppStore.getState()
  const { action } = command
  const worktreeId = command.worktreeId ?? store.activeWorktreeId
  if (!worktreeId) {
    throw new Error('No workspace is open.')
  }
  const result: DesktopTabCommandResult = { action, worktreeId }
  const reveal = (): void => {
    if (store.activeWorktreeId !== worktreeId || store.activeView !== 'terminal') {
      revealWorkspaceSurface(store, worktreeId)
    }
    if (useAppStore.getState().activeWorktreeId !== worktreeId) {
      throw new Error('The workspace could not be opened in the Orca window.')
    }
  }

  if (!('tabId' in command)) {
    reveal()
    let applied: boolean
    if (action === 'reopen-tab') {
      applied = store.reopenClosedTab(worktreeId)
      if (!applied) {
        throw new Error('No recently closed tab in this workspace.')
      }
    } else if (command.action === 'focus-tab') {
      applied = activateTabNumberShortcut(command.index - 1)
      if (!applied) {
        throw new Error('No tab at that index in the current tab group.')
      }
    } else {
      applied = handleSwitchTabAcrossAllTypes(action === 'next-tab' ? 1 : -1)
      if (!applied) {
        throw new Error('No neighboring tab in the current tab group.')
      }
    }
    const focused = useAppStore.getState().getActiveTab(worktreeId)
    return focused ? { ...result, tabId: focused.id } : result
  }

  const tabs = store.unifiedTabsByWorktree[worktreeId] ?? []
  const tab = tabs.find((item) =>
    'unified' in command && command.unified
      ? item.id === command.tabId
      : item.contentType === 'terminal' && item.entityId === command.tabId
  )
  if (!tab) {
    throw new Error('The tab is unavailable in the Orca window.')
  }
  result.tabId = tab.id
  if (command.action === 'pin-tab') {
    store.pinTab(tab.id)
  } else if (command.action === 'unpin-tab') {
    store.unpinTab(tab.id)
  } else if (command.action === 'set-tab-color') {
    store.setTabColor(tab.entityId, command.color)
  } else if (
    command.action === 'move-tab' ||
    (command.action === 'move-pane' &&
      'groupId' in command &&
      store.terminalLayoutsByTabId[tab.entityId]?.root?.type === 'leaf')
  ) {
    if (!store.groupsByWorktree[worktreeId]?.some(({ id }) => id === command.groupId)) {
      throw new Error('The target tab group was not found in this workspace.')
    }
    if (tab.groupId !== command.groupId) {
      await new Promise<void>((resolve, reject) => {
        const moved = moveTabToGroup(
          { worktreeId, unifiedTabId: tab.id, groupId: command.groupId },
          undefined,
          {
            applied: () => resolve(),
            moveHere: (move) => {
              move()
              resolve()
            },
            refused: () => reject(new Error('The tab could not be moved.'))
          }
        )
        if (moved === 'moved') {
          resolve()
        }
        if (!moved) {
          reject(new Error('The tab could not be moved.'))
        }
      })
    }
  } else if (command.action === 'close-other-tabs' || command.action === 'close-tabs-to-right') {
    const order =
      store.groupsByWorktree[worktreeId]?.find(({ id }) => id === tab.groupId)?.tabOrder ?? []
    const index = order.indexOf(tab.id)
    const right = new Set(index === -1 ? [] : order.slice(index + 1))
    const ids = otherUnpinnedTabs(tabs, tab)
      .filter((sibling) => !isWorkerTabHidden(store, worktreeId, sibling.id))
      .filter((sibling) => command.action === 'close-other-tabs' || right.has(sibling.id))
      .filter(
        (sibling) =>
          sibling.contentType !== 'browser' || !hasUnsentBrowserNotes(store, sibling.entityId)
      )
      .map((sibling) => sibling.id)
    result.requestedCloseTabIds = ids
    const close = () => {
      const current = useAppStore.getState().unifiedTabsByWorktree[worktreeId] ?? []
      if (!current.some((item) => item.id === tab.id && item.groupId === tab.groupId)) {
        return
      }
      for (const tabId of ids) {
        if (
          !isWorkerTabHidden(useAppStore.getState(), worktreeId, tabId) &&
          current.some(
            (item) => item.id === tabId && item.groupId === tab.groupId && !item.isPinned
          )
        ) {
          dispatchWorkspaceTabCommand({
            type: 'close',
            target: { kind: 'tab', worktreeId, tabId },
            bulk: true
          })
        }
      }
    }
    const label = command.action === 'close-other-tabs' ? 'Other tabs' : 'Tabs to the right'
    if (!guardBulkWorkerClose(worktreeId, ids, label, close)) {
      close()
    }
  } else if ('leafId' in command) {
    reveal()
    store.focusGroup(worktreeId, tab.groupId)
    store.setActiveTab(tab.entityId)
    store.activateTab(tab.id)
    store.setActiveTabType('terminal', worktreeId)
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    const current = useAppStore.getState()
    if (
      current.activeWorktreeId !== worktreeId ||
      current.getActiveTab(worktreeId)?.id !== tab.id
    ) {
      throw new Error('The target terminal is no longer active.')
    }
    if (isDesktopPaneCommand(command)) {
      const pane = await runDesktopPaneCommand(command)
      return { ...result, ...pane }
    }
    const applied = !window.dispatchEvent(
      new CustomEvent(TOGGLE_TERMINAL_PANE_EXPAND_EVENT, {
        cancelable: true,
        detail: {
          tabId: tab.entityId,
          leafId: command.leafId,
          expanded: command.action === 'maximize-pane'
        }
      })
    )
    if (!applied) {
      throw new Error('The target pane is unavailable for resizing.')
    }
  }
  return result
}
