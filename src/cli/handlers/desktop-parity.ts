import { randomUUID } from 'node:crypto'
import { REPEATED_FLAG_SEPARATOR } from '../args'
import type { CommandHandler, HandlerContext } from '../dispatch'
import {
  getOptionalPositiveIntegerFlag,
  getPresentStringFlag,
  getRequiredStringFlag
} from '../flags'
import { printResult } from '../format'
import { RuntimeClientError } from '../runtime/types'
import { rejectRemoteSelectionFlags } from '../remote-selection-flag-rejection'
import { getOptionalWorktreeSelector, getTerminalHandle } from '../selectors'
import { isKeybindingActionId, KEYBINDING_DEFINITIONS } from '../../shared/keybindings/definitions'
import { DesktopCommand, OPEN_EXCALIDRAW_ACTION } from '../../shared/rpc-contract/desktop-command-params'
import { TerminalQuickCommandsUpdate } from '../../shared/rpc-contract/terminal-quick-command-params'
import type { TerminalQuickCommand } from '../../shared/terminal/quick-commands/terminal-quick-command-types'
import type { ProjectGroup } from '../../shared/project-group-types'
import type { RateLimitState } from '../../shared/rate-limit-types'
import type { RuntimeTerminalListResult } from '../../shared/runtime-terminal-contracts'
import { AGENT_INSPECTION_HANDLERS } from './agent-inspection'

function invalid(message: string): never {
  throw new RuntimeClientError('invalid_argument', message)
}

function desktopOnly({ flags, client }: HandlerContext): void {
  rejectRemoteSelectionFlags(flags, 'the local Orca desktop')
  if (client.isRemote) invalid('This command requires the local Orca desktop.')
}

function formatJson(value: unknown): string {
  return JSON.stringify(value, null, 2)
}

async function desktop(context: HandlerContext, command: unknown): Promise<void> {
  const input = DesktopCommand.safeParse(command)
  if (!input.success) invalid(input.error.issues[0].message)
  desktopOnly(context)
  const result = await context.client.call('ui.runCommand', input.data)
  printResult(result, context.json, (value) => {
    if (
      input.data.action === 'painting' &&
      !input.data.name &&
      value &&
      typeof value === 'object' &&
      'paintings' in value &&
      Array.isArray(value.paintings)
    ) {
      return value.paintings.join('\n')
    }
    return formatJson(value)
  })
}

function parseJson(raw: string, label: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    invalid(`${label} must be valid JSON.`)
  }
}

function cliValue(context: HandlerContext, flag: string): string {
  return getRequiredStringFlag(context.flags, flag)
}

const quickList = 'settings.getTerminalQuickCommands'
type QuickCommands = { terminalQuickCommands: TerminalQuickCommand[] }

function writeQuickCommand(action: 'add' | 'edit'): CommandHandler {
  return async (context) => {
    const definition = parseJson(cliValue(context, 'definition'), 'Quick command definition')
    if (!definition || typeof definition !== 'object' || Array.isArray(definition)) {
      invalid('Quick command definition must be a JSON object.')
    }
    const id = action === 'edit' ? cliValue(context, 'id') : randomUUID()
    const params = TerminalQuickCommandsUpdate.safeParse({
      mutation: { type: 'upsert', command: { ...definition, id } }
    })
    if (!params.success) invalid(params.error.issues[0].message)
    if (action === 'edit') {
      const { result } = await context.client.call<QuickCommands>(quickList)
      if (!result.terminalQuickCommands.some((command) => command.id === id))
        invalid(`Unknown quick command: ${id}.`)
    }
    const result = await context.client.call<QuickCommands>(
      'settings.updateTerminalQuickCommands',
      params.data
    )
    printResult({ ...result, result: { id, ...result.result } }, context.json, () => id)
  }
}

const runPaneCommand =
  (action: string): CommandHandler =>
  async (context) => {
    const { flags, client, cwd, json } = context
    const direction = getPresentStringFlag(flags, 'direction')
    if (direction && !['left', 'right', 'up', 'down'].includes(direction))
      invalid('Expected --direction left, right, up or down.')
    if (action === 'focus-pane' && !direction) {
      const terminal = await getTerminalHandle(flags, cwd, client, { requireUnambiguous: true })
      const result = await client.call('terminal.focus', { terminal, navigation: 'host' })
      printResult(result, json, formatJson)
      return
    }
    desktopOnly(context)
    const ratio = action === 'resize-pane' ? Number(cliValue(context, 'ratio')) : undefined
    if (ratio !== undefined && !(ratio > 0 && ratio < 1))
      invalid('--ratio must be a fraction greater than 0 and less than 1.')
    const groupId = getPresentStringFlag(flags, 'group')
    const destination = getPresentStringFlag(flags, 'target')
    if (action === 'swap-panes' && !destination) invalid('--target is required.')
    if (
      action === 'move-pane' &&
      (groupId ? Boolean(destination || direction) : !(destination && direction))
    ) {
      invalid('Pass --group or pass both --target and --direction.')
    }
    const terminal = await getTerminalHandle(flags, cwd, client, { requireUnambiguous: true })
    const target = destination
      ? await getTerminalHandle(new Map([['terminal', destination]]), cwd, client, {
          requireUnambiguous: true
        })
      : undefined
    const result = await client.call('terminal.tabCommand', {
      action,
      terminal,
      ...(ratio === undefined ? {} : { ratio }),
      ...(direction && { direction }),
      ...(target && { target }),
      ...(groupId && { groupId })
    })
    printResult(result, json, formatJson)
  }

