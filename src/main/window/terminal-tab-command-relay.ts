import type { BrowserWindow } from 'electron'
import type {
  DesktopTabCommand,
  DesktopTabCommandReply,
  DesktopTabCommandResult
} from '../../shared/terminal-tab-command'
import { requestRendererReply } from './renderer-reply-request'

export async function requestTerminalTabCommand(
  window: BrowserWindow,
  command: DesktopTabCommand
): Promise<DesktopTabCommandResult> {
  const reply = await requestRendererReply<DesktopTabCommandReply>(window, {
    requestChannel: 'ui:terminalTabCommand',
    replyChannel: 'ui:terminalTabCommandReply',
    payload: command,
    timeoutMs: 5000,
    timeoutError: 'The Orca window did not answer the tab command.'
  })
  if ('error' in reply) {
    throw new Error(reply.error)
  }
  return reply.result
}
