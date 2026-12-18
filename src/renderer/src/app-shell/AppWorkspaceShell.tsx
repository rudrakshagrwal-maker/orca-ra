import { Suspense, useLayoutEffect, useRef, useState } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { SYNC_FIT_PANES_EVENT } from '@/constants/terminal'
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion'
import { useTranslate } from '@/i18n/use-translate'
import { holdPaneFitsUntilWidthTransitionEnds } from '@/lib/pane-manager/terminal-fit/pane-fit-hold'

import Sidebar from '../components/Sidebar'
import { trackSidebarLiveWidth } from '../components/sidebar/sidebar-live-width'
import { RecoverableRenderErrorBoundary } from '../components/error-boundaries/RecoverableRenderErrorBoundary'

// RA: keep the terminal tree mounted underneath the return action.
import { useProjectWindow } from './use-project-window'
import { TerminalWorkbenchContainer } from '../components/TerminalWorkbenchContainer'
import { TitlebarLeftControls } from './TitlebarLeftControls'
import { TitlebarMainStrip } from './TitlebarMainStrip'
import { WorkspaceTabCreateTarget } from './chrome/workspace-tabs-chrome'
import type { AppChromeLayout } from './use-app-chrome-layout'

// Skips the shell render each workspace switch causes; its props only change on toggle.

// RA: disabled panels stay outside the boot import graph; orchestration remains in Projects.

const Landing = lazy(() => import('../components/Landing'))

const Settings = lazy(() => import('../components/settings/Settings'))

const Terminal = lazy(() => import('../components/Terminal'))

function WorktreeSidebar({
  layout,
  actionsTarget,
  tabsAbove
}: {
  layout: AppChromeLayout
  actionsTarget: HTMLDivElement | null
  tabsAbove: boolean
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <RecoverableRenderErrorBoundary
      boundaryId="sidebar.worktrees"
      surface="sidebar"
      resetKey={layout.activeView}
      title={t('auto.App.1468601e7b', 'The workspace list hit an error.')}
      description={
        layout.leftTitlebarChromeLayout.shouldMount
          ? t(
              'auto.App.bdc71dddc9',
              'The active workspace remains open. Retry the list or switch views.'
            )
          : t(
              'auto.App.cba0fafda5',
              'The active page remains open. Retry the list or switch views.'
            )
      }
    >
      <Sidebar
        actionsTarget={actionsTarget}
        tabsAbove={tabsAbove}
        gearInToolbar={layout.workspaceTopbar}
      />
    </RecoverableRenderErrorBoundary>
  )
}

// A chat-bound creation shows the chat itself, usable before its worktree exists.

function ActivePage({ layout }: { layout: AppChromeLayout }): React.JSX.Element {
  const { activeView, hasActiveWorktree, creationLayoutActive } = layout
  return (
    <>
      {activeView === 'settings' ? <Settings /> : null}

      {activeView === 'terminal' && !hasActiveWorktree && !creationLayoutActive ? (
        <Landing />
      ) : null}
    </>
  )
}

