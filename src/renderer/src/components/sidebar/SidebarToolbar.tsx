import { Suspense, useEffect, useState } from 'react'
import { Monitor } from 'lucide-react'
import { toast } from 'sonner'
import { SHOW_KEEP_AWAKE } from '@/app-shell/fork-surface-visibility'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useAppStore } from '@/store'
import { LOCAL_EXECUTION_HOST_ID, parseExecutionHostId } from '../../../../shared/execution-host'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { unwrapRuntimeRpcResult } from '@/runtime/rpc/calls/runtime-rpc-result'
import { SidebarSettingsHelpMenu } from './SidebarSettingsHelpMenu'
import { SidebarAgentUsage, SidebarAgentUsageRows } from './SidebarAgentUsage'
import { useSidebarAgentUsage } from './use-sidebar-agent-usage'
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
  hosts,
  hostDialog,
  onHostDialogChange
}: {
  hosts: SidebarHostOption[]
  hostDialog: AddRemoteHostMode | null
  onHostDialogChange: (mode: AddRemoteHostMode | null) => void
}): React.JSX.Element {
  const [freeMemory, setFreeMemory] = useState<number | null>(null)
  const usage = useSidebarAgentUsage()
  const hasLocalHost = hosts.some((host) => host.id === LOCAL_EXECUTION_HOST_ID)
  useEffect(() => {
    const read = window.api?.ui?.localFreeMemory
    if (!hasLocalHost || !read) {
      return undefined
    }
    let stopped = false
    let pending = false
    const stop = installWindowVisibilityInterval({
      intervalMs: 15_000,
      run: () => {
        if (pending) {
          return
        }
        pending = true
        void read(LOCAL_EXECUTION_HOST_ID)
          .then((bytes) => {
            if (!stopped) {
              setFreeMemory(bytes)
            }
          })
          .catch(() => {
            if (!stopped) {
              setFreeMemory(null)
            }
          })
          .finally(() => {
            pending = false
          })
      }
    })
    return () => {
      stopped = true
      stop()
    }
  }, [hasLocalHost])
  const memoryLabel =
    hasLocalHost && freeMemory !== null ? `${(freeMemory / 1024 ** 3).toFixed(1)}G` : null

  return (
    <div className="ra-sidebar-footer">
      <div className="ra-side-foot">
        <SidebarSettingsHelpMenu
          memoryLabel={memoryLabel}
          usage={<SidebarAgentUsageRows usage={usage} />}
        />
        <SidebarAgentUsage usage={usage} memoryLabel={memoryLabel} />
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
      <SidebarAgentUsageRows usage={usage} />
      {hostDialog ? (
        <Suspense fallback={null}>
          <AddRemoteHostDialog mode={hostDialog} onOpenChange={onHostDialogChange} />
        </Suspense>
      ) : null}
    </div>
  )
}
