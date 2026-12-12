import { Suspense } from 'react'
import { Monitor } from 'lucide-react'
import { toast } from 'sonner'
import { SHOW_KEEP_AWAKE } from '@/app-shell/fork-surface-visibility'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useAppStore } from '@/store'
import { parseExecutionHostId } from '../../../../shared/execution-host'
import { unwrapRuntimeRpcResult } from '@/runtime/rpc/calls/runtime-rpc-result'
import { SidebarSettingsHelpMenu } from './SidebarSettingsHelpMenu'
import { SidebarComputerAwakeMenu } from './SidebarComputerAwakeMenu'
import type { AddRemoteHostMode } from './host-admission/ssh/AddRemoteHostDialog'
import {
  sidebarHostDisplayLabel,
  type SidebarHostOption
} from './worktree-list/controls/sidebar-host-options'

const AddRemoteHostDialog = lazyWithRetry(() =>
  import('./host-admission/ssh/AddRemoteHostDialog').then(({ AddRemoteHostDialog: Component }) => ({
    default: Component
  }))
)

export function sidebarMachineName(host: SidebarHostOption): string {
  return host.kind === 'local' ? 'This laptop' : sidebarHostDisplayLabel(host)
}

export async function pairSidebarMachine(
  host: SidebarHostOption,
  add: (mode: AddRemoteHostMode) => void
): Promise<void> {
  const parsed = parseExecutionHostId(host.id)
  try {
    if (parsed?.kind === 'ssh' && host.presence === 'configured') {
      await window.api.ssh.connect({ targetId: parsed.targetId })
    } else if (parsed?.kind === 'runtime') {
      unwrapRuntimeRpcResult(
        await window.api.runtimeEnvironments.connect({
          selector: parsed.environmentId,
          timeoutMs: 45_000
        })
      )
      await useAppStore.getState().readRuntimeHostStatusSnapshots()
    } else {
      add(parsed?.kind === 'ssh' ? 'ssh' : 'server')
    }
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Could not connect to machine')
  }
}

export default function SidebarToolbar({
  hostDialog,
  onHostDialogChange
}: {
  hostDialog: AddRemoteHostMode | null
  onHostDialogChange: (mode: AddRemoteHostMode | null) => void
}): React.JSX.Element {
  return (
    <div className="ra-sidebar-footer">
      <div className="ra-side-foot">
        <SidebarSettingsHelpMenu showLabel />
        {SHOW_KEEP_AWAKE ? <SidebarComputerAwakeMenu /> : null}
        <button
          type="button"
          className="ra-machine-button"
          aria-label="Machines"
          title="Machines"
          onClick={() => {
            const state = useAppStore.getState()
            state.openSettingsTarget({ pane: 'servers', repoId: null })
            state.openSettingsPage()
          }}
        >
          <Monitor size={15} />
        </button>
      </div>
      {hostDialog ? (
        <Suspense fallback={null}>
          <AddRemoteHostDialog mode={hostDialog} onOpenChange={onHostDialogChange} />
        </Suspense>
      ) : null}
    </div>
  )
}
