// RA: Remove unused surfaces and their startup dependencies from the lean fork.
import type React from 'react'

import type { GlobalSettings } from '../../../../../shared/global-settings-types'
import { UIZoomControl } from './UIZoomControl'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { ReduceVisualEffectsSetting } from './ReduceVisualEffectsSetting'
import { getReduceVisualEffectsEntries } from './appearance-reduce-visual-effects-search'
import { AppearanceAdvancedDisclosure } from './AppearanceAdvancedDisclosure'
import { WindowPaintingPicker } from './WindowPaintingPicker'
import {
  SettingsSearchableSelect,
  type SettingsSearchableSelectOption
} from '../form-controls/SettingsSearchableSelect'
import { useAppStore } from '../../../store/index'
import { SHOW_APP_THEME_SETTINGS } from '@/app-shell/fork-surface-visibility'
import { useShortcutKeyComboDetails } from '@/hooks/useShortcutLabel'
import { ShortcutHintList } from './AppearanceShortcutHintList'
import { FontAutocomplete } from './fonts/FontAutocomplete'
import {
  SettingsRow,
  SettingsSegmentedControl,
  SettingsSwitchRow
} from '../form-controls/SettingsFormControls'
import {
  DEFAULT_IDLE_AGENT_SLEEP_MINUTES,
  IDLE_AGENT_SLEEP_MINUTES
} from '../../../../../shared/agent-session/lifecycle/agent-hibernation-settings'
import { DEFAULT_APP_FONT_FAMILY } from '../../../../../shared/constants'
import {
  getCodeEditorThemeEntries,
  getLanguageEntries,
  getPaintedBackgroundEntry,
  getIdleAgentSleepEntry,
  getThemeEntries,
  getTypographyEntries,
  getZoomEntries
} from './appearance-search'
import { getMenuBarIconEntries, getSystemTrayEntries } from './appearance-system-presence-search'
import { SHOW_UI_LANGUAGE_SETTING, UI_LANGUAGE_CHOICES } from '@/i18n/supported-languages'
import { useTranslate } from '@/i18n/use-translate'
import type { UiLanguage } from '../../../../../shared/ui-language'
import { matchesSettingsSearch, normalizeSettingsSearchQuery } from '../search/settings-search'
import { translateSearchKeyword } from '../search/settings-search-keywords'
import {
  AppearanceThemeControl,
  AppearanceThemeSlotSelect,
  CodeEditorThemeSelect
} from './themes/AppearanceThemeControl'
import { useUiLanguagePickerLabels } from './use-appearance-picker-labels'

type AppearanceInterfaceSectionProps = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
  applyTheme: (theme: 'system' | 'dark' | 'light') => void
  fontSuggestions: string[]
  isDesktopMac: boolean
  isDesktopWindows: boolean
  onRequestFontSuggestions?: () => void
  forceVisiblePrimary?: boolean
}

