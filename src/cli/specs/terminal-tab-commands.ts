import { LOCAL_COMMAND_FLAGS, type CommandSpec } from '../args'

export const TERMINAL_TAB_COMMANDS = {
  'focus-tab': 'Focus a tab by its 1-based position in the current tab group',
  'next-tab': 'Focus the next tab in the current tab group',
  'previous-tab': 'Focus the previous tab in the current tab group',
  'pin-tab': 'Pin the terminal tab',
  'unpin-tab': 'Unpin the terminal tab',
  'set-tab-color': 'Set or clear the terminal tab color',
  'maximize-pane': 'Maximize the addressed pane within its tab',
  'restore-pane': 'Restore the terminal tab’s split layout',
  'reopen-tab': 'Reopen the last closed tab in the workspace',
  'close-other-tabs': 'Close unpinned sibling tabs in the terminal’s tab group',
  'close-tabs-to-right': 'Close unpinned tabs to the right in the terminal’s tab group',
  'move-tab': 'Move a terminal tab to another group in its workspace'
} as const

export type TerminalTabAction = keyof typeof TERMINAL_TAB_COMMANDS

export function acceptsUnifiedTab(action: TerminalTabAction): boolean {
  return ['pin-tab', 'unpin-tab', 'close-other-tabs', 'close-tabs-to-right', 'move-tab'].includes(
    action
  )
}

export function usesTabCommandWorkspace(action: TerminalTabAction): boolean {
  return (
    action === 'focus-tab' ||
    action === 'next-tab' ||
    action === 'previous-tab' ||
    action === 'reopen-tab'
  )
}

export const TERMINAL_TAB_COMMAND_SPECS: CommandSpec[] = Object.entries(TERMINAL_TAB_COMMANDS).map(
  ([key, summary]) => {
    const action = key as TerminalTabAction
    const workspace = usesTabCommandWorkspace(action)
    const target = workspace ? 'worktree' : 'terminal'
    const extra =
      action === 'focus-tab'
        ? ' --index <n>'
        : action === 'set-tab-color'
          ? ' --color <#hex|none>'
          : action === 'move-tab'
            ? ' --group <id>'
            : ''
    return {
      path: ['terminal', action],
      summary,
      usage: `orca terminal ${action} [--${target} <${workspace ? 'selector' : 'handle'}>${acceptsUnifiedTab(action) ? ' | --tab-id <id> --worktree <selector>' : ''}]${extra} [--json]`,
      allowedFlags: [
        ...LOCAL_COMMAND_FLAGS,
        target,
        ...(acceptsUnifiedTab(action) ? ['tab-id', 'worktree'] : []),
        ...(action === 'focus-tab'
          ? ['index']
          : action === 'set-tab-color'
            ? ['color']
            : action === 'move-tab'
              ? ['group']
              : [])
      ],
      destructive: action === 'close-other-tabs' || action === 'close-tabs-to-right',
      notes: [
        'Requires a local Orca desktop.',
        ...(action === 'close-other-tabs'
          ? [
              'Leaves pinned tabs and browser notes open. Unsaved editor changes use Orca’s Save/Discard prompt.'
            ]
          : [])
      ]
    }
  }
)
