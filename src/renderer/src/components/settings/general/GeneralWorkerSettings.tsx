// RA: Keep local startup and worker controls searchable without loading other settings pages.
import type { GlobalSettings } from '../../../../../shared/global-settings-types'
import { DEFAULT_STARTUP_TASK_AGENT_LIMIT } from '../../../../../shared/ra-tasks'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { NumberField, SettingsRow, SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import { Input } from '@/components/ui/input'
import { matchesSettingsSearch } from '../search/settings-search'
import { WindowsLoginSetting } from './WindowsLoginSetting'

export function GeneralWorkerSettings({
  settings,
  updateSettings,
  query
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
  query: string
}): React.JSX.Element | null {
  // RA: worker settings have no memory admission control.
  if (
    !matchesSettingsSearch(query, [
      {
        title: 'Windows login and workers',
        keywords: [
          'startup',
          'start',
          'Orca',
          'login',
          'worker',
          'tabs',
          'hidden',
          'shown',
          'fresh',
          'launch',
          'restore',
          'Claude',
          'agents on open tasks',
          'startup task script',
          'task agents per launch'
        ]
      }
    ])
  ) {
    return null
  }
  return (
    <SettingsGroup title="Windows login and workers">
      <WindowsLoginSetting />
      <SettingsSwitchRow
        label="Fresh start on launch"
        description="Close previous sessions when Orca starts."
        checked={settings.freshStartOnLaunch !== false}
        onChange={() =>
          updateSettings({ freshStartOnLaunch: settings.freshStartOnLaunch === false })
        }
      />
      <SettingsSwitchRow
        label="Start agents on open tasks"
        description="Start Claude or Codex on claimed tasks after Orca opens."
        checked={settings.startAgentsOnOpenTasks !== false}
        onChange={() =>
          updateSettings({ startAgentsOnOpenTasks: settings.startAgentsOnOpenTasks === false })
        }
      />
      <NumberField
        label="Task agents per launch"
        description="Set to 0 to skip task agents."
        min={0}
        integer
        value={settings.startupTaskAgentLimit ?? DEFAULT_STARTUP_TASK_AGENT_LIMIT}
        onChange={(startupTaskAgentLimit) => updateSettings({ startupTaskAgentLimit })}
      />
      <SettingsRow
        label="Startup task script"
        description="Leave blank to use tasks.py in your Workspace."
        control={
          <Input
            aria-label="Startup task script"
            className="w-60 text-xs"
            value={settings.startupTaskScriptPath ?? ''}
            onChange={(event) => updateSettings({ startupTaskScriptPath: event.target.value })}
          />
        }
      />
      <SettingsSwitchRow
        label="Show worker tabs"
        description="Hidden by default. Click a worker in Projects to open its terminal."
        checked={settings.workerTabsShown === true}
        onChange={() => updateSettings({ workerTabsShown: settings.workerTabsShown !== true })}
      />
    </SettingsGroup>
  )
}