export function AppearanceInterfaceSection({
  settings,
  updateSettings,
  applyTheme,
  fontSuggestions,
  isDesktopMac,
  isDesktopWindows,
  onRequestFontSuggestions,
  forceVisiblePrimary = false
}: AppearanceInterfaceSectionProps): React.JSX.Element {
  const t = useTranslate()
  const searchQuery = useAppStore((state) => state.settingsSearchQuery)
  const languages = useUiLanguagePickerLabels()
  const themeSlots = [
    {
      base: 'light' as const,
      title: t('auto.components.settings.AppearanceInterfaceSection.lightTheme', 'Light theme')
    },
    {
      base: 'dark' as const,
      title: t('auto.components.settings.AppearanceInterfaceSection.darkTheme', 'Dark theme')
    }
  ]
  const editorThemeEntry = getCodeEditorThemeEntries()[0]
  const editorThemeSlots = [
    {
      base: 'light' as const,
      title: t('settings.appearance.editorTheme.light', 'Light editor theme'),
      description: t(
        'settings.appearance.editorTheme.lightDescription',
        'Code editor, diff and notebook colors while the app is light.'
      )
    },
    {
      base: 'dark' as const,
      title: t('settings.appearance.editorTheme.dark', 'Dark editor theme'),
      description: t(
        'settings.appearance.editorTheme.darkDescription',
        'Code editor, diff and notebook colors while the app is dark.'
      )
    }
  ]
  const isSearching = normalizeSettingsSearchQuery(searchQuery).length > 0
  const zoomInKeyCombos = useShortcutKeyComboDetails('zoom.in')
  const zoomOutKeyCombos = useShortcutKeyComboDetails('zoom.out')
  const languageEntry = getLanguageEntries()[0]
  const menuBarIconEntry = getMenuBarIconEntries({ showMenuBarIcon: true })[0]
  const systemTrayEntry = getSystemTrayEntries({ showSystemTray: true })[0]
  const themeEntry = getThemeEntries()[0]
  const themeLabel = t('auto.components.settings.AppearancePane.932ff1fbff', 'Theme')
  const idleAgentSleepEntry = getIdleAgentSleepEntry(t)
  const paintedBackgroundEntry = getPaintedBackgroundEntry(t)
  const paintingLibrary = window.api?.ui?.windowPaintings
  const typographyEntry = getTypographyEntries()[0]
  const zoomEntry = getZoomEntries()[0]
  const reduceVisualEffectsEntry = getReduceVisualEffectsEntries()[0]
  const languageOptions: SettingsSearchableSelectOption[] = UI_LANGUAGE_CHOICES.map(
    (choice, index) => ({
      value: choice.value,
      label: languages.choices[index],
      keywords: [choice.value]
    })
  )
  if (!languageOptions.some((option) => option.value === settings.uiLanguage)) {
    languageOptions.push({
      value: settings.uiLanguage,
      label: t(
        'auto.components.settings.AppearanceInterfaceSection.languageUnavailable',
        '{{value0}} (unavailable)',
        { value0: settings.uiLanguage }
      ),
      disabled: true
    })
  }
  const advancedEntries = [
    ...getReduceVisualEffectsEntries(),
    ...getSystemTrayEntries({ showSystemTray: isDesktopWindows }),
    ...getMenuBarIconEntries({ showMenuBarIcon: isDesktopMac })
  ]
  const showAdvanced = !isSearching || matchesSettingsSearch(searchQuery, advancedEntries)
  const languageTitle = t('settings.appearance.language.title', 'Language')

  return (
    <div className="divide-y divide-border/40">
      {SHOW_APP_THEME_SETTINGS ? (
        <SearchableSetting
          title={themeLabel}
          description={themeEntry?.description}
          keywords={themeEntry?.keywords ?? ['dark', 'light', 'system']}
          forceVisible={forceVisiblePrimary}
        >
          <SettingsRow
            label={themeLabel}
            control={
              <AppearanceThemeControl
                label={themeLabel}
                settings={settings}
                updateSettings={updateSettings}
                applyTheme={applyTheme}
              />
            }
          />
        </SearchableSetting>
      ) : null}

      {paintingLibrary ? (
        <SearchableSetting {...paintedBackgroundEntry} forceVisible={forceVisiblePrimary}>
          <SettingsRow
            label={paintedBackgroundEntry.title}
            control={
              <SettingsSegmentedControl
                ariaLabel={paintedBackgroundEntry.title}
                value={settings.paintedBackground === true ? 'on' : 'off'}
                onChange={(value) => updateSettings({ paintedBackground: value === 'on' })}
                options={[
                  { value: 'off', label: t('settings.appearance.paintingOff', 'Off') },
                  { value: 'on', label: t('settings.appearance.paintingOn', 'On') }
                ]}
              />
            }
          />
          {settings.paintedBackground === true && (
            <WindowPaintingPicker
              library={paintingLibrary}
              selected={settings.windowPainting}
              onSelect={(name) => updateSettings({ windowPainting: name })}
            />
          )}
        </SearchableSetting>
      ) : null}

      {window.api?.settings ? (
        <SearchableSetting
          title={idleAgentSleepEntry.title}
          keywords={idleAgentSleepEntry.keywords ?? []}
          forceVisible={forceVisiblePrimary}
        >
          <SettingsRow
            label={idleAgentSleepEntry.title}
            control={
              <SettingsSegmentedControl
                ariaLabel={idleAgentSleepEntry.title}
                value={settings.sleepIdleAgentsAfter ?? DEFAULT_IDLE_AGENT_SLEEP_MINUTES}
                options={IDLE_AGENT_SLEEP_MINUTES.map((minutes) => ({
                  value: minutes,
                  label:
                    minutes === 0
                      ? t('settings.appearance.sleepIdleAgentsOff', 'Off')
                      : t('settings.appearance.sleepIdleAgentsMinutes', '{{count}} min', {
                          count: minutes
                        })
                }))}
                onChange={(minutes) => updateSettings({ sleepIdleAgentsAfter: minutes })}
              />
            }
          />
        </SearchableSetting>
      ) : null}

      {SHOW_APP_THEME_SETTINGS
        ? themeSlots.map((slot) => (
            <SearchableSetting
              key={slot.base}
              title={slot.title}
              description={t(
                'auto.components.settings.AppearanceInterfaceSection.themeSlot.description',
                'App colors for this mode.'
              )}
              keywords={[
                'plugin',
                'theme',
                'terminal',
                slot.base,
                ...translateSearchKeyword(
                  'auto.components.settings.appearance.search.matchTerminal',
                  'match terminal',
                  undefined,
                  t
                )
              ]}
              forceVisible={forceVisiblePrimary}
            >
              <SettingsRow
                label={slot.title}
                control={
                  <AppearanceThemeSlotSelect
                    base={slot.base}
                    label={slot.title}
                    settings={settings}
                    updateSettings={updateSettings}
                  />
                }
              />
            </SearchableSetting>
          ))
        : null}

      {editorThemeSlots.map((slot) => (
        <SearchableSetting
          key={slot.base}
          title={slot.title}
          description={editorThemeEntry?.description}
          keywords={editorThemeEntry?.keywords ?? []}
          forceVisible={forceVisiblePrimary}
        >
          <SettingsRow
            label={slot.title}
            description={slot.description}
            control={
              <CodeEditorThemeSelect
                base={slot.base}
                label={slot.title}
                settings={settings}
                updateSettings={updateSettings}
              />
            }
          />
        </SearchableSetting>
      ))}

      {SHOW_UI_LANGUAGE_SETTING ? (
        <SearchableSetting
          title={languageTitle}
          description={languageEntry?.description}
          keywords={languageEntry?.keywords ?? []}
          forceVisible={forceVisiblePrimary}
        >
          <SettingsRow
            label={languageTitle}
            control={
              <SettingsSearchableSelect
                ariaLabel={languageTitle}
                value={settings.uiLanguage}
                groups={[{ key: 'ui-languages', options: languageOptions }]}
                onValueChange={(value) => updateSettings({ uiLanguage: value as UiLanguage })}
                searchPlaceholder={t(
                  'auto.components.settings.SettingsSearchableSelect.searchLanguages',
                  'Search languages…'
                )}
              />
            }
          />
        </SearchableSetting>
      ) : null}

      <SearchableSetting
        title={t('auto.components.settings.AppearancePane.173edfb768', 'UI zoom')}
        description={zoomEntry?.description}
        keywords={zoomEntry?.keywords ?? ['zoom', 'scale', 'shortcut']}
        forceVisible={forceVisiblePrimary}
      >
        <SettingsRow
          label={t('auto.components.settings.AppearancePane.173edfb768', 'UI zoom')}
          // Explain the shortcut and terminal exception; the zoom buttons already explain scaling.
          description={
            <>
              <ShortcutHintList combos={zoomInKeyCombos} /> /{' '}
              <ShortcutHintList combos={zoomOutKeyCombos} />{' '}
              {t(
                'auto.components.settings.AppearancePane.ef89200c1f',
                'when not in a terminal pane.'
              )}
            </>
          }
          control={<UIZoomControl />}
        />
      </SearchableSetting>

      <SearchableSetting
        title={t('auto.components.settings.AppearancePane.657a7230a2', 'IDE font')}
        description={typographyEntry?.description}
        keywords={typographyEntry?.keywords ?? ['font', 'typeface', 'typography']}
        forceVisible={forceVisiblePrimary}
      >
        <SettingsRow
          label={t('auto.components.settings.AppearancePane.657a7230a2', 'IDE font')}
          control={
            <FontAutocomplete
              value={settings.appFontFamily}
              suggestions={fontSuggestions}
              placeholder={DEFAULT_APP_FONT_FAMILY}
              onRequestSuggestions={onRequestFontSuggestions}
              onChange={(value) =>
                updateSettings({ appFontFamily: value.trim() || DEFAULT_APP_FONT_FAMILY })
              }
            />
          }
        />
      </SearchableSetting>

      {showAdvanced ? (
        <AppearanceAdvancedDisclosure showTopBorder={false}>
          <div className="divide-y divide-border/40">
            <ReduceVisualEffectsSetting
              entry={reduceVisualEffectsEntry}
              enabled={settings.reduceVisualEffects === true}
              updateSettings={updateSettings}
            />

            {isDesktopWindows ? (
              <SearchableSetting
                title={t(
                  'auto.components.settings.AppearancePane.95a5581f66',
                  'Minimize to tray on close'
                )}
                description={systemTrayEntry?.description}
                keywords={systemTrayEntry?.keywords ?? ['tray', 'minimize', 'close']}
              >
                <SettingsSwitchRow
                  label={t(
                    'auto.components.settings.AppearancePane.95a5581f66',
                    'Minimize to tray on close'
                  )}
                  // Explain the non-obvious platform restriction and keep-running consequence.
                  description={t(
                    'auto.components.settings.AppearancePane.b707773a0d',
                    'When enabled, closing the window keeps Orca running in the system tray instead of quitting.'
                  )}
                  checked={settings.minimizeToTrayOnClose === true}
                  onChange={() =>
                    updateSettings({ minimizeToTrayOnClose: !settings.minimizeToTrayOnClose })
                  }
                />
              </SearchableSetting>
            ) : null}

            {isDesktopMac ? (
              <SearchableSetting
                title={t('settings.appearance.menuBarIcon.026624e2ec', 'Show menu bar icon')}
                description={menuBarIconEntry?.description}
                keywords={menuBarIconEntry?.keywords ?? ['menu bar', 'status item', 'activity']}
              >
                <SettingsSwitchRow
                  label={t('settings.appearance.menuBarIcon.026624e2ec', 'Show menu bar icon')}
                  // Hiding the status item preserves Dock activation and close-keeps-running behavior.
                  description={t(
                    'settings.appearance.menuBarIcon.description',
                    'Keep an Orca shortcut and activity indicator in the macOS menu bar.'
                  )}
                  checked={settings.showMenuBarIcon !== false}
                  onChange={() =>
                    updateSettings({ showMenuBarIcon: settings.showMenuBarIcon === false })
                  }
                />
              </SearchableSetting>
            ) : null}
          </div>
        </AppearanceAdvancedDisclosure>
      ) : null}
    </div>
  )
}
