import { SHOW_NATIVE_CHAT_CREATION } from '@/app-shell/fork-surface-visibility'
import type { TerminalTab } from '../../../../shared/workspace-layout/terminal-tab-types'
import { CliChatResumeMenuItems } from './CliChatResumeMenuItems'
import { NativeChatCliForkMenuItems } from './NativeChatCliForkMenuItems'
import type { NativeChatTabSession } from './tab-session-history-switch'

export function TabSessionSurfaceSwitchMenuItems(props: {
  tab: Pick<TerminalTab, 'id' | 'worktreeId'>
  nativeChat?: NativeChatTabSession
  leadingSeparator: boolean
  onComplete?: () => void
}): React.JSX.Element | null {
  return props.nativeChat ? (
    <NativeChatCliForkMenuItems {...props} nativeChat={props.nativeChat} />
  ) : SHOW_NATIVE_CHAT_CREATION ? (
    <CliChatResumeMenuItems {...props} />
  ) : null
}
