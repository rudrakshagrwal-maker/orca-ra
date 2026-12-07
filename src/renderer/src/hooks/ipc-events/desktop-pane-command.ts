import { focusTerminalPaneInDirection } from '@/components/terminal-pane/terminal-directional-focus'
import { moveTerminalPaneToNewTabForClient } from '@/components/terminal-pane/layout/detach/terminal-pane-move-request-routing'
import { sendLayoutCommandToOwner } from '@/runtime/workspace-layout/commands/layout-owner-command'
import type { WindowLayoutCommand } from '@/runtime/workspace-layout/commands/layout-apply-send'
import { findRegisteredTerminalTab } from '@/runtime/hosted-terminals/mounted-surfaces/mounted-terminal-tab-registry'
import { useAppStore } from '@/store'
import { ORCA_LAYOUT_OWNER_IS_MAIN } from '../../../../shared/layout-owner-switch'
import { createNonSecureContextUuid } from '../../../../shared/non-secure-context-uuid'
import type { DesktopTabCommand } from '../../../../shared/terminal-tab-command'
import {
  layoutContainsLeafId,
  swapLayoutLeaves
} from '../../../../shared/workspace-layout/terminal-pane-tree'
import type { TerminalPaneLayoutNode } from '../../../../shared/workspace-layout/terminal-tab-types'
import {
  changedSplitRatios,
  splitRatioIntentAt,
  withPaneSplitRatios
} from '../../../../shared/workspace-layout/split-ratio-intents'

type PaneCommand = Extract<
  DesktopTabCommand,
  {
    action: 'focus-pane' | 'resize-pane' | 'equalize-panes' | 'move-pane' | 'swap-panes'
  }
>

const directions = { left: 'left', right: 'right', up: 'top', down: 'bottom' } as const

function paneParent(
  root: TerminalPaneLayoutNode,
  leafId: string,
  path: string[] = []
): { path: string; first: boolean } | null {
  if (root.type === 'leaf') return null
  for (const side of ['first', 'second'] as const) {
    const child = root[side]
    if (child.type === 'leaf' && child.leafId === leafId)
      return { path: path.join('.'), first: side === 'first' }
    const nested = paneParent(child, leafId, [...path, side])
    if (nested) return nested
  }
  return null
}

function applyLayout(
  worktreeId: string,
  command: WindowLayoutCommand,
  fallback: () => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const asToday = (): void => {
      try {
        fallback()
        resolve()
      } catch (error) {
        reject(error)
      }
    }
    if (
      !ORCA_LAYOUT_OWNER_IS_MAIN ||
      !sendLayoutCommandToOwner(worktreeId, command, {
        apply: () => resolve(),
        asToday,
        refused: (code) => reject(new Error(`Pane layout command was refused: ${code}.`))
      })
    )
      asToday()
  })
}

export function isDesktopPaneCommand(command: DesktopTabCommand): command is PaneCommand {
  return ['focus-pane', 'resize-pane', 'equalize-panes', 'move-pane', 'swap-panes'].includes(
    command.action
  )
}

export async function runDesktopPaneCommand(
  command: PaneCommand
): Promise<{ tabId?: string; leafId: string }> {
  const { worktreeId, tabId, leafId } = command
  const state = useAppStore.getState()
  if (command.action === 'move-pane' && 'groupId' in command) {
    if (!state.groupsByWorktree[worktreeId]?.some((group) => group.id === command.groupId))
      throw new Error('The target tab group was not found in this workspace.')
    const targetTabId = createNonSecureContextUuid()
    const moved = await moveTerminalPaneToNewTabForClient({
      worktreeId,
      sourceTabId: tabId,
      leafId,
      targetTabId,
      targetGroupId: command.groupId
    })
    if (moved.status !== 'moved')
      throw new Error(
        `The pane could not be moved: ${'reason' in moved ? moved.reason : 'source unavailable'}.`
      )
    return { leafId }
  }
  const manager = findRegisteredTerminalTab(tabId, worktreeId)?.tab.getManager()
  const paneId = manager?.getNumericIdForLeaf(leafId)
  if (!manager || paneId == null) throw new Error('The pane is unavailable in the Orca window.')
  if (command.action === 'focus-pane') {
    manager.setActivePane(paneId, { focus: true })
    const focused = focusTerminalPaneInDirection(manager, command.direction)
    if (!focused) throw new Error(`No visible terminal pane ${command.direction} of the target.`)
    return focused
  }
  if (state.expandedPaneByTabId[tabId])
    throw new Error('Restore the maximized pane before editing its split layout.')
  if (command.action === 'equalize-panes') {
    await applyLayout(worktreeId, { type: 'equalizePanes', tabId }, () =>
      manager.equalizePaneSizes()
    )
    return { tabId, leafId }
  }
  const saved = state.terminalLayoutsByTabId[tabId]
  if (!saved?.root || !layoutContainsLeafId(saved.root, leafId))
    throw new Error('The pane has no saved split layout.')
  const root = saved.root
  const save = (next: TerminalPaneLayoutNode, reorder = false): void => {
    if (!reorder && changedSplitRatios(root, next).length === 0) return
    if (!manager.applyLayoutGeometry(next, reorder))
      throw new Error('The pane layout changed before the command could be applied.')
    useAppStore.getState().setTabLayout(tabId, { ...saved, root: next })
  }
  if (command.action === 'resize-pane') {
    const parent = paneParent(root, leafId)
    const intent =
      parent &&
      splitRatioIntentAt(root, parent.path, parent.first ? command.ratio : 1 - command.ratio)
    if (!intent) throw new Error('The pane has no enclosing divider.')
    const next = withPaneSplitRatios(root, [intent])!
    await applyLayout(worktreeId, { type: 'setPaneRatios', tabId, ratios: [intent] }, () =>
      save(next)
    )
  } else {
    const targetLeafId = command.targetLeafId
    const targetId = manager.getNumericIdForLeaf(targetLeafId)
    if (targetId === null || !layoutContainsLeafId(root, targetLeafId))
      throw new Error('The destination pane is unavailable.')
    const side = command.action === 'swap-panes' ? 'swap' : directions[command.direction]
    await applyLayout(worktreeId, { type: 'movePane', tabId, leafId, targetLeafId, side }, () => {
      if (side === 'swap') save(swapLayoutLeaves(root, leafId, targetLeafId), true)
      else manager.movePane(paneId, targetId, side)
    })
  }
  return { tabId, leafId }
}
