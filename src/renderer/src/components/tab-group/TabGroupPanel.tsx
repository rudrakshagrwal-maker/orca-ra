import { backgroundJobsDisabled } from '../../../../shared/fork-background-policy'
import { Suspense, useCallback, useContext, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Maximize2, Minimize2, X } from 'lucide-react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { useDroppable } from '@dnd-kit/core'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { useAppStore } from '../../store/index'
import { TabGroupPaneActionsMenu } from './TabGroupPaneActionsMenu'
import { TabGroupTabBar } from './TabGroupTabBar'

import { useTabGroupWorkspaceModel } from './useTabGroupWorkspaceModel'
import { getTabPaneBodyDroppableId, type HoveredTabInsertion } from './useTabDragSplit'
import { tabGroupBodyAnchorName } from './tab-group-body-anchor'
import { registerTabGroupBody } from './tab-group-body-geometry'
import { observeTabGroupBodyGridSize } from '@/runtime/sync-runtime-graph/graph-sync-scheduler'
import { useTranslate } from '@/i18n/use-translate'
import { isStructuredTab } from '../../../../shared/agent-session/view/structured-agent-session-tab'
import { useEditorGroupFileDropOwner } from '../editor/use-editor-group-file-drop-owner'
import { UNFOCUSED_SPLIT_GROUP_OPACITY } from './split-group-dim'
import { useWindowBackdropActive } from '@/app-shell/appearance/window-backdrop'
import { EditorRevealFlash } from './EditorRevealFlash'
import { SplitPaneLanding } from './SplitPaneLanding'
import { isSplitLandingGroup } from '@/store/slices/tabs/split-landing-groups'
import { RaAgentTile } from '../ra-board/RaAgentMark'
import { WorkspaceTabCreateTarget } from '@/app-shell/chrome/workspace-tabs-chrome'
import Landing from '../Landing'

const EditorPanel = lazy(() => import('../editor/EditorPanel'))
export type TabGroupPanelTabStrip = 'attached' | 'external'

