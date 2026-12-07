import type React from 'react'
import { useLayoutEffect } from 'react'

import type { GlobalSettings } from '../../../../../shared/global-settings-types'

import { AppearanceInterfaceSection } from './AppearanceInterfaceSection'
import { AppearanceWindowSidebarSection } from './AppearanceWindowSidebarSection'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SettingsRow, SettingsSegmentedControl } from '../form-controls/SettingsFormControls'
import { matchesSettingsSearch } from '../search/settings-search'
import { useAppStore } from '../../../store/index'
import { USAGE_PERCENTAGE_DISPLAY_SETTING_ID } from './appearance-usage-percentage-search'
import { getAppIconEntries } from './appearance-app-icon-search'
import {
  getCodeEditorThemeEntries,
  getLanguageEntries,
  getLayoutEntries,
  getIdleAgentSleepEntry,
  getPaintedBackgroundEntry,
  getTypographyEntries,
  getZoomEntries
} from './appearance-search'
import { getMenuBarIconEntries, getSystemTrayEntries } from './appearance-system-presence-search'
import { getReduceVisualEffectsEntries } from './appearance-reduce-visual-effects-search'
import { getTerminalAppearanceSearchEntries } from '../terminal/terminal-search'
import { TerminalAppearanceSection } from '../terminal/appearance/TerminalAppearanceSection'
import type { UseTerminalConfigImportReturn } from '../terminal/configuration/useTerminalConfigImport'
import type { UseWarpThemeImportReturn } from '../terminal/themes/useWarpThemeImport'
import { AppIconSelector } from './AppIconSelector'
import { normalizeAppIconId } from '../../../../../shared/app-icon'
import { getRendererAppPlatform } from '@/app-shell/platform/renderer-app-platform'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { SHOW_UI_LANGUAGE_SETTING } from '@/i18n/supported-languages'
import { useTranslate } from '@/i18n/use-translate'

type AppearancePaneProps = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
  applyTheme: (theme: 'system' | 'dark' | 'light') => void
  fontSuggestions: string[]
  terminalFontSuggestions: string[]
  onRequestFontSuggestions?: () => void
  systemPrefersDark: boolean
  terminalConfigImport: UseTerminalConfigImportReturn
  warpThemes: UseWarpThemeImportReturn
}

