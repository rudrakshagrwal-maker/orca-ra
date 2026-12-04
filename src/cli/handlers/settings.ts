import type { CommandHandler } from '../dispatch'
import { printResult } from '../format'
import { getPresentStringFlag, getRequiredStringFlag, getRequiredStringFlagAllowingEmpty } from '../flags'
import { RuntimeClientError } from '../runtime/types'
import { desktopSettingSchemas } from '../../shared/rpc-contract/desktop-settings-params'
import { DesktopAction } from '../../shared/rpc-contract/desktop-action-params'
import { rejectRemoteSelectionFlags } from '../remote-selection-flag-rejection'

type SettingValues = { key: string; value: unknown } | { settings: Record<string, unknown> }

function requireLocalDesktop(flags: ReadonlyMap<string, string | boolean>): void {
  rejectRemoteSelectionFlags(flags, 'the local Orca desktop')
  if (flags.has('host') && flags.get('host') !== 'local') {
    throw new RuntimeClientError('invalid_argument', 'This command only targets the local Orca desktop.')
  }
}

function isSettingKey(key: string): key is keyof typeof desktopSettingSchemas {
  return Object.hasOwn(desktopSettingSchemas, key)
}

function requireSettingKey(key: string): keyof typeof desktopSettingSchemas {
  if (!isSettingKey(key)) {
    throw new RuntimeClientError('invalid_argument', `Unknown desktop setting: ${key}`)
  }
  return key
}

function formatValue(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

function formatSettings(result: SettingValues): string {
  return 'key' in result
    ? formatValue(result.value)
    : Object.entries(result.settings)
        .map(([key, value]) => `${key}: ${formatValue(value)}`)
        .join('\n')
}

function setProjectFold(open: boolean): CommandHandler {
  return async ({ flags, client, json }) => {
    requireLocalDesktop(flags)
    const repo = getRequiredStringFlag(flags, 'repo')
    const result = await client.call('ui.desktopAction', { action: 'set-project-fold', repo, open })
    printResult(result, json, () => `Requested ${open ? 'unfold' : 'fold'} for ${repo}`)
  }
}

export const SETTINGS_HANDLERS: Record<string, CommandHandler> = {
  'settings get': async ({ flags, client, json }) => {
    requireLocalDesktop(flags)
    const key = getPresentStringFlag(flags, 'key')
    const result = await client.call<SettingValues>('settings.desktopGet', {
      ...(key === undefined ? {} : { key: requireSettingKey(key) })
    })
    printResult(result, json, formatSettings)
  },
  'settings set': async ({ flags, client, json }) => {
    requireLocalDesktop(flags)
    const key = requireSettingKey(getRequiredStringFlag(flags, 'key'))
    const raw = getRequiredStringFlagAllowingEmpty(flags, 'value')
    const schema = desktopSettingSchemas[key]
    let value: unknown = raw
    if (!schema.safeParse(raw).success) {
      try {
        value = JSON.parse(raw)
      } catch {
        throw new RuntimeClientError('invalid_argument', `Invalid value for ${key}: ${raw}`)
      }
    }
    if (!schema.safeParse(value).success) {
      throw new RuntimeClientError('invalid_argument', `Invalid value for ${key}: ${raw}`)
    }
    const result = await client.call<SettingValues>('settings.desktopSet', { key, value })
    printResult(result, json, formatSettings)
  },
  'settings open': async ({ flags, client, json }) => {
    requireLocalDesktop(flags)
    const pane = getPresentStringFlag(flags, 'pane')
    const repo = getPresentStringFlag(flags, 'repo')
    const action = DesktopAction.safeParse({
      action: 'open-settings',
      ...(pane && { pane }),
      ...(repo && { repo })
    })
    if (!action.success) {
      throw new RuntimeClientError('invalid_argument', action.error.issues[0].message)
    }
    const result = await client.call('ui.desktopAction', action.data)
    printResult(result, json, () => 'Requested Settings')
  },
  'sidebar toggle': async ({ flags, client, json }) => {
    requireLocalDesktop(flags)
    const result = await client.call('ui.desktopAction', { action: 'toggle-sidebar' })
    printResult(result, json, () => 'Requested sidebar toggle')
  },
  'sidebar fold': setProjectFold(false),
  'sidebar unfold': setProjectFold(true)
}