export const DESKTOP_PARITY_HANDLERS: Record<string, CommandHandler> = {
  ...AGENT_INSPECTION_HANDLERS,
  do: async (context) => {
    const id = getPresentStringFlag(context.flags, 'id')
    const arg = getPresentStringFlag(context.flags, 'arg')
    if (context.flags.has('list')) {
      if (id || arg) invalid('--list cannot be combined with an action ID or --arg.')
      rejectRemoteSelectionFlags(context.flags, 'the local Orca desktop')
      const actions = [
        ...KEYBINDING_DEFINITIONS.map(({ id: actionId, title }) => ({
          id: actionId,
          title,
          args:
            actionId === 'tab.selectByIndex' || actionId === 'workspace.selectByIndex'
              ? ['index']
              : actionId === 'app.newAgentBar'
                ? ['project']
                : []
        })),
        { id: OPEN_EXCALIDRAW_ACTION, title: 'Open Excalidraw board', args: ['project'] }
      ]
      console.log(
        context.json
          ? formatJson({ ok: true, result: { actions } })
          : actions
              .map((action) =>
                context.flags.has('quiet')
                  ? action.id
                  : `${action.id}\t${action.title}${action.args.length ? ` (${action.args.join(', ')})` : ''}`
              )
              .join('\n')
      )
      return
    }
    if (!id || (!isKeybindingActionId(id) && id !== OPEN_EXCALIDRAW_ACTION)) {
      invalid('Specify a valid action ID. Run orca do --list to discover actions.')
    }
    const entries = new Map<string, string>()
    for (const entry of arg?.split(REPEATED_FLAG_SEPARATOR) ?? []) {
      const separator = entry.indexOf('=')
      const key = entry.slice(0, separator)
      if (separator <= 0 || entries.has(key)) invalid('--arg requires a unique key=value pair.')
      entries.set(key, entry.slice(separator + 1))
    }
    await desktop(context, { action: 'run', id, args: Object.fromEntries(entries) })
  },
  snapshot: async ({ client, json }) => {
    const result = await client.call('status.snapshot', undefined, { timeoutMs: 30_000 })
    printResult(result, json, formatJson)
  },
  notify: async (context) => {
    desktopOnly(context)
    const result = await context.client.call('ui.notify', {
      title: cliValue(context, 'title'),
      body: getPresentStringFlag(context.flags, 'body') ?? ''
    })
    printResult(result, context.json, () => 'Notification delivered.')
  },
  'activity set': (context) => {
    const mode = cliValue(context, 'mode')
    if (mode !== 'on' && mode !== 'off') invalid('Expected on or off.')
    return desktop(context, { action: 'activity', enabled: mode === 'on' })
  },
  'activity group': (context) =>
    desktop(context, { action: 'activity', grouping: cliValue(context, 'grouping') }),
  'toolbar layout': async (context) => {
    const value = cliValue(context, 'layout')
    if (value !== 'left' && value !== 'above') invalid('Expected left or above.')
    desktopOnly(context)
    const result = await context.client.call('settings.desktopSet', {
      key: 'workspaceTabsLayout',
      value
    })
    printResult(result, context.json, () => value)
  },
  'painting set': (context) =>
    desktop(context, { action: 'painting', name: cliValue(context, 'name') }),
  'painting list': (context) => desktop(context, { action: 'painting' }),
  'keep-awake set': (context) =>
    desktop(context, { action: 'keep-awake', mode: cliValue(context, 'mode') }),
  'keep-awake status': (context) => desktop(context, { action: 'keep-awake' }),
  'agent usage': async (context) => {
    const agent = cliValue(context, 'agent').toLowerCase()
    if (agent !== 'claude' && agent !== 'codex')
      invalid('This Orca build supplies usage windows for Claude and Codex.')
    const response = await context.client.call<{ rateLimits?: RateLimitState }>(
      'accounts.list',
      {
        refreshUsage: !context.flags.has('cached')
      },
      { timeoutMs: 30_000 }
    )
    const usage = response.result.rateLimits?.[agent]
    const windows = usage
      ? { session: usage.session, weekly: usage.weekly, monthly: usage.monthly }
      : null
    printResult(
      {
        ...response,
        result: {
          agent,
          status: usage?.status ?? 'unavailable',
          windows,
          error: usage?.error ?? null
        }
      },
      context.json,
      formatJson
    )
  },
  'agent open': (context) =>
    desktop(context, {
      action: 'new-agent',
      project: getPresentStringFlag(context.flags, 'project')
    }),
  'sidebar resize': (context) =>
    desktop(context, {
      action: 'sidebar-resize',
      width: getOptionalPositiveIntegerFlag(context.flags, 'width')
    }),
  'sidebar sort': (context) =>
    desktop(context, {
      action: 'sidebar-sort',
      sort: cliValue(context, 'sort'),
      projects: context.flags.has('projects')
    }),
  'sidebar group': (context) => {
    const group = cliValue(context, 'group').toLowerCase()
    return desktop(context, {
      action: 'sidebar-group',
      group: group[0]!.toUpperCase() + group.slice(1)
    })
  },
  'sidebar host': (context) =>
    desktop(context, { action: 'sidebar-host', host: cliValue(context, 'scope') }),
  'sidebar view': (context) =>
    desktop(context, { action: 'sidebar-view', view: cliValue(context, 'view') }),
  'keybindings get': (context) =>
    desktop(context, { action: 'keybindings-get', id: getPresentStringFlag(context.flags, 'id') }),
  'keybindings set': (context) => {
    const raw = cliValue(context, 'binding')
    const bindings =
      raw === 'default' ? null : raw.startsWith('[') ? parseJson(raw, 'Bindings') : [raw]
    return desktop(context, { action: 'keybindings-set', id: cliValue(context, 'id'), bindings })
  },
  'project group list': async ({ client, flags, json }) => {
    const result = await client.call<{ groups: ProjectGroup[] }>('projectGroup.list')
    printResult(result, json, ({ groups }) =>
      groups
        .map((group) => (flags.has('quiet') ? group.id : `${group.id}\t${group.name}`))
        .join('\n')
    )
  },
  'project group create': async ({ client, flags, json }) => {
    const result = await client.call<{ group: ProjectGroup }>('projectGroup.create', {
      name: getRequiredStringFlag(flags, 'name'),
      connectionId: getPresentStringFlag(flags, 'connection')
    })
    printResult(result, json, ({ group }) => group.id)
  },
  'project group rename': async (context) => {
    const result = await context.client.call('projectGroup.update', {
      groupId: cliValue(context, 'id'),
      updates: { name: cliValue(context, 'name') }
    })
    printResult(result, context.json, formatJson)
  },
  'project group reorder': async (context) => {
    const ids = cliValue(context, 'id').split(REPEATED_FLAG_SEPARATOR)
    if (new Set(ids).size !== ids.length) invalid('Each group ID must appear once.')
    const {
      result: { groups }
    } = await context.client.call<{ groups: ProjectGroup[] }>('projectGroup.list')
    const selected = groups.find((group) => group.id === ids[0])
    if (!selected) invalid(`Unknown project group: ${ids[0]}.`)
    const peers = groups.filter(
      (group) =>
        group.parentGroupId === selected.parentGroupId &&
        (group.connectionId ?? null) === (selected.connectionId ?? null) &&
        (group.executionHostId ?? null) === (selected.executionHostId ?? null)
    )
    if (ids.length !== peers.length || !peers.every((group) => ids.includes(group.id)))
      invalid('Pass every sibling group on the same host in the desired order.')
    const tabOrders = peers.map((group) => group.tabOrder).sort((a, b) => a - b)
    const rootOrders = peers
      .map((group) => group.rootProjectOrder)
      .filter((order) => order !== undefined)
      .sort((a, b) => a - b)
    const result = await context.client.call('projectGroup.updateMany', {
      mutations: ids.map((groupId, index) => ({
        groupId,
        updates: {
          tabOrder: new Set(tabOrders).size === ids.length ? tabOrders[index] : index,
          ...(selected.parentGroupId === null && rootOrders.length === ids.length
            ? { rootProjectOrder: rootOrders[index] }
            : {})
        }
      }))
    })
    printResult(result, context.json, formatJson)
  },
  'quick-command list': async ({ client, flags, json }) => {
    const result = await client.call<QuickCommands>(quickList)
    printResult(result, json, (value) =>
      value.terminalQuickCommands
        .map(({ id, label }) => (flags.has('quiet') ? id : `${id}\t${label}`))
        .join('\n')
    )
  },
  'quick-command add': writeQuickCommand('add'),
  'quick-command edit': writeQuickCommand('edit'),
  'quick-command delete': async (context) => {
    const id = cliValue(context, 'id')
    const result = await context.client.call('settings.updateTerminalQuickCommands', {
      mutation: { type: 'delete', id }
    })
    printResult(result, context.json, () => id)
  },
  'panes list': async ({ client, flags, cwd, json }) => {
    const result = await client.call<RuntimeTerminalListResult>('terminal.list', {
      worktree: flags.has('worktree')
        ? await getOptionalWorktreeSelector(flags, 'worktree', cwd, client)
        : undefined,
      includeVisualLayouts: !flags.has('quiet') || json,
      snapshot: true,
      includePreview: false,
      limit: Number.MAX_SAFE_INTEGER
    })
    printResult(result, json, (value) =>
      flags.has('quiet') ? value.terminals.map((pane) => pane.handle).join('\n') : formatJson(value)
    )
  },
  'panes resize': runPaneCommand('resize-pane'),
  'panes equalize': runPaneCommand('equalize-panes'),
  'panes move': runPaneCommand('move-pane'),
  'panes swap': runPaneCommand('swap-panes'),
  'panes focus': runPaneCommand('focus-pane')
}
