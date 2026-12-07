import { useRef, useState } from 'react'
import { Command, Eye, Plus } from 'lucide-react'
import { useAppStore } from '@/store'
import { useOptionalShortcutLabel, useShortcutKeyDetails } from '@/hooks/useShortcutLabel'
import { ShortcutKeyCombo } from '@/components/ShortcutKeyCombo'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { hasCustomTitleBar } from '@/app-shell/app-window-chrome'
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

export function SidebarAgentToolbar({
  statusOpen,
  attentionCount,
  hasAttention,
  group,
  onGroupChange,
  onToggleStatus,
  onOldestRequest,
  onSearch,
  onFocusSearch
}: {
  statusOpen: boolean
  attentionCount: number
  hasAttention: boolean
  group: (typeof GROUPS)[number]
  onGroupChange: (group: (typeof GROUPS)[number]) => void
  onToggleStatus: () => void
  onOldestRequest: () => void
  onSearch: () => void
  onFocusSearch: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [sidebarMenuOpen, setSidebarMenuOpen] = useState(false)
  const focusSearchAfterMenu = useRef(false)
  const launchShortcut = useOptionalShortcutLabel('app.newAgentBar')
  const paletteShortcut = useOptionalShortcutLabel('app.commandPalette')
  const activityShortcut = useShortcutKeyDetails('app.toggleSidebarActivity')
  return (
    <div className="ra-side-head">
      <DropdownMenu modal={false} open={sidebarMenuOpen} onOpenChange={setSidebarMenuOpen}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="ra-side-icon"
                aria-label={
                  attentionCount ? `Show activity, ${attentionCount} need you` : 'Show activity'
                }
                aria-pressed={statusOpen}
                onClick={onToggleStatus}
                onPointerDown={(event) => {
                  if (event.button === 0 && !event.ctrlKey) {
                    event.preventDefault()
                    event.currentTarget.focus()
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onToggleStatus()
                  } else if (
                    (event.shiftKey && event.key === 'F10') ||
                    event.key === 'ContextMenu'
                  ) {
                    event.preventDefault()
                    setSidebarMenuOpen(true)
                  }
                }}
                onContextMenu={(event) => {
                  event.preventDefault()
                  setSidebarMenuOpen(true)
                }}
              >
                <Eye size={16} />
                {hasAttention ? <span className="ra-needs-dot" aria-hidden="true" /> : null}
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={4}>
            Show activity
            <ShortcutKeyCombo {...activityShortcut} />
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={(event) => {
            if (focusSearchAfterMenu.current) {
              event.preventDefault()
              focusSearchAfterMenu.current = false
              onFocusSearch()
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
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Workspace options</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-72">
              <WorkspaceOptionsMenuItems projectCards />
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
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
      <button
        type="button"
        className="ra-side-icon"
        aria-label={t('ra.palette.title', 'Command palette')}
        title={paletteShortcut ? `Command palette (${paletteShortcut})` : 'Command palette'}
        onClick={() => useAppStore.getState().openModal('command-palette')}
      >
        <Command size={15} />
      </button>
      <button
        type="button"
        className="ra-side-icon"
        aria-label="New agent"
        title={launchShortcut ? `New agent (${launchShortcut})` : 'New agent'}
        onClick={() => window.dispatchEvent(new Event('ra:open-new-agent'))}
      >
        <Plus size={16} />
      </button>
    </div>
  )
}
