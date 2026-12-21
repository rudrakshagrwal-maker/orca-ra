import type { CSSProperties, RefObject } from 'react'
import { useMemo } from 'react'
import { ArrowLeft, Search, Server } from 'lucide-react'
import type { RepoIcon } from '../../../../../shared/repo-icon'
import type {
  SettingsNavIcon,
  SettingsNavInstallStatus
} from '@/components/settings/navigation/settings-navigation-types'
import type { GitHubRepositoryIdentity } from '../../../../../shared/github/pull-request-types'
import type { GlobalSettings } from '../../../../../shared/global-settings-types'
import { useClipboardTextCopyFeedback } from '@/hooks/clipboard/use-clipboard-text-copy-feedback'
import { useShortcutKeyComboDetails } from '@/hooks/useShortcutLabel'
import { ShortcutKeyCombo } from '../../ShortcutKeyCombo'
import { RepoIconGlyph } from '../../repo/repo-icon'
import { RepoForkIndicator } from '../../repo/repo-fork-indicator'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { resolveLeftSidebarStyleVariables } from '@/app-shell/appearance/left-sidebar-appearance'
import { hasMacTrafficLights } from '@/app-shell/app-window-chrome'
import { useAppStore } from '@/store/index'

type NavSection = {
  id: string
  title: string
  icon: SettingsNavIcon
  badge?: string
  installStatus?: SettingsNavInstallStatus
}

type NavGroup = {
  id: string
  title: string
  sections: NavSection[]
}

type RepoNavSection = NavSection & {
  badgeColor?: string
  isRemote?: boolean
  repoIcon?: RepoIcon | null
  upstream?: GitHubRepositoryIdentity | null
}

type SettingsSidebarProps = {
  activeSectionId: string
  settings: GlobalSettings | null
  generalGroups: NavGroup[]
  repoSections: RepoNavSection[]
  hasRepos: boolean
  searchInputRef?: RefObject<HTMLInputElement | null>
  searchAutoFocus?: boolean
  onBack: () => void
  onSelectSection: (sectionId: string) => void
}

function SettingsSearchField({
  searchInputRef,
  searchAutoFocus = false
}: Pick<SettingsSidebarProps, 'searchInputRef' | 'searchAutoFocus'>): React.JSX.Element {
  const t = useTranslate()
  const searchQuery = useAppStore((state) => state.settingsSearchInputQuery)
  const onSearchChange = useAppStore((state) => state.setSettingsSearchQuery)
  const searchShortcutCombos = useShortcutKeyComboDetails('settings.search')

  return (
    <div className="border-b border-worktree-sidebar-border px-3 py-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          ref={searchInputRef}
          autoFocus={searchAutoFocus}
          value={searchQuery}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder={t('auto.components.settings.SettingsSidebar.dbceaa8840', 'Search settings')}
          className="bg-background/60 pl-9 pr-14 text-[13px]"
        />
        {searchQuery === '' ? (
          <span className="pointer-events-none absolute right-2 top-1/2 flex -translate-y-1/2 items-center">
            {searchShortcutCombos.map((combo) => (
              <ShortcutKeyCombo
                key={combo.keys.join('-')}
                keys={combo.keys}
                doubleTap={combo.doubleTap}
                className="inline-flex gap-0.5"
                separatorClassName="text-[10px] text-muted-foreground"
              />
            ))}
          </span>
        ) : null}
      </div>
    </div>
  )
}

type VisibleInstallStatus = Extract<
  SettingsNavInstallStatus,
  'update-available' | 'needs-attention'
>

function isVisibleInstallStatus(
  _status: SettingsNavInstallStatus | undefined
): _status is VisibleInstallStatus {
  // RA: keep navigation quiet while the fork's skill updater is disabled.
  return false
}