export function AppearancePane({
  settings,
  updateSettings,
  applyTheme,
  fontSuggestions,
  terminalFontSuggestions,
  onRequestFontSuggestions,
  systemPrefersDark,
  terminalConfigImport,
  warpThemes
}: AppearancePaneProps): React.JSX.Element {
  const t = useTranslate()
  const searchQuery = useAppStore((state) => state.settingsSearchQuery)
  const appearanceAccordionDeepLink = useAppStore((state) => state.appearanceAccordionDeepLink)
  const clearAppearanceAccordionDeepLink = useAppStore(
    (state) => state.clearAppearanceAccordionDeepLink
  )
  const isWebClient = isWebClientLocation()
  // Windows web clients have no local system tray; require desktop Electron.
  const isDesktopWindows = getRendererAppPlatform() === 'win32' && !isWebClient
  const isDesktopMac = getRendererAppPlatform() === 'darwin' && !isWebClient

  useLayoutEffect(() => {
    if (!appearanceAccordionDeepLink) {
      return
    }
    clearAppearanceAccordionDeepLink()
    const frameId = requestAnimationFrame(() => {
      document
        .getElementById(USAGE_PERCENTAGE_DISPLAY_SETTING_ID)
        ?.scrollIntoView({ block: 'nearest' })
    })
    return () => {
      cancelAnimationFrame(frameId)
    }
  }, [appearanceAccordionDeepLink, clearAppearanceAccordionDeepLink])
  const interfaceTitle = t('auto.components.settings.AppearancePane.interfaceTitle', 'Interface')
  const tabsLayout = {
    title: t('settings.appearance.toolbarLayout', 'Toolbar layout'),
    keywords: ['tabs', 'sidebar']
  }
  const tabsFill = {
    title: t('settings.appearance.workspaceTabsFill', 'Tabs fill available space')
  }
  const sidebarTextSize = {
    title: t('settings.appearance.sidebarTextSize', 'Sidebar text size'),
    keywords: ['sidebar', 'font', 'size']
  }
  const terminalTitle = t('auto.components.settings.AppearancePane.terminalTitle', 'Terminal')
  const windowSidebarTitle = t(
    'auto.components.settings.AppearancePane.e90c5d745a',
    'Window & sidebar'
  )
  const windowSidebarSummary = t(
    'auto.components.settings.AppearancePane.windowSidebarSummary',
    'Sidebar and window controls'
  )

  const interfaceSearchEntries = [
    { title: interfaceTitle },
    tabsLayout,
    tabsFill,
    sidebarTextSize,
    ...(isWebClient ? [] : [getIdleAgentSleepEntry(t)]),
    ...(window.api?.ui?.windowPaintings ? [getPaintedBackgroundEntry(t)] : []),
    ...getCodeEditorThemeEntries(),
    ...getZoomEntries(),
    ...getTypographyEntries(),
    ...(SHOW_UI_LANGUAGE_SETTING ? getLanguageEntries() : []),
    ...getReduceVisualEffectsEntries(),
    ...getSystemTrayEntries({ showSystemTray: isDesktopWindows }),
    ...getMenuBarIconEntries({ showMenuBarIcon: isDesktopMac })
  ]
  const terminalSearchEntries = [
    { title: terminalTitle },
    ...getTerminalAppearanceSearchEntries({
      showDesktopThemeImports: !isWebClient
    })
  ]
  const windowSearchEntries = [
    {
      title: windowSidebarTitle,
      description: windowSidebarSummary
    },
    ...getLayoutEntries()
  ]

  const interfaceMatches = matchesSettingsSearch(searchQuery, interfaceSearchEntries)
  const terminalMatches = matchesSettingsSearch(searchQuery, terminalSearchEntries)
  const windowMatches = matchesSettingsSearch(searchQuery, windowSearchEntries)
  const interfaceLabelMatches = matchesSettingsSearch(searchQuery, { title: interfaceTitle })
  const terminalLabelMatches = matchesSettingsSearch(searchQuery, { title: terminalTitle })
  const appIconMatches = matchesSettingsSearch(searchQuery, getAppIconEntries())

  return (
    <div className="space-y-6">
      {interfaceMatches ? (
        <SettingsGroup>
          <AppearanceInterfaceSection
            settings={settings}
            updateSettings={updateSettings}
            applyTheme={applyTheme}
            fontSuggestions={fontSuggestions}
            onRequestFontSuggestions={onRequestFontSuggestions}
            isDesktopMac={isDesktopMac}
            isDesktopWindows={isDesktopWindows}
            forceVisiblePrimary={interfaceLabelMatches}
          />
          <SearchableSetting {...tabsLayout} forceVisible={interfaceLabelMatches}>
            <SettingsRow
              label={tabsLayout.title}
              control={
                <SettingsSegmentedControl
                  ariaLabel={tabsLayout.title}
                  value={settings.workspaceTabsLayout ?? 'left'}
                  options={
                    [
                      { value: 'left', label: t('settings.appearance.tabsLeft', 'Left sidebar') },
                      { value: 'above', label: t('settings.appearance.tabsAbove', 'Above') }
                    ] as const
                  }
                  onChange={(value) => updateSettings({ workspaceTabsLayout: value })}
                />
              }
            />
          </SearchableSetting>
          <SearchableSetting {...tabsFill} forceVisible={interfaceLabelMatches}>
            <SettingsRow
              label={tabsFill.title}
              control={
                <SettingsSegmentedControl
                  ariaLabel={tabsFill.title}
                  value={settings.workspaceTabsFill ? 'on' : 'off'}
                  options={
                    [
                      { value: 'off', label: t('settings.appearance.tabsFillOff', 'Off') },
                      { value: 'on', label: t('settings.appearance.tabsFillOn', 'On') }
                    ] as const
                  }
                  onChange={(value) => updateSettings({ workspaceTabsFill: value === 'on' })}
                />
              }
            />
          </SearchableSetting>
          <SearchableSetting {...sidebarTextSize} forceVisible={interfaceLabelMatches}>
            <SettingsRow
              label={sidebarTextSize.title}
              control={
                <SettingsSegmentedControl
                  ariaLabel={sidebarTextSize.title}
                  value={settings.sidebarTextSize ?? 13}
                  options={([13, 14, 15] as const).map((value) => ({
                    value,
                    label: String(value)
                  }))}
                  onChange={(value) => updateSettings({ sidebarTextSize: value })}
                />
              }
            />
          </SearchableSetting>
        </SettingsGroup>
      ) : null}

      {terminalMatches ? (
        <SettingsGroup title={terminalTitle}>
          <TerminalAppearanceSection
            settings={settings}
            updateSettings={updateSettings}
            systemPrefersDark={systemPrefersDark}
            terminalFontSuggestions={terminalFontSuggestions}
            onRequestFontSuggestions={onRequestFontSuggestions}
            terminalConfigImport={terminalConfigImport}
            warpThemes={warpThemes}
            forceVisiblePrimary={terminalLabelMatches}
          />
        </SettingsGroup>
      ) : null}

      {windowMatches ? (
        <SettingsGroup title={windowSidebarTitle}>
          <AppearanceWindowSidebarSection settings={settings} updateSettings={updateSettings} />
        </SettingsGroup>
      ) : null}

      {/* Keep the App Icon easter egg at the bottom instead of inside Interface advanced. */}
      {appIconMatches ? (
        <SettingsGroup>
          <SearchableSetting
            title={t('auto.components.settings.AppearancePane.907888cd09', 'App icon')}
            description={t(
              'auto.components.settings.AppearancePane.0cd9b8228f',
              'Choose the app icon shown in the Dock and window switcher.'
            )}
            keywords={getAppIconEntries().flatMap((entry) => [
              entry.title,
              entry.description ?? '',
              ...(entry.keywords ?? [])
            ])}
            className="py-4"
          >
            <AppIconSelector
              value={normalizeAppIconId(settings.appIcon)}
              onChange={(appIcon) => updateSettings({ appIcon })}
            />
          </SearchableSetting>
        </SettingsGroup>
      ) : null}
    </div>
  )
}
