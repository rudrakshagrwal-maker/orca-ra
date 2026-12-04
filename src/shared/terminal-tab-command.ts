export type DesktopTabCommand =
  | { action: 'focus-tab'; index: number; worktreeId?: string }
  | { action: 'next-tab' | 'previous-tab' | 'reopen-tab'; worktreeId?: string }
  | { action: 'pin-tab' | 'unpin-tab' | 'close-other-tabs'; worktreeId: string; tabId: string }
  | { action: 'set-tab-color'; worktreeId: string; tabId: string; color: string | null }
  | { action: 'maximize-pane' | 'restore-pane'; worktreeId: string; tabId: string; leafId: string }

export type DesktopTabCommandResult = {
  action: DesktopTabCommand['action']
  worktreeId: string
  tabId?: string
  requestedCloseTabIds?: string[]
}

export type DesktopTabCommandRequest = DesktopTabCommand & { requestId: string }
export type DesktopTabCommandReply = { requestId: string } & (
  | { result: DesktopTabCommandResult }
  | { error: string }
)