export function SettingsSidebar({
  activeSectionId,
  settings,
  generalGroups,
  repoSections,
  hasRepos,
  searchInputRef,
  searchAutoFocus = false,
  onBack,
  onSelectSection
}: SettingsSidebarProps): React.JSX.Element {
  const t = useTranslate()
  const leftSidebarStyle = useMemo(() => resolveLeftSidebarStyleVariables(settings), [settings])
  const isFullScreen = useAppStore((state) => state.isFullScreen)
  const buildLabel = import.meta.env.DEV
    ? 'Dev build'
    : `${ORCA_BUILD_DATE} · ${ORCA_BUILD_COMMIT.slice(0, 7)}`
  const { copyText, status } = useClipboardTextCopyFeedback(buildLabel)
  const installStatusLabel = (status: VisibleInstallStatus): string => {
    switch (status) {
      case 'update-available':
        return t(
          'auto.components.skills.SkillFreshnessStatusPill.updateAvailable',
          'Update available'
        )
      case 'needs-attention':
        return t('auto.components.skills.SkillFreshnessStatusPill.needsAttention', 'Review skill')
    }
  }
  const installStatusClassName =
    'ml-auto shrink-0 rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium leading-none text-amber-700 dark:text-amber-300'

  return (
    <aside
      className="flex w-52 shrink-0 flex-col border-r border-workbench-line bg-workbench"
      style={leftSidebarStyle}
    >
      <div
        className="flex h-11 shrink-0 items-center border-b border-worktree-sidebar-border px-3"
        style={{ WebkitAppRegion: 'drag' } as CSSProperties}
      >
        {hasMacTrafficLights && !isFullScreen ? (
          <div className="titlebar-traffic-light-pad" />
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          onClick={onBack}
          style={{ WebkitAppRegion: 'no-drag' } as CSSProperties}
          className="justify-start gap-2 text-[13px] text-muted-foreground"
        >
          <ArrowLeft className="size-4" />
          {t('auto.components.settings.SettingsSidebar.60f8a673a7', 'Back to app')}
        </Button>
      </div>

      <SettingsSearchField searchInputRef={searchInputRef} searchAutoFocus={searchAutoFocus} />

      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-sleek px-3 py-4">
        <div className="space-y-5">
          {generalGroups.map((group) => (
            <div key={group.id} className="space-y-2">
              <p className="px-2 text-2xs text-ra-meta">{group.title}</p>
              <div className="space-y-0">
                {group.sections.map((section) => {
                  const Icon = section.icon
                  const isActive = activeSectionId === section.id

                  return (
                    <button
                      key={section.id}
                      aria-current={isActive ? 'page' : undefined}
                      data-current={isActive ? 'true' : undefined}
                      onClick={() => onSelectSection(section.id)}
                      className="ra-agent-row ra-settings-nav-row w-full gap-2 px-2 text-left text-[13px] focus-visible:outline focus-visible:outline-ring"
                    >
                      <Icon className="size-4 shrink-0" />
                      <span className="truncate">{section.title}</span>
                      {/* RA: no skill-out-of-date notices in the Settings navigation. */}
                      {isVisibleInstallStatus(section.installStatus) ? (
                        <span className={installStatusClassName}>
                          {installStatusLabel(section.installStatus)}
                        </span>
                      ) : section.badge ? (
                        <span className="ml-auto rounded-full bg-muted px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wider text-muted-foreground">
                          {section.badge}
                        </span>
                      ) : null}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}

          <div className="space-y-2">
            <p className="px-2 text-2xs text-ra-meta">
              {t('auto.components.settings.SettingsSidebar.5c9669ff9c', 'Projects')}
            </p>

            {repoSections.length > 0 ? (
              <div className="space-y-0">
                {repoSections.map((section) => {
                  const isActive = activeSectionId === section.id

                  return (
                    <button
                      key={section.id}
                      aria-current={isActive ? 'page' : undefined}
                      data-current={isActive ? 'true' : undefined}
                      onClick={() => onSelectSection(section.id)}
                      className="ra-agent-row ra-settings-nav-row w-full gap-2 px-2 text-left text-[13px] focus-visible:outline focus-visible:outline-ring"
                    >
                      <RepoIconGlyph
                        repoIcon={section.repoIcon}
                        color={section.badgeColor}
                        className="size-4 shrink-0 text-muted-foreground"
                        iconClassName="size-3.5"
                      />
                      <span className="truncate">{section.title}</span>
                      <RepoForkIndicator upstream={section.upstream} />
                      {section.isRemote && (
                        <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-[10px] text-muted-foreground">
                          <Server className="size-3" />
                          {t('auto.components.settings.SettingsSidebar.e0900f83e7', 'SSH')}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            ) : (
              <p className="px-3 text-xs text-muted-foreground">
                {hasRepos
                  ? t(
                      'auto.components.settings.SettingsSidebar.3e483e256b',
                      'No matching project settings.'
                    )
                  : t(
                      'auto.components.settings.SettingsSidebar.df38d612b7',
                      'No projects added yet.'
                    )}
              </p>
            )}
          </div>
        </div>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="mx-3 mb-3 shrink-0 justify-start font-normal text-muted-foreground"
        title={t('auto.components.settings.SettingsSidebar.copyBuild', 'Copy build details')}
        aria-live="polite"
        onClick={() => void copyText()}
      >
        {status === 'copied'
          ? t('auto.components.settings.SettingsSidebar.copied', 'Copied')
          : status === 'failed'
            ? t('auto.components.settings.SettingsSidebar.copyFailed', 'Copy failed')
            : buildLabel}
      </Button>
    </aside>
  )
}
