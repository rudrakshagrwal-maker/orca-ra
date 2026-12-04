import { Suspense, useEffect, useState } from 'react'
import { Monitor, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { SHOW_KEEP_AWAKE } from '@/app-shell/fork-surface-visibility'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useAppStore } from '@/store'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { LOCAL_EXECUTION_HOST_ID, parseExecutionHostId } from '../../../../shared/execution-host'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { unwrapRuntimeRpcResult } from '@/runtime/rpc/calls/runtime-rpc-result'
import { SidebarAgentUsage } from './SidebarAgentUsage'
import { SidebarComputerAwakeMenu } from './SidebarComputerAwakeMenu'
import type { AddRemoteHostMode } from './host-admission/ssh/AddRemoteHostDialog'
import {
  getSidebarHostHealthLabel,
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
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="ra-machine-button"
            aria-label={memoryLabel ? `Machines, ${memoryLabel} free on this laptop` : 'Machines'}
            title={memoryLabel ? `${memoryLabel} free on this laptop` : 'Machines'}
          >
            <Monitor size={13} />
            {memoryLabel ? <span className="text-[var(--ra-muted)]">{memoryLabel}</span> : null}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" sideOffset={8} className="ra-machine-menu">
          <DropdownMenuLabel>Machines</DropdownMenuLabel>
          {hosts.map((host) => (
            <div className="ra-machine-menu-row" key={host.id}>
              <i
                data-online={host.health === 'available' || host.health === 'local' || undefined}
              />
              <span>{sidebarMachineName(host)}</span>
              <span>
                {host.health === 'available' || host.health === 'local'
                  ? 'Online'
                  : getSidebarHostHealthLabel(
                      host.health,
                      host.blockedReason,
                      undefined,
                      host.vmState
                    )}
              </span>
            </div>
          ))}
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Plus size={13} />
              Add a machine
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="ra-machine-menu">
              <DropdownMenuItem onSelect={() => onHostDialogChange('ssh')}>
                SSH or Tailscale
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onHostDialogChange('server')}>
                Pairing URL
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>
      <SidebarAgentUsage />
      <span className="flex-1" />
      {SHOW_KEEP_AWAKE ? <SidebarComputerAwakeMenu /> : null}
      {hostDialog ? (
        <Suspense fallback={null}>
          <AddRemoteHostDialog mode={hostDialog} onOpenChange={onHostDialogChange} />
        </Suspense>
      ) : null}
    </div>
  )
}
