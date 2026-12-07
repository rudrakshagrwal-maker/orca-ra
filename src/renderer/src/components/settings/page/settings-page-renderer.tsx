import { SHOW_REMOTE_SERVER_UI } from '@/app-shell/fork-surface-visibility'
import { SettingsTargetHighlightProvider } from '../section-layout/settings-target-highlight'
import { SettingsHeader } from '../navigation/SettingsHeader'
import { getGeneralSubPageTitle } from '../general/general-sub-pages'
import { ActiveSettingsSectionProvider } from '../section-layout/SettingsSection'
import { SettingsContentScrollElementProvider } from './settings-content-scroll-element'
import { SettingsSidebar } from '../navigation/SettingsSidebar'
import { cn } from '@/lib/class-names'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { SettingsInteractionController } from './use-settings-interaction-controller'
import type { SettingsRenderContext } from './settings-render-context'
import {
  renderAgentsSettingsSection,
  renderOrchestrationSettingsSection
} from './settings-capability-section-renderers'
import { renderGeneralSettingsSection } from './settings-setup-workflow-section-renderers'
import {
  renderBrowserSettingsSection,
  renderQuickCommandsSettingsSection,
  renderTerminalSettingsSection
} from './settings-interface-primary-section-renderers'
import {
  renderAppearanceSettingsSection,
  renderShortcutsSettingsSection
} from './settings-interface-secondary-section-renderers'
import {
  renderServersSettingsSection,
  renderSshSettingsSection
} from './settings-remote-security-section-renderers'
import { renderProjectSettingsSections } from './settings-project-section-renderer'
import {
  SettingsHostScopePicker,
  shouldShowSettingsHostScopePicker
} from '../host-scope/SettingsHostScopePicker'

export function renderSettingsLoading(
  interactions: SettingsInteractionController,
  t: Translate = translate
): React.JSX.Element {
  return (
    <div
      ref={interactions.setSettingsRootNode}
      className="settings-view-shell flex min-h-0 flex-1 overflow-hidden bg-background"
    >
      <div className="flex flex-1 items-center justify-center text-muted-foreground">
        {t('auto.components.settings.Settings.c7ad095d96', 'Loading settings...')}
      </div>
    </div>
  )
}

export function renderSettingsPage(
  context: SettingsRenderContext,
  t: Translate = translate
): React.JSX.Element {
  const { model, interactions, navigation, actions, view } = context
  const hasSection = (id: string): boolean =>
    navigation.navSections.some((section) => section.id === id)
  return (
    <div
      ref={interactions.setSettingsRootNode}
      className="settings-view-shell flex min-h-0 flex-1 overflow-hidden bg-background"
    >
      <SettingsSidebar
        settings={model.settings}
        activeSectionId={model.activeSectionId}
        generalGroups={view.generalNavGroups}
        repoSections={view.repoNavSections}
        hasRepos={model.repos.length > 0}
        searchInputRef={interactions.searchInputRef}
        // Deep-linked panes/modals own focus; plain entry focuses search.
        searchAutoFocus={model.settingsNavigationTarget == null}
        onBack={interactions.closeSettingsPageWithPromptGuard}
        onSelectSection={actions.scrollToSection}
      />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <SettingsHeader
          title={
            navigation.navSections.find((section) => section.id === model.activeSectionId)?.title ??
            t('settings.breadcrumb.settings', 'Settings')
          }
          subPageTitle={
            model.activeSectionId === 'general' &&
            !model.settingsSearchQuery.trim() &&
            model.generalSubPage
              ? getGeneralSubPageTitle(model.generalSubPage, t)
              : undefined
          }
          onGeneral={() => void actions.scrollToSection('general')}
          onClose={interactions.closeSettingsPageWithPromptGuard}
          hostPicker={
            SHOW_REMOTE_SERVER_UI &&
            !model.isWebClient &&
            shouldShowSettingsHostScopePicker(
              model.settingsHostScope,
              model.runtimeEnvironments
            ) ? (
              <SettingsHostScopePicker
                scope={model.settingsHostScope}
                environments={model.runtimeEnvironments}
                onChoose={model.setSettingsHostChoice}
              />
            ) : null
          }
        />
        <div
          ref={interactions.setContentScrollNode}
          className={cn(
            'min-h-0 flex-1',
            // Why a stable gutter: pages that start or stop scrolling must not shift sideways.
            view.isFocusedShortcutsPane
              ? 'overflow-hidden'
              : 'overflow-y-auto scrollbar-sleek [scrollbar-gutter:stable]'
          )}
        >
          <div
            className={cn(
              'mx-auto flex w-full flex-col gap-5 px-4 pt-5 sm:px-8',
              view.isFocusedShortcutsPane ? 'h-full pb-6' : 'pb-24',
              view.isFocusedSetupGuidePane || view.isWidePluginsPane ? 'max-w-6xl' : 'max-w-[744px]'
            )}
          >
            {navigation.visibleNavSections.length === 0 ? (
              <div className="flex min-h-[24rem] items-center justify-center rounded-2xl border border-dashed border-border/60 bg-card/30 text-sm text-muted-foreground">
                {t(
                  'auto.components.settings.Settings.noSettingsFoundForQuery',
                  'No settings found for "{{value0}}"',
                  { value0: model.settingsSearchQuery.trim() }
                )}
              </div>
            ) : (
              <SettingsContentScrollElementProvider value={interactions.contentScrollElement}>
                <ActiveSettingsSectionProvider value={model.activeSectionId}>
                  <SettingsTargetHighlightProvider
                    value={model.highlightedSettingsTarget?.id ?? null}
                  >
                    {/* RA: mount only retained terminal-orchestration settings. */}
                    {renderAgentsSettingsSection(context, t)}
                    {renderOrchestrationSettingsSection(context, t)}
                    {renderGeneralSettingsSection(context, t)}
                    {renderTerminalSettingsSection(context, t)}
                    {/* RA: retain embedded browser preferences. */}
                    {renderBrowserSettingsSection(context, t)}
                    {hasSection('quick-commands')
                      ? renderQuickCommandsSettingsSection(context, t)
                      : null}
                    {renderAppearanceSettingsSection(context, t)}
                    {renderShortcutsSettingsSection(context, t)}
                    {hasSection('servers') ? renderServersSettingsSection(context, t) : null}
                    {hasSection('ssh') ? renderSshSettingsSection(context, t) : null}
                    {renderProjectSettingsSections(context, t)}
                  </SettingsTargetHighlightProvider>
                </ActiveSettingsSectionProvider>
              </SettingsContentScrollElementProvider>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
