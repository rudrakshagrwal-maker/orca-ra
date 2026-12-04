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
  'close-other-tabs': 'Close unpinned sibling tabs in the terminal’s tab group'
} as const

export type TerminalTabAction = keyof typeof TERMINAL_TAB_COMMANDS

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
          : ''
    return {
      path: ['terminal', action],
      summary,
      usage: `orca terminal ${action} [--${target} <${workspace ? 'selector' : 'handle'}>]${extra} [--json]`,
      allowedFlags: [
        ...LOCAL_COMMAND_FLAGS,
        target,
        ...(action === 'focus-tab' ? ['index'] : action === 'set-tab-color' ? ['color'] : [])
      ],
      destructive: action === 'close-other-tabs',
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
