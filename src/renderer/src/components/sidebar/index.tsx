import React, { useEffect, useMemo } from 'react'
import { useAppStore } from '@/store/index'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useSidebarResize } from '@/hooks/useSidebarResize'
import { resolveActiveAgentProject } from './ra-project-rows'
import { keybindingMatchesAction } from '../../../../shared/keybindings'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import { textFieldClaimsActionKey } from '@/lib/keyboard/text-field-shortcut-policy'
import { hasVisibleOverlay } from '@/lib/overlay-interaction/visible-overlay'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import './ra-sidebar.css'

import { setSidebarLiveWidth } from './sidebar-live-width'
import WslMovedProjectsSection from './WslMovedProjectsSection'
import SidebarAgentSection from './SidebarAgentSection'
import { SidebarViews } from './SidebarViews'
import { cn } from '@/lib/class-names'
import { FolderPlus, Loader2 } from 'lucide-react'
import { useSidebarProjectDrop } from './project-admission/drop/useSidebarProjectDrop'

import { resolveLeftSidebarStyleVariables } from '@/app-shell/appearance/left-sidebar-appearance'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { LocalGitToolchainScanBanner } from './LocalGitToolchainScanBanner'
import { SeveredTerminalDaemonBanner } from './SeveredTerminalDaemonBanner'
import { StalledTerminalDaemonBanner } from './StalledTerminalDaemonBanner'
import { StartupWorktreeRefreshStatus } from './StartupWorktreeRefreshStatus'

const WorktreeMetaDialog = lazyWithRetry(
  () => import('./workspace-card/metadata/WorktreeMetaDialog')
)
const RemoveFolderDialog = lazyWithRetry(() => import('./RemoveFolderDialog'))
const SleepTwinWorkspaceDialog = lazyWithRetry(
  () => import('./workspace-actions/sleep/SleepTwinWorkspaceDialog')
)
const WorktreeVisibilityDialog = lazyWithRetry(
  () => import('./workspace-visibility/dialog/WorktreeVisibilityDialog')
)
const OrcaYamlTrustDialog = lazyWithRetry(() => import('./OrcaYamlTrustDialog'))
const ForgetSshWorkspaceDialog = lazyWithRetry(
  () => import('./workspace-actions/deletion/ForgetSshWorkspaceDialog')
)

// RA: board rendering is not part of the terminal/workspace card shell.

const MIN_WIDTH = 208
const MAX_WIDTH = 500
const SIDEBAR_WIDTH_OFFSET = 0
// Why: start on the divider pixel so pointing at the visible seam resizes instead of scrolling the list.
export const WORKTREE_SIDEBAR_RESIZE_HANDLE_CLASS_NAME =
  'peer absolute -right-[9px] top-0 z-20 h-full w-[9px] cursor-col-resize'
// Why: an open drawer covers the outer side of the seam, so keep the inner overlap wide enough to grab.

export const WORKTREE_SIDEBAR_RESIZE_HANDLE_LINE_CLASS_NAME =
  'pointer-events-none absolute -right-px top-0 z-20 h-full w-px bg-transparent transition-colors peer-hover:bg-ring/50 peer-active:bg-ring'

