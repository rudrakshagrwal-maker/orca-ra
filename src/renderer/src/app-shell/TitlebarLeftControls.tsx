import type { RefCallback } from 'react'
import { MoreHorizontal, PanelLeft, RefreshCw } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { useShortcutLabel } from '../hooks/useShortcutLabel'
import { useAppStore } from '../store/index'
import { hasCustomTitleBar, hasMacTrafficLights } from './app-window-chrome'
import type { AppChromeLayout } from './use-app-chrome-layout'

/** Reuse left chrome across full-width and sidebar-width headers so controls/popovers stay consistent. */
export function TitlebarLeftControls({
  layout,
  sidebarActionsRef
}: {
  layout: AppChromeLayout
  sidebarActionsRef: RefCallback<HTMLDivElement>
}): React.JSX.Element {
  const t = useTranslate()
  const sidebarOwnsChrome = layout.sidebarOpen && layout.leftTitlebarChromeLayout.shouldMount
  const toggleSidebar = useAppStore((s) => s.toggleSidebar)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const leftSidebarShortcutLabel = useShortcutLabel('sidebar.left.toggle')

  return (
    // Measure the whole row for tab-strip spacing. w-max prevents the collapsed w-0 wrapper shrinking Windows text to one glyph.
    <div
      ref={layout.titlebarLeftControlsRef}
      className={`flex h-full shrink-0 items-center${
        layout.leftTitlebarChromeLayout.isFloating ? ' w-max' : ' w-full'
      }`}
    >
      <div className="flex h-full items-center">
        {hasMacTrafficLights && !layout.isFullScreen ? (
          <div className="titlebar-traffic-light-pad" />
        ) : hasCustomTitleBar && !sidebarOwnsChrome ? (
          /* RA 2 Dec: no logo in the titlebar; application-menu access only. */
          <Tooltip>
              <TooltipTrigger asChild>
                <button
                  // RA 3 Dec: clear of the glass panel's 16px corner.
                  className="titlebar-icon-button ml-2.5"
                  aria-label={t('auto.App.8b0b8eb54f', 'Application menu')}
                  onClick={() => window.api.ui.popupMenu()}
                >
                  <MoreHorizontal size={14} />
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>
                {t('auto.App.8b0b8eb54f', 'Application menu')}
              </TooltipContent>
          </Tooltip>
        ) : (
          <div className="pl-2" />
        )}
        {layout.showSidebar && !hasCustomTitleBar && layout.showTitlebarAppName && (
          <ContextMenu>
            <ContextMenuTrigger asChild>
              <div className="titlebar-app-name" aria-label={t('auto.App.5096cbbc86', 'Orca')}>
                <span className="titlebar-app-name-main">{t('auto.App.5096cbbc86', 'Orca')}</span>
              </div>
            </ContextMenuTrigger>
            <ContextMenuContent>
              <ContextMenuItem
                onSelect={() => {
                  void updateSettings({ showTitlebarAppName: false })
                }}
              >
                {t('auto.App.e81217c1b7', 'Hide App Name')}
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        )}
        {!sidebarOwnsChrome && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                className="titlebar-icon-button"
                aria-label="Refresh git status"
                onClick={() => window.dispatchEvent(new Event('orca:refresh-git-summary'))}
              >
                <RefreshCw size={14} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              Refresh git status
            </TooltipContent>
          </Tooltip>
        )}
        {layout.showSidebar && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                className="sidebar-toggle"
                onClick={toggleSidebar}
                aria-label={t('auto.App.e4b9e7dff7', 'Toggle sidebar')}
              >
                <PanelLeft size={16} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              {t('auto.App.ce37cf5279', 'Toggle sidebar ({{value0}})', {
                value0: leftSidebarShortcutLabel
              })}
            </TooltipContent>
          </Tooltip>
        )}
      </div>
      {sidebarOwnsChrome && <div ref={sidebarActionsRef} className="ml-auto min-w-0" />}
    </div>
  )
}
