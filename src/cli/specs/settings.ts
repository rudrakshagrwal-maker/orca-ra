import { LOCAL_COMMAND_FLAGS, type CommandSpec } from '../args'
import { FORK_SETTINGS_NAV_TARGETS } from '../../shared/settings-navigation-targets'

export const SETTINGS_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['settings', 'get'],
    summary: 'Read desktop settings or a single setting',
    usage: 'orca settings get [key] [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'key'],
    positionalArgs: ['key']
  },
  {
    path: ['settings', 'set'],
    summary: 'Change a desktop setting',
    usage: 'orca settings set <key> <value> [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'key', 'value'],
    positionalArgs: ['key', 'value'],
    notes: ['Pass a string or enum as text, and arrays or objects as JSON.'],
    examples: ['orca settings set terminalGpuAcceleration auto']
  },
  {
    path: ['settings', 'open'],
    summary: 'Open Settings in the local Orca window',
    usage: 'orca settings open [pane] [--repo <selector>] [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'pane', 'repo'],
    positionalArgs: ['pane'],
    notes: [`Pane identifiers: ${FORK_SETTINGS_NAV_TARGETS.join(', ')}. Use --repo with the repo pane.`],
    examples: ['orca settings open appearance', 'orca settings open repo --repo name:Orca']
  },
  {
    path: ['sidebar', 'toggle'],
    summary: 'Toggle the left sidebar in the local Orca window',
    usage: 'orca sidebar toggle [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS]
  },
  ...(['fold', 'unfold'] as const).map((action) => ({
    path: ['sidebar', action],
    summary: `${action === 'fold' ? 'Fold' : 'Unfold'} a project in the local sidebar`,
    usage: `orca sidebar ${action} <repo> [--json]`,
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'repo'],
    positionalArgs: ['repo'],
    notes: ['For a native folder, use folder:<id>.']
  }))
]
