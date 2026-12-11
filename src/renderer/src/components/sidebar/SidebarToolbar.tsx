import { SHOW_KEEP_AWAKE } from '@/app-shell/fork-surface-visibility'
import { SidebarSettingsHelpMenu } from './SidebarSettingsHelpMenu'
import { SidebarComputerAwakeMenu } from './SidebarComputerAwakeMenu'
import {
  sidebarHostDisplayLabel,
  type SidebarHostOption
} from './worktree-list/controls/sidebar-host-options'

export function sidebarMachineName(host: SidebarHostOption): string {
  return host.kind === 'local' ? 'This laptop' : sidebarHostDisplayLabel(host)
}

export default function SidebarToolbar(): React.JSX.Element {
  return (
    <div className="ra-sidebar-footer">
      <div className="ra-side-foot">
        <SidebarSettingsHelpMenu showLabel />
        {SHOW_KEEP_AWAKE ? <SidebarComputerAwakeMenu /> : null}
      </div>
    </div>
  )
}
