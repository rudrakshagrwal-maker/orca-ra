import { SHOW_KEEP_AWAKE } from '@/app-shell/fork-surface-visibility'
import React from 'react'
import { useTranslation } from 'react-i18next'
import { ScrollToCurrentWorkspaceToolbarButton } from './worktree-list/navigation/ScrollToCurrentWorkspaceToolbarButton'
import { SidebarSettingsHelpMenu } from './SidebarSettingsHelpMenu'
import { SidebarComputerAwakeMenu } from './SidebarComputerAwakeMenu'

// RA: no Workspace board button; the fork keeps the sidebar to projects and terminals.
const SidebarToolbar = React.memo(function SidebarToolbar() {
  // Subscribe across this memo boundary so asynchronously applied locale changes relabel the toolbar and its children.
  useTranslation()
  return (
    <div className="mt-auto shrink-0">
      <div className="ra-footer">
        <div className="flex min-w-0 items-center gap-1">
          <SidebarSettingsHelpMenu />
          {SHOW_KEEP_AWAKE ? (
            <SidebarComputerAwakeMenu />
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          <ScrollToCurrentWorkspaceToolbarButton />
        </div>
      </div>
    </div>
  )
})

export default SidebarToolbar
