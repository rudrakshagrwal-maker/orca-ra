import { SHOW_REMOTE_SERVER_UI, SHOW_HOST_MANAGEMENT } from '@/app-shell/fork-surface-visibility'
import { useState } from 'react'
import { AddRepoHostSelector } from './AddRepoHostSelector'
import type { useAddRepoHostSelection } from './use-add-repo-host-selection'
import {
  AddRemoteHostDialog,
  type AddRemoteHostMode
} from '../../host-admission/ssh/AddRemoteHostDialog'
import {
  openWslHostsExperimentalSetting,
  useWslHostsAcceptNewWork,
  useWslHostsPaused
} from '../../use-wsl-hosts-enabled'
import { getWslHostsPausedShortLabel } from '../../wsl-host-row-status'
import { useTranslate } from '../../../../i18n/use-translate'

export function AddRepoHostSelectorSlot({
  hostSelection
}: {
  hostSelection: ReturnType<typeof useAddRepoHostSelection>
}) {
  const t = useTranslate()
  const [addRemoteHostMode, setAddRemoteHostMode] = useState<AddRemoteHostMode | null>(null)
  const wslHostsAcceptNewWork = useWslHostsAcceptNewWork()
  const wslHostsPaused = useWslHostsPaused()

  return (
    <>
      <AddRepoHostSelector
        hosts={hostSelection.hostOptions}
        selectedHostId={hostSelection.displayedHostId}
        open={hostSelection.hostSelectorOpen}
        onOpenChange={hostSelection.setHostSelectorOpen}
        onSelectHost={(hostId) => void hostSelection.handleSelectAddProjectHost(hostId)}
        onConnectHost={(hostId) => void hostSelection.handleConnectAddProjectHost(hostId)}
        onAddSshHost={SHOW_HOST_MANAGEMENT ? () => setAddRemoteHostMode('ssh') : undefined}
        onAddRemoteServer={SHOW_REMOTE_SERVER_UI ? () => setAddRemoteHostMode('server') : undefined}
        onAddWslHost={SHOW_HOST_MANAGEMENT && wslHostsAcceptNewWork ? () => setAddRemoteHostMode('wsl') : undefined}
        wslHostsPausedNote={SHOW_HOST_MANAGEMENT && wslHostsPaused ? getWslHostsPausedShortLabel(t) : undefined}
        onOpenWslHostsSetting={SHOW_HOST_MANAGEMENT ? openWslHostsExperimentalSetting : undefined}
      />
      <AddRemoteHostDialog mode={addRemoteHostMode} onOpenChange={setAddRemoteHostMode} />
    </>
  )
}
