import { RuntimeEnvironmentsPane } from '../runtime-environments/catalog/RuntimeEnvironmentsPane'
import { RuntimeServersHeaderActions } from '../runtime-environments/runtime-servers-header-actions'
import { RuntimeServersPageProvider } from '../runtime-environments/runtime-servers-page-context'
import { SshPane } from '../ssh/SshPane'
import { SshHostsHeaderSlot, SshHostsHeaderSlotProvider } from '../ssh/ssh-hosts-header-slot'
import { SettingsSection } from '../section-layout/SettingsSection'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { SettingsRenderContext } from './settings-render-context'

export function renderServersSettingsSection(
  context: SettingsRenderContext,
  t: Translate = translate
): React.JSX.Element {
  const { model, navigation, view } = context
  const mounted = view.isSectionMounted('servers')
  return (
    <RuntimeServersPageProvider>
      <SettingsSection
        id="servers"
        title={t('auto.components.settings.Settings.022effa46f', 'Remote Orca servers')}
        description={
          model.isWebClient
            ? t(
                'auto.components.settings.Settings.7686cb5c36',
                'Connect this browser to a saved Orca server.'
              )
            : t(
                'auto.components.settings.Settings.remoteServersDescription',
                'Run Orca on another machine and work on it from here.'
              )
        }
        searchEntries={navigation.getSectionSearchEntries('servers')}
        headerAction={
          mounted ? (
            <RuntimeServersHeaderActions />
          ) : undefined
        }
        // Rows/cards already supply surfaces; another frame would nest cards.
        bodyClassName="rounded-none border-0 bg-transparent px-0 py-0 shadow-none"
      >
        {mounted ? (
          <RuntimeEnvironmentsPane
            settings={model.settings}
            setActiveRuntimeEnvironmentPreference={model.setActiveRuntimeEnvironmentPreference}
            canGeneratePairingUrl={!model.isWebClient}
            allowLocalRuntime={!model.isWebClient}
            addServerIntentSignal={model.remoteServerAddIntentSignal}
          />
        ) : null}
      </SettingsSection>
    </RuntimeServersPageProvider>
  )
}

export function renderSshSettingsSection(
  context: SettingsRenderContext,
  t: Translate = translate
): React.JSX.Element | null {
  const { model, navigation, view } = context
  const mounted = view.isSectionMounted('ssh')
  return model.showDesktopOnlySettings ? (
    <SshHostsHeaderSlotProvider>
      <SettingsSection
        id="ssh"
        title={t('auto.components.settings.Settings.045db77e21', 'SSH hosts')}
        description={t(
          'auto.components.settings.Settings.c2ee313198',
          'Use existing machines over SSH for files, terminals, Git, and workspaces.'
        )}
        searchEntries={navigation.getSectionSearchEntries('ssh')}
        headerAction={mounted ? <SshHostsHeaderSlot /> : undefined}
        // Host groups already supply surfaces; another frame would nest cards.
        bodyClassName="rounded-none border-0 bg-transparent px-0 py-0 shadow-none"
      >
        {mounted ? <SshPane addTargetIntentSignal={model.sshHostAddIntentSignal} /> : null}
      </SettingsSection>
    </SshHostsHeaderSlotProvider>
  ) : null
}
