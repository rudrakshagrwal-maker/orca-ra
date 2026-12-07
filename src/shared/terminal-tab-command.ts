export type DesktopPaneDirection = 'left' | 'right' | 'up' | 'down'

type TabTarget = { worktreeId: string; tabId: string; unified?: true }
type PaneTarget = TabTarget & { leafId: string }

export type DesktopTabCommand =
  | { action: 'focus-tab'; index: number; worktreeId?: string }
  | { action: 'next-tab' | 'previous-tab' | 'reopen-tab'; worktreeId?: string }
  | (TabTarget & { action: 'pin-tab' | 'unpin-tab' | 'close-other-tabs' | 'close-tabs-to-right' })
  | (TabTarget & { action: 'move-tab'; groupId: string })
  | { action: 'set-tab-color'; worktreeId: string; tabId: string; color: string | null }
  | { action: 'maximize-pane' | 'restore-pane'; worktreeId: string; tabId: string; leafId: string }
  | (PaneTarget & { action: 'focus-pane'; direction: DesktopPaneDirection })
  | (PaneTarget & { action: 'equalize-panes' })
  | (PaneTarget & { action: 'resize-pane'; ratio: number })
  | (PaneTarget & { action: 'swap-panes'; targetLeafId: string })
  | (PaneTarget & { action: 'move-pane'; groupId: string })
  | (PaneTarget & { action: 'move-pane'; targetLeafId: string; direction: DesktopPaneDirection })

export type DesktopTabCommandResult = {
  action: DesktopTabCommand['action']
  worktreeId: string
  tabId?: string
  leafId?: string
  requestedCloseTabIds?: string[]
}

export type DesktopTabCommandRequest = DesktopTabCommand & { requestId: string }
export type DesktopTabCommandReply = { requestId: string } & (
  | { result: DesktopTabCommandResult }
  | { error: string }
)