function Sidebar({
  actionsTarget,
  tabsAbove = false,
  gearInToolbar = false
}: {
  actionsTarget?: HTMLDivElement | null
  tabsAbove?: boolean
  gearInToolbar?: boolean
}): React.JSX.Element {
  const sidebarOpen = useAppStore((s) => s.sidebarOpen)
  const sidebarWidth = useAppStore((s) => s.sidebarWidth)
  const setSidebarWidth = useAppStore((s) => s.setSidebarWidth)
  const repos = useAppStore((s) => s.repos)
  const settings = useAppStore((s) => s.settings)
  const appearance = useMemo(() => resolveLeftSidebarStyleVariables(settings), [settings])
  const startupWorktreeRefreshCompleted = useAppStore((s) => s.startupWorktreeRefreshCompleted)

  const fetchAllWorktrees = useAppStore((s) => s.fetchAllWorktrees)
  const activeModal = useAppStore((s) => s.activeModal)

  const { dropOwnerRef, dropHandlers, affordance } = useSidebarProjectDrop()

  useEffect(() => {
    const navigate = (event: KeyboardEvent): void => {
      const state = useAppStore.getState()
      if (
        event.defaultPrevented ||
        event.isComposing ||
        state.activeView !== 'terminal' ||
        state.activeModal !== 'none' ||
        hasVisibleOverlay()
      ) {
        return
      }
      const platform = getShortcutPlatform()
      const direction = keybindingMatchesAction(
        'worktree.navigateUp',
        event,
        platform,
        state.keybindings
      )
        ? 'up'
        : keybindingMatchesAction('worktree.navigateDown', event, platform, state.keybindings)
          ? 'down'
          : null
      if (!direction) {
        return
      }
      const action = direction === 'up' ? 'worktree.navigateUp' : 'worktree.navigateDown'
      if (textFieldClaimsActionKey(event, action)) {
        return
      }
      const target = resolveActiveAgentProject(state, direction)
      if (!target) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) {
        activateAndRevealWorkspace(target.workspaceId, {
          executionHostId: target.executionHostId,
          navigationIntent: 'user-open'
        })
      }
    }
    addAppKeyListener('keydown', navigate)
    return () => removeAppKeyListener('keydown', navigate)
  }, [])

  const repoCount = repos.length
  const previousRepoCountRef = React.useRef(repoCount)
  useEffect(() => {
    const repoCountChanged = previousRepoCountRef.current !== repoCount
    previousRepoCountRef.current = repoCount
    // Why: App owns the initial all-host scan; partial startup catalogs must not trigger broad scans or stale-state purges.
    if (startupWorktreeRefreshCompleted && repoCountChanged && repoCount > 0) {
      void fetchAllWorktrees()
    }
  }, [repoCount, startupWorktreeRefreshCompleted, fetchAllWorktrees])

  // The column clips this full-width sidebar so rows and scroll position survive a toggle.
  const { containerRef, onResizeStart, isResizing } = useSidebarResize<HTMLDivElement>({
    isOpen: true,
    width: sidebarWidth,
    renderedExtraWidth: SIDEBAR_WIDTH_OFFSET,
    minWidth: MIN_WIDTH,
    maxWidth: MAX_WIDTH,
    deltaSign: 1,
    setWidth: setSidebarWidth,
    onDraftWidthChange: setRenderedSidebarLiveWidth
  })

  // A collapsed sidebar takes no drops.
  const sidebarRef = React.useCallback(
    (node: HTMLElement | null) => {
      dropOwnerRef(sidebarOpen && !tabsAbove ? node : null)
    },
    [dropOwnerRef, sidebarOpen, tabsAbove]
  )

  return (
    <TooltipProvider>
      {/* Why: the handle lives outside the clipped sidebar so its outer half isn't cut off. */}
      <div
        ref={containerRef}
        className="relative flex min-h-0 flex-shrink-0 scrollbar-sleek-parent"
      >
        <aside
          ref={sidebarRef}
          className="ra-sidebar relative min-h-0 flex-shrink-0 flex flex-col overflow-hidden"
          style={appearance}
          data-open={sidebarOpen}
          inert={(!sidebarOpen && !tabsAbove) || undefined}
          data-resizing={isResizing || undefined}
          data-text-size={settings?.sidebarTextSize}
          {...dropHandlers}
        >
          <SidebarViews>
            <SidebarAgentSection
              actionsTarget={actionsTarget}
              tabsAbove={tabsAbove}
              gearInToolbar={gearInToolbar}
            >
              <SeveredTerminalDaemonBanner />
              <StalledTerminalDaemonBanner />
              <LocalGitToolchainScanBanner />
              <StartupWorktreeRefreshStatus />
              <WslMovedProjectsSection />
            </SidebarAgentSection>
          </SidebarViews>

          {sidebarOpen && !tabsAbove && affordance.visible ? (
            <div
              className={cn(
                'pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center gap-1.5 rounded-md border bg-worktree-sidebar-accent/95 px-4 text-center text-worktree-sidebar-accent-foreground shadow-xs',
                affordance.tone === 'blocked'
                  ? 'border-destructive/70'
                  : 'border-worktree-sidebar-ring/70'
              )}
            >
              {affordance.tone === 'busy' ? (
                <Loader2 className="size-5 animate-spin text-muted-foreground" />
              ) : (
                <FolderPlus className="size-5 text-muted-foreground" />
              )}
              <div className="text-sm font-medium">{affordance.label}</div>
              <div className="text-xs text-muted-foreground">{affordance.description}</div>
            </div>
          ) : null}
        </aside>

        {sidebarOpen && !tabsAbove && (
          <>
            <div
              data-sidebar-resize-handle=""
              className={cn(WORKTREE_SIDEBAR_RESIZE_HANDLE_CLASS_NAME, isResizing && 'bg-ring/10')}
              onMouseDown={onResizeStart}
            />
            <div
              className={cn(
                WORKTREE_SIDEBAR_RESIZE_HANDLE_LINE_CLASS_NAME,
                isResizing && 'bg-ring'
              )}
            />
          </>
        )}
      </div>

      {/* Render dialogs outside the sidebar to avoid clipping; mount each flow only while its modal is active. */}
      <React.Suspense fallback={null}>
        {activeModal === 'edit-meta' ? <WorktreeMetaDialog /> : null}
        {activeModal === 'confirm-remove-folder' ? <RemoveFolderDialog /> : null}
        {activeModal === 'confirm-sleep-twin' ? <SleepTwinWorkspaceDialog /> : null}
        {activeModal === 'worktree-visibility' ? <WorktreeVisibilityDialog /> : null}
        {activeModal === 'confirm-orca-yaml-hooks' ? <OrcaYamlTrustDialog /> : null}
        {activeModal === 'forget-ssh-workspace' ? <ForgetSshWorkspaceDialog /> : null}
      </React.Suspense>
    </TooltipProvider>
  )
}

export default React.memo(Sidebar)

function setRenderedSidebarLiveWidth(width: number): void {
  setSidebarLiveWidth(width + SIDEBAR_WIDTH_OFFSET)
}
