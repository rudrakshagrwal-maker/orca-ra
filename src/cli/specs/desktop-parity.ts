import type { CommandSpec } from '../command-spec'

export const DESKTOP_PARITY_COMMANDS = {
  do: [
    'Run a registered desktop action',
    '[<action-id> | --list] [--arg <key=value>] [--quiet]',
    ['id'],
    ['list', 'arg', 'quiet']
  ],
  snapshot: [
    'List projects, workspaces, terminal panes, layouts and agents in one call',
    '',
    [],
    []
  ],
  notify: ['Show a desktop notification', '<title> [--body <text>]', ['title'], ['body']],
  'activity set': ['Show or hide sidebar activity', '<on|off>', ['mode'], []],
  'activity group': ['Set sidebar activity grouping', '<session|priority>', ['grouping'], []],
  'toolbar layout': [
    'Place the toolbar on the left or above the workbench',
    '<left|above>',
    ['layout'],
    []
  ],
  'painting set': ['Set the window painting', '<none|rotate|name>', ['name'], []],
  'painting list': ['List window paintings', '[--quiet]', [], ['quiet']],
  'keep-awake set': ['Set the computer awake policy', '<off|while-working|always>', ['mode'], []],
  'keep-awake status': ['Show the current awake policy and power assertion', '', [], []],
  'agent usage': [
    'Read an agent provider’s usage windows',
    '<claude|codex> [--cached]',
    ['agent'],
    ['cached']
  ],
  'agent open': ['Open the new-agent bar', '[--project <name-or-id>]', [], ['project']],
  'agent list': ['List agents and their states across workspaces', '[--quiet]', [], ['quiet']],
  'agent explain': [
    'Explain an agent’s current state',
    '[--pane <pane-key> | --terminal <handle>]',
    [],
    ['pane', 'terminal']
  ],
  'agent wait': [
    'Wait for an agent to reach a state',
    '--until <state> [--pane <pane-key> | --terminal <handle>] [--timeout-ms <ms>]',
    [],
    ['pane', 'terminal', 'until', 'timeout-ms']
  ],
  'sidebar resize': ['Set the sidebar width in pixels', '<width>', ['width'], []],
  'sidebar sort': [
    'Set sidebar sort order',
    '<recent|name|manual> [--projects]',
    ['sort'],
    ['projects']
  ],
  'sidebar group': ['Set sidebar grouping', '<machine|company|state|time>', ['group'], []],
  'sidebar host': ['Set the displayed host scope', '<all|local|host>', ['scope'], []],
  'sidebar view': ['Select the sidebar view', '<projects|files|search>', ['view'], []],
  'project group list': ['List project groups', '[--quiet]', [], ['quiet']],
  'project group create': [
    'Create a project group',
    '<name> [--connection <id>]',
    ['name'],
    ['connection']
  ],
  'project group rename': ['Rename a project group', '<id> <name>', ['id', 'name'], []],
  'project group reorder': ['Reorder project groups on the same host', '<id> <id> ...', ['id'], []],
  'quick-command list': ['List saved quick commands', '[--quiet]', [], ['quiet']],
  'quick-command add': [
    'Save a terminal command or agent prompt',
    '<definition-json>',
    ['definition'],
    []
  ],
  'quick-command edit': [
    'Replace a saved quick command by ID',
    '<id> <definition-json>',
    ['id', 'definition'],
    []
  ],
  'quick-command delete': ['Delete a saved quick command', '<id>', ['id'], []],
  'keybindings get': ['Read effective keyboard shortcuts', '[<action-id>]', ['id'], []],
  'keybindings set': [
    'Set, disable or reset a shortcut',
    '<action-id> <binding|json-array|default>',
    ['id', 'binding'],
    []
  ],
  'panes list': [
    'List terminal panes and their layout',
    '[--worktree <selector>] [--quiet]',
    [],
    ['worktree', 'quiet']
  ],
  'panes resize': [
    'Resize the split containing a pane',
    '--ratio <fraction> [--terminal <handle>]',
    [],
    ['ratio', 'terminal']
  ],
  'panes equalize': [
    'Equalize the splits in a terminal tab',
    '[--terminal <handle>]',
    [],
    ['terminal']
  ],
  'panes move': [
    'Move a pane to another group or beside another pane',
    '[--terminal <handle>] (--group <id> | --target <handle> --direction <left|right|up|down>)',
    [],
    ['terminal', 'target', 'group', 'direction']
  ],
  'panes swap': [
    'Swap two panes in a terminal tab',
    '--target <handle> [--terminal <handle>]',
    [],
    ['terminal', 'target']
  ],
  'panes focus': [
    'Focus a pane or its directional neighbor',
    '[--terminal <handle>] [--direction <left|right|up|down>]',
    [],
    ['terminal', 'direction']
  ]
} as const satisfies Record<string, readonly [string, string, readonly string[], readonly string[]]>

export const DESKTOP_PARITY_COMMAND_SPECS: CommandSpec[] = Object.entries(
  DESKTOP_PARITY_COMMANDS
).map(([key, [summary, syntax, positionals, flags]]) => ({
  path: key.split(' '),
  summary,
  usage: `orca ${key}${syntax ? ` ${syntax}` : ''} [--json]`,
  allowedFlags: [...positionals, ...flags],
  positionalArgs: [...positionals],
  ...(key === 'do' ? { repeatableFlags: ['arg'] } : {}),
  ...(key === 'project group reorder' ? { repeatableFlags: ['id'], variadicPositional: true } : {}),
  ...(key === 'quick-command delete' ? { destructive: true } : {})
}))