export function AppWorkspaceShell(props: { layout: AppChromeLayout }): React.JSX.Element {
  const t = useTranslate()
  const { layout } = props
  const projectAway = useProjectWindow()
  const [sidebarActionsTarget, setSidebarActionsTarget] = useState<HTMLDivElement | null>(null)
  const [tabCreateTarget, setTabCreateTarget] = useState<HTMLDivElement | null>(null)
  const [sidebarCollapsing, setSidebarCollapsing] = useState(false)
  const prefersReducedMotion = usePrefersReducedMotion()
  const sidebarColumnRef = useRef<HTMLDivElement>(null)
  const mainPanelRef = useRef<HTMLDivElement>(null)
  const sidebarTransitionCleanup = useRef<(() => void) | undefined>(undefined)
  const tabsAbove = layout.workspaceTabsLayout === 'above'
  const sidebarOpen = layout.showSidebar && layout.sidebarOpen && !tabsAbove
  const previousSidebar = useRef({ column: null as HTMLDivElement | null, open: sidebarOpen })
  const { workspaceTopbar } = layout

  useLayoutEffect(() => trackSidebarLiveWidth(sidebarColumnRef.current), [layout.showSidebar])
  useLayoutEffect(() => {
    const column = sidebarColumnRef.current
    const mainPanel = mainPanelRef.current
    const previous = previousSidebar.current
    previousSidebar.current = { column, open: sidebarOpen }

    if (
      column &&
      mainPanel &&
      column === previous.column &&
      sidebarOpen !== previous.open &&
      !prefersReducedMotion
    ) {
      const release = holdPaneFitsUntilWidthTransitionEnds(column, mainPanel, () => {
        sidebarTransitionCleanup.current = undefined
        setSidebarCollapsing(false)
      })
      // Acquire the new hold before releasing the old one when the toggle reverses direction.
      sidebarTransitionCleanup.current?.()
      sidebarTransitionCleanup.current = release
      setSidebarCollapsing(!sidebarOpen)
    } else if (prefersReducedMotion || column !== previous.column) {
      sidebarTransitionCleanup.current?.()
      sidebarTransitionCleanup.current = undefined
      setSidebarCollapsing(false)
    }
    window.dispatchEvent(new CustomEvent(SYNC_FIT_PANES_EVENT))
  }, [layout.showSidebar, layout.workspaceTabsLayout, prefersReducedMotion, sidebarOpen])
  useLayoutEffect(() => () => sidebarTransitionCleanup.current?.(), [])

  const actions = (
    <div className="ra-topbar-actions">
      <div ref={setSidebarActionsTarget} />
      <div ref={setTabCreateTarget} className="ra-tab-create-target" />
    </div>
  )
  const titlebarLeftControls = <TitlebarLeftControls layout={layout} />
  const titlebarMainStrip = <TitlebarMainStrip layout={layout} />
  // `orca plugin shot` captures the right sidebar, which the parked launcher floats over.

  return (
    // Avoid active-worktree reset keys that remount whole surfaces during wake.
    <RecoverableRenderErrorBoundary
      boundaryId="app.workspace-shell"
      surface="workspace-shell"
      resetKey={layout.activeView}
      title={t('auto.App.df1d56bf87', 'The workspace shell hit an error.')}
      description={t(
        'auto.App.8504ddf267',
        'The app is still running. Retry the shell or use the menu to report the crash details.'
      )}
    >
      {/* RA: Keep titlebar chrome outside the inset panel row. */}
      <div
        className="workspace-shell flex flex-row flex-1 min-w-0 max-w-full min-h-0 overflow-hidden"
        data-settings-open={layout.activeView === 'settings' || undefined}
        data-tabs-layout={layout.workspaceTabsLayout}
        data-tabs-fill={workspaceTopbar && layout.workspaceTabsFill ? '' : undefined}
        data-workspace-topbar={workspaceTopbar || undefined}
      >
        {/* Keep the non-workspace titlebar from spanning the right sidebar. */}
        <div className="flex flex-col flex-1 min-w-0 min-h-0">
          {workspaceTopbar && layout.leftTitlebarChromeLayout.shouldMount ? actions : null}
          {/* Workspace tab groups reach the top; other pages retain the titlebar. */}
          {!layout.leftTitlebarChromeLayout.shouldMount && layout.activeView !== 'settings' ? (
            <div className="titlebar">
              <div className="flex items-center shrink-0 mr-2">{titlebarLeftControls}</div>
              {titlebarMainStrip}
              {layout.workspaceTabsLayout ? actions : null}
            </div>
          ) : null}
          <div className="workspace-panels flex flex-row flex-1 min-w-0 min-h-0 overflow-hidden">
            {layout.showSidebar ? (
              <div
                ref={sidebarColumnRef}
                className="workspace-sidebar-column relative flex min-h-0 flex-col shrink-0"
                data-open={sidebarOpen}
                data-collapsing={sidebarCollapsing || undefined}
              >
                {layout.leftTitlebarChromeLayout.shouldMount ? (
                  <div
                    // The floating header covers the center border; restore the seam and size to its own controls.
                    className={`titlebar-left${
                      layout.leftTitlebarChromeLayout.isFloating
                        ? ' titlebar-left-floating absolute top-0 left-0 z-10 w-max border-r border-border'
                        : ''
                    }`}
                    style={{
                      // Why: custom sidebar appearances are scoped to the sidebar root; mirror those vars onto the header in the same left-column panel.
                      ...(sidebarOpen ? layout.leftSidebarStyle : undefined),
                      // Why: size from the wrapper's live width so the header tracks in-flight drag resizes (persisted to Zustand only on mouseup).
                      width: sidebarOpen ? '100%' : undefined
                    }}
                  >
                    {titlebarLeftControls}
                    {layout.workspaceTabsLayout === 'left' && !workspaceTopbar ? actions : null}
                  </div>
                ) : null}
                <div className="workspace-sidebar-content flex min-h-0 flex-1">
                  <WorktreeSidebar
                    layout={layout}
                    actionsTarget={sidebarActionsTarget}
                    tabsAbove={workspaceTopbar && !sidebarCollapsing}
                  />
                </div>
              </div>
            ) : null}
            <div
              ref={mainPanelRef}
              className="workspace-main-panel flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden"
              data-workspace-chrome={layout.workspaceChromeActive}
            >
              {/* Automations/artifacts own their headers; another titlebar would leave an empty stripe. */}
              {layout.stackedSidebarOpen &&
              layout.activeView !== 'automations' &&
              layout.activeView !== 'artifacts' ? (
                <div className="titlebar">{titlebarMainStrip}</div>
              ) : null}
              <div className="relative flex flex-1 min-w-0 min-h-0 overflow-hidden">
                {/* Match the open sidebar header’s alignment to prevent toggle jitter. */}

                <div className="flex flex-1 min-w-0 min-h-0 flex-col">
                  {layout.shouldMountTerminalWorkbench || layout.activeView === 'terminal' ? (
                    <TerminalWorkbenchContainer
                      isVisible={layout.terminalWorkbenchVisible}
                      canOpenTools={
                        layout.activeView === 'terminal' && !layout.creationLayoutActive
                      }
                    >
                      {layout.shouldMountTerminalWorkbench ? (
                        <Suspense fallback={null}>
                          <RecoverableRenderErrorBoundary
                            boundaryId="terminal.workbench"
                            surface="terminal-workbench"
                            resetKey="terminal"
                            title={t(
                              'auto.App.5a9519aef0',
                              'The workspace workbench hit an error.'
                            )}
                            description={t(
                              'auto.App.98d4ea2823',
                              'Terminal, browser, or editor rendering failed in this workspace. Retry to remount it.'
                            )}
                          >
                            <WorkspaceTabCreateTarget.Provider
                              value={layout.workspaceChromeActive ? tabCreateTarget : null}
                            >
                              {/* RA: inert applies to descendants without adding a flex item. */}
                              <div className="contents" inert={projectAway}>
                                <Terminal />
                              </div>
                              {projectAway && (
                                <div className="absolute inset-0 z-10 flex items-center justify-center gap-3 bg-background text-sm">
                                  <button
                                    className="rounded-md bg-muted px-3 py-2 hover:bg-accent"
                                    onClick={() => window.api.projectWindow?.focus()}
                                  >
                                    Show project window
                                  </button>
                                  <button
                                    className="rounded-md px-3 py-2 hover:bg-accent"
                                    onClick={() => window.api.projectWindow?.update(null)}
                                  >
                                    Bring back here
                                  </button>
                                </div>
                              )}
                            </WorkspaceTabCreateTarget.Provider>
                          </RecoverableRenderErrorBoundary>
                        </Suspense>
                      ) : null}
                    </TerminalWorkbenchContainer>
                  ) : null}
                  <Suspense fallback={null}>
                    <RecoverableRenderErrorBoundary
                      boundaryId={`page.${layout.activeView}`}
                      surface="page"
                      resetKey={layout.activeView}
                      title={t('auto.App.b7a714db1e', 'This page hit an error.')}
                      description={t(
                        'auto.App.03a14f6b5b',
                        'Retry the page or navigate to another Orca surface.'
                      )}
                    >
                      <ActivePage layout={layout} />
                    </RecoverableRenderErrorBoundary>
                  </Suspense>
                </div>
              </div>
            </div>
          </div>
        </div>
        {/* Retain the shell for stable layout while heavy panels disconnect; tasks can unmount it. */}
      </div>
    </RecoverableRenderErrorBoundary>
  )
}
