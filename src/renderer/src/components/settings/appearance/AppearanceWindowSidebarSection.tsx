// RA: removed status-bar usage and task controls have no appearance settings.
import type React from 'react'

import type { GlobalSettings } from '../../../../../shared/global-settings-types'

import { SearchableSetting } from '../section-layout/SearchableSetting'
import { AppearanceAdvancedDisclosure } from './AppearanceAdvancedDisclosure'
import { useAppStore } from '../../../store/index'
import {
  SettingsSubsectionHeader,
  SettingsSwitchRow
} from '../form-controls/SettingsFormControls'

import { getLayoutEntries, getFollowSymlinkedDirectoriesEntry } from './appearance-search'
import { useTranslate } from '@/i18n/use-translate'
import { matchesSettingsSearch, normalizeSettingsSearchQuery } from '../search/settings-search'

type AppearanceWindowSidebarSectionProps = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
}

/** Window & Sidebar appearance section: sidebar/chrome appearance, status bar controls, and layout advanced settings. */
export function AppearanceWindowSidebarSection({
  settings,
  updateSettings
}: AppearanceWindowSidebarSectionProps): React.JSX.Element {
  const t = useTranslate()
  const searchQuery = useAppStore((state) => state.settingsSearchQuery)
  const isSearching = normalizeSettingsSearchQuery(searchQuery).length > 0

  const layoutEntries = getLayoutEntries()
  const followSymlinkEntry = getFollowSymlinkedDirectoriesEntry(t)

  const showAdvanced = !isSearching || matchesSettingsSearch(searchQuery, layoutEntries)

  return (
    <div className="space-y-2">
      {showAdvanced ? (
        <AppearanceAdvancedDisclosure contentClassName="ml-4 pt-4">
          <div className="space-y-4">
              <div className="space-y-3">
                <SettingsSubsectionHeader
                  title={t('auto.components.settings.AppearancePane.8e374ce9a3', 'File explorer')}
                />
                <div className="ml-4 divide-y divide-border/40">
                  <SearchableSetting
                    title={
                      layoutEntries[0]?.title ??
                      t(
                        'auto.components.settings.AppearancePane.7e958ee950',
                        'Show Git-ignored files'
                      )
                    }
                    description={layoutEntries[0]?.description}
                    keywords={layoutEntries[0]?.keywords ?? ['git', 'gitignore', 'ignored']}
                  >
                    <SettingsSwitchRow
                      label={t(
                        'auto.components.settings.AppearancePane.7e958ee950',
                        'Show Git-ignored files'
                      )}
                      description={t(
                        'auto.components.settings.AppearancePane.gitIgnoredGlossary',
                        'Files matched by .gitignore.'
                      )}
                      checked={settings.showGitIgnoredFiles ?? true}
                      onChange={() =>
                        updateSettings({
                          showGitIgnoredFiles: !(settings.showGitIgnoredFiles ?? true)
                        })
                      }
                    />
                  </SearchableSetting>
                  <SearchableSetting {...followSymlinkEntry}>
                    <SettingsSwitchRow
                      label={followSymlinkEntry.title}
                      description={followSymlinkEntry.description}
                      checked={settings.followSymlinkedDirectories ?? false}
                      onChange={() =>
                        updateSettings({
                          followSymlinkedDirectories: !settings.followSymlinkedDirectories
                        })
                      }
                    />
                  </SearchableSetting>
                </div>
              </div>
          </div>
        </AppearanceAdvancedDisclosure>
      ) : null}
    </div>
  )
}
