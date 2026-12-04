import {
  PanelBottomClose,
  PanelRightClose,
  Pencil,
  Pin,
  PinOff,
  SquareTerminal,
  Timer,
  X
} from 'lucide-react'
import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuContent
} from '@/components/ui/context-menu'
import type { TerminalTab } from '../../../../shared/workspace-layout/terminal-tab-types'
import { useAppStore } from '../../store'
import { formatShortcutLabel, useOptionalShortcutLabel } from '@/hooks/useShortcutLabel'
import {
  canRunNativeChatSplitTarget,
  runNativeChatSplitTarget
} from '@/components/native-chat/pane/routing/native-chat-layout-actions'
import { useTranslate } from '@/i18n/use-translate'
import { TerminalTabSplitMenuSection } from './TerminalTabSplitMenuSection'
import { TabSessionSurfaceSwitchMenuItems } from './TabSessionSurfaceSwitchMenuItems'
import type { NativeChatTabSession } from './tab-session-history-switch'
import { CopyTabIdMenuItem } from './CopyTabIdMenuItem'
import { useAllowAutoClose } from './use-allow-auto-close'
import { CloseSplitPaneMenuItem } from './CloseSplitPaneMenuItem'

type SortableTabContextMenuProps = {
  tab: Pick<TerminalTab, 'id' | 'worktreeId' | 'color'>
  unifiedTabId: string
  groupId: string
  isActive: boolean
  open: boolean
  tabCount: number
  hasTabsToRight: boolean
  hasTabsToLeft: boolean
  isPinned: boolean
  onSessionSwitchComplete?: () => void
  sessionSwitchOpening?: number | null
  onActivate: (tabId: string) => void
  onClose: (tabId: string) => void
  onCloseOthers: (tabId: string) => void
  onCloseToRight: (tabId: string) => void
  onCloseToLeft: (tabId: string) => void
  onCloseSplitPane?: () => void
  onRenameOpen: () => void
  onSetTabColor: (tabId: string, color: string | null) => void
  onTogglePin: () => void
  /** Only terminal-backed agent tabs can switch view; structured chats have no terminal beneath them. */
  canToggleViewMode?: boolean
  /** Select the destination label/icon from the tab’s current chat/terminal view. */
  isChatView?: boolean
  onToggleViewMode?: () => void
  canSplitTerminal?: boolean
  nativeChat?: NativeChatTabSession
}

