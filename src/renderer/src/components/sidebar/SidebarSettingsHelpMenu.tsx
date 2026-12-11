import type { ReactNode } from 'react'
import React, { useState } from 'react'
import { Keyboard, RotateCw, Settings } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '@/store/index'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useShortcutKeyDetails } from '@/hooks/useShortcutLabel'
import { ShortcutKeyCombo } from '@/components/ShortcutKeyCombo'
import { useTranslate } from '@/i18n/use-translate'

export function SidebarSettingsHelpMenu({
  usage,
  memoryLabel,
  showLabel = false,
  asSubmenu = false
}: {
  usage?: ReactNode
  memoryLabel?: string | null
  showLabel?: boolean
  asSubmenu?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const openSettingsPage = useAppStore((s) => s.openSettingsPage)
  const openSettingsTarget = useAppStore((s) => s.openSettingsTarget)

  const settingsShortcut = useShortcutKeyDetails('app.settings')
  const [menuOpen, setMenuOpen] = useState(false)
  const [isRestartingOrca, setIsRestartingOrca] = useState(false)
  const mountedRef = useMountedRef()

  const handleMenuOpenChange = (open: boolean): void => {
    setMenuOpen(open)
  }

  const handleRestartOrca = (): void => {
    if (isRestartingOrca) {
      return
    }
    setIsRestartingOrca(true)
    toast.info(t('auto.components.sidebar.SidebarSettingsHelpMenu.5161eef55d', 'Restarting Orca…'))
    void window.api.app.restart().catch((error) => {
      if (mountedRef.current) {
        setIsRestartingOrca(false)
        toast.error(
          t('auto.components.sidebar.SidebarSettingsHelpMenu.4e8f5710d3', "Couldn't restart Orca."),
          {
            description: error instanceof Error ? error.message : undefined
          }
        )
      }
    })
  }

  const openShortcutsSettings = (): void => {
    openSettingsTarget({ pane: 'shortcuts', repoId: null })
    openSettingsPage()
  }

  const items = (
    <>
      <DropdownMenuItem onSelect={openSettingsPage}>
        <Settings className="size-3.5" />
        Settings
        {settingsShortcut.keys.length > 0 ? (
          <ShortcutKeyCombo
            keys={settingsShortcut.keys}
            doubleTap={settingsShortcut.doubleTap}
            className="ml-auto"
          />
        ) : null}
      </DropdownMenuItem>
      {usage || memoryLabel ? (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Usage</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="min-w-52 p-2">
            {memoryLabel ? (
              <div className="px-1 pb-2 text-xs text-muted-foreground">
                {memoryLabel} free on this laptop
              </div>
            ) : null}
            {usage}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      ) : null}
      <DropdownMenuItem onSelect={openShortcutsSettings}>
        <Keyboard className="size-3.5" />
        {t('auto.components.sidebar.SidebarSettingsHelpMenu.e565171a7c', 'Keyboard Shortcuts')}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      {/* RA: no update-check entry. */}
      <DropdownMenuItem onSelect={handleRestartOrca} disabled={isRestartingOrca}>
        <RotateCw className="size-3.5" />
        {t('auto.components.sidebar.SidebarSettingsHelpMenu.ad3d3ed7f1', 'Restart Orca')}
      </DropdownMenuItem>
    </>
  )

  if (asSubmenu) {
    return (
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>Settings and help</DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="w-56">{items}</DropdownMenuSubContent>
      </DropdownMenuSub>
    )
  }

  return (
    <DropdownMenu modal={false} open={menuOpen} onOpenChange={handleMenuOpenChange}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size={showLabel ? 'sm' : 'icon-xs'}
              type="button"
              className="text-muted-foreground"
              aria-label={t(
                'auto.components.sidebar.SidebarSettingsHelpMenu.a428c25998',
                'Settings'
              )}
            >
              <Settings className="size-3.5" />
              {showLabel ? 'Settings' : null}
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          Settings and help
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-56">
        {items}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
