import { Suspense, useEffect, useState } from 'react'
import { ListFilter, Server } from 'lucide-react'
import { toast } from 'sonner'
import { SHOW_KEEP_AWAKE } from '@/app-shell/fork-surface-visibility'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useAppStore } from '@/store'
import {
  ALL_EXECUTION_HOSTS_SCOPE,
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId
} from '../../../../shared/execution-host'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { unwrapRuntimeRpcResult } from '@/runtime/rpc/calls/runtime-rpc-result'
import { SidebarSettingsHelpMenu } from './SidebarSettingsHelpMenu'
import { SidebarAgentUsage } from './SidebarAgentUsage'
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
  const hostScope = useAppStore((s) => s.workspaceHostScope)
  const setHostScope = useAppStore((s) => s.setWorkspaceHostScope)
  const visibleHostIds = useAppStore((s) => s.visibleWorkspaceHostIds)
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
    <div className="ra-side-foot">
      <SidebarSettingsHelpMenu memoryLabel={memoryLabel} usage={<SidebarAgentUsage />} />
      {SHOW_KEEP_AWAKE ? <SidebarComputerAwakeMenu /> : null}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="ra-machine-button"
            aria-label="Filter hosts"
            title="Filter hosts"
          >
            <ListFilter size={15} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="end">
          <DropdownMenuRadioGroup
            value={hostScope === ALL_EXECUTION_HOSTS_SCOPE && visibleHostIds ? '' : hostScope}
            onValueChange={(value) =>
              setHostScope(
                value === LOCAL_EXECUTION_HOST_ID
                  ? LOCAL_EXECUTION_HOST_ID
                  : ALL_EXECUTION_HOSTS_SCOPE
              )
            }
          >
            <DropdownMenuRadioItem value={ALL_EXECUTION_HOSTS_SCOPE}>
              All hosts
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value={LOCAL_EXECUTION_HOST_ID}>
              This laptop
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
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
        <Server size={15} />
      </button>
      {hostDialog ? (
        <Suspense fallback={null}>
          <AddRemoteHostDialog mode={hostDialog} onOpenChange={onHostDialogChange} />
        </Suspense>
      ) : null}
    </div>
  )
}
