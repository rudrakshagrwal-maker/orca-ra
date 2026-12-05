import { Laptop, Server } from 'lucide-react'
import { useAppStore } from '@/store'
import { useSidebarHostScopeOptions } from '@/components/sidebar/worktree-list/controls/use-sidebar-host-scope-options'
import { sidebarHostDisplayLabel } from '@/components/sidebar/worktree-list/controls/sidebar-host-options'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host'

export function WorkspaceMachineChip(): React.JSX.Element {
  const hostId = useAppStore(
    (s) =>
      s.activeWorkspaceExecutionHostId ??
      (s.activeWorktreeId ? s.getKnownWorktreeById(s.activeWorktreeId)?.hostId : null) ??
      LOCAL_EXECUTION_HOST_ID
  )
  const { hostOptions } = useSidebarHostScopeOptions()
  const host = hostOptions.find(
    (option) => option.id === hostId || option.aliasHostIds?.includes(hostId)
  )
  const local = hostId === LOCAL_EXECUTION_HOST_ID
  const Icon = local ? Laptop : Server
  const name = host ? sidebarHostDisplayLabel(host) : local ? 'This laptop' : 'Unknown machine'
  const subtitle =
    local && name !== 'This laptop' ? 'This laptop' : local ? 'Local' : 'Remote machine'

  return (
    <div className="ra-machine-chip" title={name}>
      <Icon size={15} aria-hidden="true" />
      <span className="ra-machine-chip-copy">
        <span>{name}</span>
        <small>{subtitle}</small>
      </span>
    </div>
  )
}