export function SortableTabContextMenu({
  tab,
  unifiedTabId,
  groupId,
  isActive,
  open,
  tabCount,
  isPinned,
  onSessionSwitchComplete,
  sessionSwitchOpening,
  onActivate,
  onClose,
  onCloseOthers,
  onCloseSplitPane,
  onRenameOpen,
  onTogglePin,
  canToggleViewMode = false,
  isChatView = false,
  onToggleViewMode,
  canSplitTerminal = true,
  nativeChat
}: SortableTabContextMenuProps): React.JSX.Element {
  const t = useTranslate()
  const keybindings = useAppStore((state) => state.keybindings)
  const splitRightShortcut = formatShortcutLabel('terminal.splitRight', keybindings)
  const splitDownShortcut = formatShortcutLabel('terminal.splitDown', keybindings)

  const chatSplitTarget = { kind: 'workspace-tab' as const, unifiedTabId, groupId }
  const canSplitChat =
    nativeChat !== undefined && canRunNativeChatSplitTarget(useAppStore.getState(), chatSplitTarget)

  const closeShortcut = useOptionalShortcutLabel('tab.close')
  const renameShortcut = useOptionalShortcutLabel('tab.rename')
  // Keep the route back from chat even while switching terminals into chat is disabled.
  const showTerminalViewSwitch = canToggleViewMode && isChatView && onToggleViewMode !== undefined

  // Shown only on an orchestration worker the user kept open; returns it to auto-close.
  const onAllowAutoClose = useAllowAutoClose({
    open,
    tabId: tab.id,
    worktreeId: tab.worktreeId,
    sessionId: nativeChat?.sessionId
  })

  return (
    <ContextMenuContent
      animation="none"
      className="min-w-[13rem] max-w-[calc(100vw-1rem)] whitespace-nowrap"
    >
      <TerminalTabSplitMenuSection
        unifiedTabId={unifiedTabId}
        groupId={groupId}
        tabId={tab.id}
        isActive={isActive}
        onActivate={onActivate}
        splitRightShortcut={splitRightShortcut}
        splitDownShortcut={splitDownShortcut}
        showTerminalSplit={canSplitTerminal}
      />
      {canSplitChat ? (
        <>
          <ContextMenuItem onSelect={() => runNativeChatSplitTarget(chatSplitTarget, 'right')}>
            <PanelRightClose className="size-3.5 shrink-0" />
            {t('auto.components.cmd.j.quick.actions.splitChatRight', 'Split Chat Right')}
            <ContextMenuShortcut>{splitRightShortcut}</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => runNativeChatSplitTarget(chatSplitTarget, 'down')}>
            <PanelBottomClose className="size-3.5 shrink-0" />
            {t('auto.components.cmd.j.quick.actions.splitChatDown', 'Split Chat Down')}
            <ContextMenuShortcut>{splitDownShortcut}</ContextMenuShortcut>
          </ContextMenuItem>
        </>
      ) : null}
      {showTerminalViewSwitch ? (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={onToggleViewMode}>
            <SquareTerminal className="size-3.5 shrink-0" />
            {t(
              'components.tab.bar.SortableTabContextMenu.switchToTerminalView',
              'Continue with Terminal Agent'
            )}
          </ContextMenuItem>
        </>
      ) : null}
      <TabSessionSurfaceSwitchMenuItems
        key={sessionSwitchOpening}
        tab={tab}
        nativeChat={nativeChat}
        leadingSeparator={!showTerminalViewSwitch}
        onComplete={onSessionSwitchComplete}
      />
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={onTogglePin}>
        {isPinned ? (
          <PinOff className="size-3.5 shrink-0" />
        ) : (
          <Pin className="size-3.5 shrink-0" />
        )}
        {isPinned
          ? t('auto.components.tab.bar.SortableTabContextMenu.417722e9c2', 'Unpin Tab')
          : t('auto.components.tab.bar.SortableTabContextMenu.60f958ec75', 'Pin Tab')}
      </ContextMenuItem>
      {onAllowAutoClose ? (
        <ContextMenuItem onSelect={onAllowAutoClose}>
          <Timer className="size-3.5 shrink-0" />
          {t('components.tab.bar.SortableTabContextMenu.allowAutoClose', 'Allow Auto-Close')}
        </ContextMenuItem>
      ) : null}
      <CopyTabIdMenuItem menuKind="context" unifiedTabId={unifiedTabId} />
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => !isPinned && onClose(tab.id)} disabled={isPinned}>
        <X className="size-3.5" />
        {t('auto.components.tab.bar.SortableTabContextMenu.89359a36f7', 'Close')}
        {closeShortcut ? <ContextMenuShortcut>{closeShortcut}</ContextMenuShortcut> : null}
      </ContextMenuItem>
      <ContextMenuItem inset onSelect={() => onCloseOthers(tab.id)} disabled={tabCount <= 1}>
        {t('auto.components.tab.bar.SortableTabContextMenu.8d16f9cd30', 'Close Others')}
      </ContextMenuItem>
      <CloseSplitPaneMenuItem menuKind="context" onCloseSplitPane={onCloseSplitPane} />
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={onRenameOpen}>
        <Pencil className="size-3.5" />
        {t('auto.components.tab.bar.SortableTabContextMenu.2f697b3c31', 'Change Title')}
        {renameShortcut ? <ContextMenuShortcut>{renameShortcut}</ContextMenuShortcut> : null}
      </ContextMenuItem>
    </ContextMenuContent>
  )
}
