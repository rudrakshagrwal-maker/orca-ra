import type { DesktopTabCommandResult } from '../../shared/terminal-tab-command'
import type { CommandHandler } from '../dispatch'
import { getOptionalPositiveIntegerFlag, getRequiredStringFlag } from '../flags'
import { printResult } from '../format'
import { RuntimeClientError } from '../runtime-client'
import {
  getBrowserWorktreeSelector,
  getRequiredWorktreeSelector,
  getTerminalHandle
} from '../selectors'
import {
  TERMINAL_TAB_COMMANDS,
  acceptsUnifiedTab,
  usesTabCommandWorkspace,
  type TerminalTabAction
} from '../specs/terminal-tab-commands'

export const TERMINAL_TAB_HANDLERS = Object.fromEntries(
  (Object.keys(TERMINAL_TAB_COMMANDS) as TerminalTabAction[]).map((action) => {
    const handler: CommandHandler = async ({ flags, client, cwd, json }) => {
      if (client.isRemote) {
        throw new RuntimeClientError(
          'invalid_argument',
          'Tab commands require a local Orca desktop.'
        )
      }
      const index =
        action === 'focus-tab' ? getOptionalPositiveIntegerFlag(flags, 'index') : undefined
      if (action === 'focus-tab' && index === undefined) {
        throw new RuntimeClientError('invalid_argument', '--index is required')
      }
      const color = action === 'set-tab-color' ? getRequiredStringFlag(flags, 'color') : undefined
      const groupId = action === 'move-tab' ? getRequiredStringFlag(flags, 'group') : undefined
      const tabId =
        acceptsUnifiedTab(action) && flags.has('tab-id')
          ? getRequiredStringFlag(flags, 'tab-id')
          : undefined
      if (tabId && (flags.has('terminal') || !flags.has('worktree'))) {
        throw new RuntimeClientError(
          'invalid_argument',
          'Use --tab-id with --worktree in place of --terminal.'
        )
      }
      const target = usesTabCommandWorkspace(action)
        ? {
            worktree: flags.has('worktree')
              ? await getRequiredWorktreeSelector(flags, 'worktree', cwd, client)
              : await getBrowserWorktreeSelector(flags, cwd, client, 'workspace')
          }
        : tabId
          ? { tabId, worktree: await getRequiredWorktreeSelector(flags, 'worktree', cwd, client) }
          : { terminal: await getTerminalHandle(flags, cwd, client, { requireUnambiguous: true }) }
      const result = await client.call<DesktopTabCommandResult>('terminal.tabCommand', {
        action,
        ...target,
        ...(index !== undefined ? { index } : {}),
        ...(color !== undefined ? { color: color === 'none' ? null : color } : {}),
        ...(groupId !== undefined ? { groupId } : {})
      })
      printResult(result, json, (value) =>
        value.requestedCloseTabIds
          ? `Close requested for ${value.requestedCloseTabIds.length} sibling tab(s).`
          : `${value.action} applied${value.tabId ? ` to ${value.tabId}` : ''}.`
      )
    }
    return [`terminal ${action}`, handler] as const
  })
)
