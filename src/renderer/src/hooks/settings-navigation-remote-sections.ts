// RA: Remove unused surfaces and their startup dependencies from the lean fork.

import { getRepositoryPaneSearchEntries } from '@/components/settings/repository/repository-search'
import { buildSettingsProjectList } from '@/components/settings/navigation/settings-project-list'
import { getSshPaneSearchEntries } from '@/components/settings/ssh/ssh-search'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { SettingsNavSection } from '@/components/settings/navigation/settings-navigation-types'
import { getRepoKindLabel } from '../../../shared/repo-kind'
import type { Repo } from '../../../shared/repo-types'
import { Cable, Server, SlidersHorizontal } from 'lucide-react'
import type { SettingsNavigationBuildOptions } from './settings-navigation-build-options'

export function buildRemoteSettingsSections(
  {
    isWindowsTerminalHost,
    isWebClient,
    repos,
    projectGrouping
  }: SettingsNavigationBuildOptions,
  runtimeEnvironmentsSearchEntry: SettingsNavSection['searchEntries'][number],
  reposById: ReadonlyMap<string, Repo>,
  t: Translate = translate
): SettingsNavSection[] {
  const showDesktopOnlySettings = !isWebClient
  return [
    ...(showDesktopOnlySettings
      ? [
          {
            id: 'ssh',
            title: t('auto.hooks.useSettingsNavigationMetadata.94a5afe910', 'SSH Hosts'),
            description: t(
              'auto.hooks.useSettingsNavigationMetadata.31e57d1c70',
              'Use existing machines over SSH for files, terminals, Git, and workspaces.'
            ),
            icon: Cable,
            searchEntries: getSshPaneSearchEntries(),
            group: 'remote'
          }
        ]
      : []),
    {
      id: 'servers',
      title: t('auto.hooks.useSettingsNavigationMetadata.de0c2907a1', 'Remote Orca Servers'),
      description: isWebClient
        ? 'Connect this browser to a saved Orca server.'
        : 'Run Orca on another machine and work on it from here.',
      icon: Server,
      searchEntries: [runtimeEnvironmentsSearchEntry],
      group: 'remote'
    },
    // Collapse host-specific repo rows to one project entry using the same inputs as settings panes.
    ...buildSettingsProjectList(repos, projectGrouping).map((settingsProject) => {
      const { project, representativeRepoId, setups, checkoutLabel } = settingsProject
      const representativeRepo = reposById.get(representativeRepoId) ?? repos[0]
      const hostSummary =
        setups.length > 1
          ? t('auto.hooks.useSettingsNavigationMetadata.projectHostsSummary', '{{value0}} hosts', {
              value0: setups.length
            })
          : (setups[0]?.path ?? representativeRepo.path)
      return {
        id: `repo-${representativeRepoId}`,
        title: checkoutLabel ?? project.displayName,
        description: `${getRepoKindLabel(project)} • ${hostSummary}`,
        icon: SlidersHorizontal,
        searchEntries: getRepositoryPaneSearchEntries(
          representativeRepo,
          {
            windowsRuntimeSupported: isWindowsTerminalHost
          },
          t
        ),
        group: 'repositories'
      }
    })
  ]
}
