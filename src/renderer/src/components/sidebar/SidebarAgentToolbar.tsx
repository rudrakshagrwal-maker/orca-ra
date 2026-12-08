import { useRef, useState } from 'react'
import { Eye, FolderTree, MoreHorizontal, Plus, Search } from 'lucide-react'
import { SHOW_SIDEBAR_FILES } from '@/app-shell/fork-surface-visibility'
import { useAppStore } from '@/store'
import { useShortcutKeyDetails } from '@/hooks/useShortcutLabel'
import { ShortcutKeyCombo } from '@/components/ShortcutKeyCombo'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { hasCustomTitleBar } from '@/app-shell/app-window-chrome'
import { toggleWorkspaceTabsLayout } from '@/app-shell/chrome/workspace-tabs-chrome'
import { requestScrollToCurrentWorkspaceReveal } from '@/lib/workspace/navigation/scroll-to-current-workspace-status'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { WorkspaceOptionsMenuItems } from './worktree-list/controls/workspace-options-menu-items'
import { SIDEBAR_AGENT_GROUPS as GROUPS } from './SidebarAgentGroups'
import { SidebarSettingsHelpMenu } from './SidebarSettingsHelpMenu'

export function SidebarAgentToolbar({
  statusOpen,
  gearInToolbar,
  attentionCount,
  hasAttention,
  group,
  activityGrouping,
  onActivityGroupingChange,
  onGroupChange,
  onToggleStatus,
  onOldestRequest,
  onSearch,
  onFocusSearch
}: {
  statusOpen: boolean
  gearInToolbar: boolean
  attentionCount: number
  hasAttention: boolean
  group: (typeof GROUPS)[number]
  activityGrouping: 'session' | 'priority'
  onActivityGroupingChange: (grouping: 'session' | 'priority') => void
  onGroupChange: (group: (typeof GROUPS)[number]) => void
  onToggleStatus: () => void
  onOldestRequest: () => void
  onSearch: () => void
  onFocusSearch: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [sidebarMenuOpen, setSidebarMenuOpen] = useState(false)
  const activityButton = useRef<HTMLButtonElement>(null)
  const focusSearchAfterMenu = useRef(false)
  const launchShortcut = useShortcutKeyDetails('app.newAgentBar')
  const paletteShortcut = useShortcutKeyDetails('app.commandPalette')
  const tabsLayoutShortcut = useShortcutKeyDetails('app.toggleWorkspaceTabsLayout')
  const activityShortcut = useShortcutKeyDetails('app.toggleSidebarActivity')
  const filesShortcut = useShortcutKeyDetails('sidebar.explorer.toggle')
  return (
    <div className="ra-side-head">
      <DropdownMenu modal={false} open={sidebarMenuOpen} onOpenChange={setSidebarMenuOpen}>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              ref={activityButton}
              type="button"
              className="ra-side-icon"
              aria-label={
                attentionCount ? `Show activity, ${attentionCount} need you` : 'Show activity'
              }
              aria-pressed={statusOpen}
              aria-haspopup="menu"
              onClick={onToggleStatus}
              onKeyDown={(event) => {
                if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
                  event.preventDefault()
                  setSidebarMenuOpen(true)
                }
              }}
              onContextMenu={(event) => {
                event.preventDefault()
                setSidebarMenuOpen(true)
              }}
            >
              <Eye />
              {hasAttention ? <span className="ra-needs-dot" aria-hidden="true" /> : null}
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={4}>
            Show activity
            <ShortcutKeyCombo {...activityShortcut} />
          </TooltipContent>
        </Tooltip>
        {gearInToolbar ? (
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="ra-side-icon ra-toolbar-more"
              aria-label="More actions"
              title="More actions"
            >
              <MoreHorizontal />
            </button>
          </DropdownMenuTrigger>
        ) : (
          <DropdownMenuTrigger asChild>
            <span className="pointer-events-none absolute right-0" aria-hidden="true" />
          </DropdownMenuTrigger>
        )}
        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={(event) => {
            if (focusSearchAfterMenu.current) {
              event.preventDefault()
              focusSearchAfterMenu.current = false
              onFocusSearch()
            } else if (!gearInToolbar) {
              event.preventDefault()
              activityButton.current?.focus()
            }
          }}
        >
          <DropdownMenuItem
            onSelect={() => {
              focusSearchAfterMenu.current = true
              onSearch()
            }}
          >
            Search agents
          </DropdownMenuItem>
          {attentionCount ? (
            <DropdownMenuItem onSelect={onOldestRequest}>Go to oldest request</DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            onSelect={() => requestAnimationFrame(requestScrollToCurrentWorkspaceReveal)}
          >
            Reveal active workspace
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => useAppStore.getState().openModal('add-repo')}>
            Add project
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => window.dispatchEvent(new Event('ra:open-new-agent'))}>
            New agent
            <ShortcutKeyCombo {...launchShortcut} className="ml-auto" />
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={toggleWorkspaceTabsLayout}>
            Toggle tabs layout
            <ShortcutKeyCombo {...tabsLayoutShortcut} className="ml-auto" />
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Group sessions by</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup
                value={group}
                onValueChange={(value) => onGroupChange(value as typeof group)}
              >
                {GROUPS.map((name) => (
                  <DropdownMenuRadioItem key={name} value={name}>
                    {name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {statusOpen ? (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Group activity by</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup
                  value={activityGrouping}
                  onValueChange={(value) => {
                    if (value === 'session' || value === 'priority') {
                      onActivityGroupingChange(value)
                    }
                  }}
                >
                  <DropdownMenuRadioItem value="session">Session</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="priority">Priority</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ) : null}
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Workspace options</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-72">
              <WorkspaceOptionsMenuItems projectCards />
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          {gearInToolbar ? <SidebarSettingsHelpMenu asSubmenu /> : null}
          <DropdownMenuItem
            onSelect={() => window.dispatchEvent(new Event('orca:refresh-git-summary'))}
          >
            Refresh git status
          </DropdownMenuItem>
          {hasCustomTitleBar ? (
            <DropdownMenuItem onSelect={() => window.api.ui.popupMenu()}>
              Application menu
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {SHOW_SIDEBAR_FILES ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="ra-side-icon"
              aria-label="Files"
              onClick={() => useAppStore.getState().showRightSidebarFiles()}
            >
              <FolderTree />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={4}>
            Files <ShortcutKeyCombo {...filesShortcut} />
          </TooltipContent>
        </Tooltip>
      ) : null}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className="ra-side-icon"
            aria-label={t('ra.palette.title', 'Command palette')}
            onClick={() => useAppStore.getState().openModal('command-palette')}
          >
            <Search />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={4}>
          Command palette <ShortcutKeyCombo {...paletteShortcut} />
        </TooltipContent>
      </Tooltip>
      <DropdownMenu modal={false}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button type="button" className="ra-side-icon ra-launch-fallback" aria-label="Create">
                <Plus />
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={4}>
            Create
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => window.dispatchEvent(new Event('ra:open-new-agent'))}>
            New agent
            <ShortcutKeyCombo {...launchShortcut} className="ml-auto" />
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => useAppStore.getState().openModal('add-repo')}>
            Add project
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