export default function TabGroupPanel({
  groupId,
  worktreeId,
  isVisible,
  isFocused,
  hasSplitGroups,
  tabStrip = 'attached',
  hostsTitlebarStrips = false,
  setTitlebarTarget,
  titlebarOrder,
  titlebarTarget,
  markdownAnnotationsEnabled = true,
  touchesRightEdge,
  touchesLeftEdge,
  touchesBottomEdge = false,
  suppressLeftBorder = false,
  suppressRightBorder = false,
  suppressBottomBorder = false,
  reserveClosedExplorerToggleSpace,
  reserveCollapsedSidebarHeaderSpace,
  isTabDragActive = false,
  hoveredTabInsertion = null
}: {
  groupId: string
  worktreeId: string
  isVisible: boolean
  isFocused: boolean
  hasSplitGroups: boolean
  tabStrip?: TabGroupPanelTabStrip
  hostsTitlebarStrips?: boolean
  setTitlebarTarget?: (groupId: string, node: HTMLDivElement | null) => void
  titlebarOrder?: number
  titlebarTarget?: HTMLDivElement
  markdownAnnotationsEnabled?: boolean
  touchesRightEdge: boolean
  touchesLeftEdge: boolean
  touchesBottomEdge?: boolean
  suppressLeftBorder?: boolean
  suppressRightBorder?: boolean
  suppressBottomBorder?: boolean
  reserveClosedExplorerToggleSpace: boolean
  reserveCollapsedSidebarHeaderSpace: boolean
  isTabDragActive?: boolean
  hoveredTabInsertion?: HoveredTabInsertion | null
}): React.JSX.Element {
  const t = useTranslate()
  const tabCreateTarget = useContext(WorkspaceTabCreateTarget)
  const sidebarOpen = useAppStore((state) => state.sidebarOpen)
  const model = useTabGroupWorkspaceModel({ groupId, worktreeId })
  const [zoomedBrowserId, setZoomedBrowserId] = useState<string>()
  const { activeTab, commands } = model
  const browser = tabStrip === 'attached' && activeTab?.contentType === 'browser' ? activeTab : null
  const browserZoomed = Boolean(
    hasSplitGroups && browser && zoomedBrowserId === browser.id && isFocused
  )
  const hostsTitlebar = tabStrip === 'attached' && hostsTitlebarStrips
  const projectsStrip = titlebarOrder !== undefined && !browserZoomed
  const inSharedTitlebar = (hostsTitlebar || projectsStrip) && !browserZoomed
  const attachTitlebarTarget = useCallback(
    (node: HTMLDivElement | null) => setTitlebarTarget?.(groupId, node),
    [groupId, setTitlebarTarget]
  )
  const showsSplitLanding = useAppStore((state) =>
    isSplitLandingGroup(state, worktreeId, model.group ?? undefined)
  )
  const { setNodeRef: setBodyDropRef } = useDroppable({
    id: getTabPaneBodyDroppableId(groupId),
    data: {
      kind: 'pane-body',
      groupId,
      worktreeId
    },
    disabled: !isTabDragActive
  })
  const setBodyRef = useCallback(
    (node: HTMLDivElement | null) => {
      setBodyDropRef(node)
      if (!node) {
        return undefined
      }
      const unregisterBody = registerTabGroupBody(groupId, node)
      const stopGridSizeReport = observeTabGroupBodyGridSize(node)
      return () => {
        unregisterBody()
        stopGridSizeReport()
        setBodyDropRef(null)
      }
    },
    [groupId, setBodyDropRef]
  )
  const attachEditorFileDropOwner = useEditorGroupFileDropOwner({ worktreeId, groupId })
  const backdropActive = useWindowBackdropActive()
  // Why: per-group anchor-name lets the worktree-level overlay position panes via CSS anchor positioning, so moving a tab between groups re-targets the anchor instead of remounting xterm (loses alt-screen TUI state) or reloading `<webview>`.
  const bodyAnchorName = tabGroupBodyAnchorName(groupId)
  // Why: memoize so a fresh style object each render doesn't break downstream memoization keyed on referential equality.
  const bodyAnchorStyle = useMemo(
    () => ({ anchorName: bodyAnchorName }) as React.CSSProperties,
    [bodyAnchorName]
  )

  const tabStripElement = (
    <div
      className="@container/tab-strip h-[32px] shrink-0 border-b border-border bg-tab-bar"
      data-tab-group-strip-id={groupId}
      data-ra-top-edge-right={
        !hostsTitlebar && (reserveClosedExplorerToggleSpace || browserZoomed) ? true : undefined
      }
      data-ra-strip-focused={hasSplitGroups ? isFocused : undefined}
      data-ra-projected-tab-strip={projectsStrip || undefined}
      data-terminal-focus-release-surface="true"
      data-worktree-id={worktreeId}
      style={projectsStrip ? { order: titlebarOrder } : undefined}
      onPointerDown={hostsTitlebar ? commands.focusGroup : undefined}
      onFocusCapture={hostsTitlebar ? commands.focusGroup : undefined}
    >
      <div className="flex h-full items-stretch">
        {!hostsTitlebar && (reserveCollapsedSidebarHeaderSpace || browserZoomed) ? (
          <div className="ra-tab-leading-space" data-sidebar-open={sidebarOpen} />
        ) : null}
        <div className="min-w-0 flex-1 h-full">
          <TabGroupTabBar
            groupId={groupId}
            worktreeId={worktreeId}
            model={model}
            hasSplitGroups={hasSplitGroups}
            newTabMenuTarget={
              !inSharedTitlebar && isVisible && (isFocused || !hasSplitGroups)
                ? tabCreateTarget
                : null
            }
            hoveredTabInsertion={hoveredTabInsertion}
          />
        </div>
        {hasSplitGroups ? (
          <div className="ra-group-actions">
            <TabGroupPaneActionsMenu isFocused={isFocused} onCloseGroup={commands.closeGroup} />
          </div>
        ) : null}
        {!hostsTitlebar && !projectsStrip ? (
          <div className="ra-topbar-actions-spacer" aria-hidden="true" />
        ) : null}
      </div>
    </div>
  )

  const panel = (
    <div
      data-slot="workspace-tab-group"
      data-ra-group-focused={hasSplitGroups ? isFocused : undefined}
      data-ra-browser-zoom={browserZoomed || undefined}
      // Dim unfocused splits only when siblings exist; keep vertical seams neutral and change only the bottom focus border.
      className={`group/tab-group relative flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden${
        hasSplitGroups
          ? // Why: skip border-l/border-r on edge-touching groups; the split-layout wrapper and right sidebar already paint borders at those seams (double line otherwise).
            ` ${
              touchesLeftEdge || suppressLeftBorder ? '' : 'border-l'
            } ${touchesRightEdge || suppressRightBorder ? '' : 'border-r'} ${
              touchesBottomEdge || suppressBottomBorder ? '' : 'border-b'
            } border-border ${
              isFocused && !touchesBottomEdge && !suppressBottomBorder ? 'border-b-accent' : ''
            }`
          : ''
      }`}
      // Why not over a window backdrop (material or theme image): group opacity would let it bleed through opaque chrome.
      style={
        hasSplitGroups && !isFocused && !backdropActive
          ? { opacity: UNFOCUSED_SPLIT_GROUP_OPACITY }
          : undefined
      }
      onPointerDown={commands.focusGroup}
      onFocusCapture={commands.focusGroup}
    >
      {tabStrip === 'attached' && !hostsTitlebar
        ? projectsStrip
          ? titlebarTarget && createPortal(tabStripElement, titlebarTarget)
          : tabStripElement
        : null}

      {browser ? (
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <div
              className="ra-pane-header ra-browser-header"
              data-active-pane={isFocused || !hasSplitGroups ? '' : undefined}
            >
              <RaAgentTile agent="browser" size={13} />
              <span className="ra-pane-program">Browser</span>
              <span className="ra-pane-spacer" />
              <div className="ra-pane-actions">
                {hasSplitGroups ? (
                  <button
                    type="button"
                    title={browserZoomed ? 'Restore pane' : 'Zoom pane'}
                    aria-label={browserZoomed ? 'Restore pane' : 'Zoom pane'}
                    onClick={() => setZoomedBrowserId(browserZoomed ? undefined : browser.id)}
                  >
                    {browserZoomed ? <Minimize2 /> : <Maximize2 />}
                  </button>
                ) : null}
                <button
                  type="button"
                  title="Close pane"
                  aria-label="Close pane"
                  className={!hasSplitGroups ? 'ra-pane-action-on-hover' : undefined}
                  onClick={() => commands.closeItem(browser.id)}
                >
                  <X />
                </button>
              </div>
            </div>
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem onSelect={() => commands.newBrowserTab('right')}>
              Split right
            </ContextMenuItem>
            <ContextMenuItem onSelect={() => commands.newBrowserTab('down')}>
              Split down
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      ) : null}
      <div
        ref={setBodyRef}
        data-tab-group-body-id={groupId}
        data-translucent-tab-body={
          activeTab?.contentType === 'terminal' ||
          (activeTab && isStructuredTab(activeTab) && backdropActive)
            ? ''
            : undefined
        }
        data-worktree-id={worktreeId}
        className="relative flex-1 min-h-0 overflow-hidden"
        style={bodyAnchorStyle}
      >
        {/* Why: empty anchor so the agent-sessions tour reads as a terminal-area tip, not toolbar chrome. */}
        {isFocused ? (
          <div
            className="pointer-events-none absolute inset-x-0 top-1/4 h-px"
            data-contextual-tour-target="workspace-agent-terminal-tip"
            // Picks the chat or terminal split step of the agent-sessions tour.
            data-active-content-type={activeTab?.contentType}
          />
        ) : null}
        {/* RA: restored editor/Markdown/graph tabs never load Monaco. */}
        {!backgroundJobsDisabled() &&
          activeTab &&
          activeTab.contentType !== 'terminal' &&
          activeTab.contentType !== 'agent-session' &&
          activeTab.contentType !== 'browser' &&
          activeTab.contentType !== 'simulator' && (
            // Why: a capture-phase owner, so Monaco never sees the drop and the file opens as a tab here.
            <div ref={attachEditorFileDropOwner} className="absolute inset-0 flex min-h-0 min-w-0">
              {/* Why: split groups render editor content in a plain relative pane body, not the legacy Terminal.tsx flex column. */}
              <Suspense
                fallback={
                  <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
                    {t('auto.components.tab.group.TabGroupPanel.814fb04c43', 'Loading editor...')}
                  </div>
                }
              >
                <EditorPanel
                  activeFileId={activeTab.entityId}
                  activeViewStateId={activeTab.id}
                  isVisible={isVisible}
                  isCmdSaveOwner={isFocused}
                  markdownAnnotationsEnabled={markdownAnnotationsEnabled}
                />
              </Suspense>
              <EditorRevealFlash viewStateId={activeTab.id} />
            </div>
          )}

        {showsSplitLanding ? (
          <SplitPaneLanding
            worktreeId={worktreeId}
            groupId={groupId}
            autoFocus={isFocused}
            onClosePane={hasSplitGroups ? commands.closeGroup : undefined}
          />
        ) : null}
        {/* RA 7 Dec: a workspace with no tab open shows the same empty pane as the landing screen. */}
        {!activeTab && !showsSplitLanding ? <Landing embedded /> : null}

        {/* Why: terminal/browser/simulator/structured-chat panes render at the worktree level; tab activation only changes overlay visibility and never remounts a live surface. */}
      </div>
    </div>
  )

  return hostsTitlebar ? (
    <div className="flex flex-1 min-w-0 min-h-0 flex-col overflow-hidden">
      <div className="ra-merged-tab-strips">
        {reserveCollapsedSidebarHeaderSpace || browserZoomed ? (
          <div className="ra-tab-leading-space" data-sidebar-open={sidebarOpen} />
        ) : null}
        {tabStripElement}
        <div ref={attachTitlebarTarget} className={browserZoomed ? 'hidden' : 'contents'} />
        <div
          className="ra-topbar-actions-spacer order-last"
          data-ra-top-edge-right={reserveClosedExplorerToggleSpace || browserZoomed || undefined}
          aria-hidden="true"
        />
      </div>
      {panel}
    </div>
  ) : (
    panel
  )
}
