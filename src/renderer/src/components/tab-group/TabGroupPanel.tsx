import { backgroundJobsDisabled } from '../../../../shared/fork-background-policy'
import { Suspense, useCallback, useContext, useMemo, useState } from 'react'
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
import TabBar from '../tab-bar/TabBar'
import { TabGroupPaneActionsMenu } from './TabGroupPaneActionsMenu'

import { useTabGroupWorkspaceModel } from './useTabGroupWorkspaceModel'
import { closeTerminalTab } from '../terminal/terminal-tab-actions'
import { resolveGroupTabFromVisibleId } from './tab-group-visible-id'
import { getTabPaneBodyDroppableId, type HoveredTabInsertion } from './useTabDragSplit'
import { tabGroupBodyAnchorName } from './tab-group-body-anchor'
import { registerTabGroupBody } from './tab-group-body-geometry'
import { observeTabGroupBodyGridSize } from '@/runtime/sync-runtime-graph/graph-sync-scheduler'
import { useTranslate } from '@/i18n/use-translate'
import { toVisibleTabType, type TabGroup } from '../../../../shared/tab-types'
import { isStructuredTab } from '../../../../shared/agent-session/view/structured-agent-session-tab'
import type { ClientHostedBrowserRow } from '../../../../shared/client-hosted-browser-rows'
import { useClientHostedBrowserRows } from '@/runtime/browser/client-hosting/client-hosted-browser-row-state'
import { resolveClientHostedBrowserRowStripGroupId } from '../tab-bar/client-hosted-browser-row-strip-placement'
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
const EMPTY_GROUPS: readonly TabGroup[] = []
const EMPTY_CLIENT_HOSTED_ROWS: readonly ClientHostedBrowserRow[] = []

export type TabGroupPanelTabStrip = 'attached' | 'external'

export default function TabGroupPanel({
  groupId,
  worktreeId,
  isVisible,
  isFocused,
  hasSplitGroups,
  tabStrip = 'attached',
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
  const {
    activeTab,
    agentSessionItems,
    browserItems,
    commands,
    editorItems,
    tabBarOrder,
    terminalTabs
  } = model
  const browser = tabStrip === 'attached' && activeTab?.contentType === 'browser' ? activeTab : null
  const browserZoomed = Boolean(
    hasSplitGroups && browser && zoomedBrowserId === browser.id && isFocused
  )
  const showsSplitLanding = useAppStore((state) =>
    isSplitLandingGroup(state, worktreeId, model.group ?? undefined)
  )
  // Why: one strip owns the worktree's client-hosted rows, or every split repeats them.
  const ownsClientHostedRows = useAppStore(
    (state) =>
      resolveClientHostedBrowserRowStripGroupId(
        state.groupsByWorktree[worktreeId] ?? EMPTY_GROUPS
      ) === groupId
  )
  const worktreeClientHostedRows = useClientHostedBrowserRows(worktreeId)
  const clientHostedRows = ownsClientHostedRows
    ? worktreeClientHostedRows
    : EMPTY_CLIENT_HOSTED_ROWS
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

  const tabBar = (
    <TabBar
      tabs={terminalTabs}
      activeTabId={
        activeTab?.contentType === 'terminal'
          ? activeTab.entityId
          : activeTab?.contentType === 'agent-session'
            ? activeTab.id
            : null
      }
      groupId={groupId}
      onCloseSplitPane={hasSplitGroups ? commands.closeGroup : undefined}
      worktreeId={worktreeId}
      expandedPaneByTabId={model.expandedPaneByTabId}
      onActivate={commands.activateTerminal}
      onClose={(terminalId) => {
        const item = resolveGroupTabFromVisibleId(model.groupTabs, terminalId)
        if (item?.contentType === 'terminal' || item?.contentType === 'agent-session') {
          commands.closeItem(item.id)
          return
        }
        // Why: agent quick-launch can briefly desync unified/runtime tab ids before the host snapshot lands, so still route close through the shared helper.
        closeTerminalTab(terminalId, { reason: 'user' })
      }}
      onCloseOthers={(visibleId) => {
        // Why: TabBar emits entityId for terminals/browsers but unifiedTabId for editors; match both so the menu works on every tab kind.
        const item = resolveGroupTabFromVisibleId(model.groupTabs, visibleId)
        if (item) {
          commands.closeOthers(item.id)
        }
      }}
      onCloseToRight={(visibleId) => {
        const item = resolveGroupTabFromVisibleId(model.groupTabs, visibleId)
        if (item) {
          commands.closeToRight(item.id)
        }
      }}
      onCloseToLeft={(visibleId) => {
        const item = resolveGroupTabFromVisibleId(model.groupTabs, visibleId)
        if (item) {
          commands.closeToLeft(item.id)
        }
      }}
      onNewTerminalTab={commands.newTerminalTab}
      newTabMenuTarget={isVisible && (isFocused || !hasSplitGroups) ? tabCreateTarget : null}
      onNewTerminalWithShell={commands.newTerminalWithShell}
      onNewBrowserTab={commands.newBrowserTab}

      onOpenEntry={commands.openEntry}
      onNewFileTab={commands.newFileTab}
      onSetCustomTitle={commands.setTabCustomTitle}
      onSetTabColor={commands.setTabColor}
      onTogglePaneExpand={commands.toggleTerminalPaneExpand}
      editorFiles={editorItems}
      browserTabs={browserItems}
      clientHostedBrowserRows={clientHostedRows}
      groupActiveTabId={activeTab?.id ?? null}
      agentSessionTabs={agentSessionItems}
      activeFileId={
        activeTab?.contentType === 'terminal' ||
        activeTab?.contentType === 'agent-session' ||
        activeTab?.contentType === 'browser' ||
        activeTab?.contentType === 'simulator'
          ? null
          : activeTab?.id
      }
      activeBrowserTabId={activeTab?.contentType === 'browser' ? activeTab.entityId : null}
      activeSimulatorTabId={activeTab?.contentType === 'simulator' ? activeTab.id : null}
      activeTabType={toVisibleTabType(activeTab?.contentType ?? 'editor')}
      onActivateFile={commands.activateEditor}
      onCloseFile={commands.closeItem}
      onActivateBrowserTab={commands.activateBrowser}
      onActivateAgentSession={commands.activateAgentSession}
      onCloseBrowserTab={(browserTabId) => {
        const item = model.groupTabs.find(
          (candidate) => candidate.entityId === browserTabId && candidate.contentType === 'browser'
        )
        if (item) {
          commands.closeItem(item.id)
        }
      }}
      onDuplicateBrowserTab={commands.duplicateBrowserTab}
      onCloseAllFiles={commands.closeAllEditorTabsInGroup}
      onMakePreviewFilePermanent={(_fileId, tabId) => {
        if (!tabId) {
          return
        }
        const item = model.groupTabs.find((candidate) => candidate.id === tabId)
        if (!item) {
          return
        }
        commands.makePreviewFilePermanent(item.entityId, item.id)
      }}
      onPinFile={(_fileId, tabId) => {
        if (!tabId) {
          return
        }
        const item = model.groupTabs.find((candidate) => candidate.id === tabId)
        if (!item) {
          return
        }
        commands.pinFile(item.entityId, item.id)
      }}
      tabBarOrder={tabBarOrder}
      hoveredTabInsertion={hoveredTabInsertion}
    />
  )

  return (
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
      {tabStrip !== 'attached' ? null : (
        <div
          className="@container/tab-strip h-[32px] shrink-0 border-b border-border bg-tab-bar"
          data-tab-group-strip-id={groupId}
          data-ra-top-edge-right={reserveClosedExplorerToggleSpace || undefined}
          data-terminal-focus-release-surface="true"
          data-worktree-id={worktreeId}
        >
          <div className="flex h-full items-stretch">
            {reserveCollapsedSidebarHeaderSpace ? (
              <div className="ra-tab-leading-space" data-sidebar-open={sidebarOpen} />
            ) : null}
            <div className="min-w-0 flex-1 h-full">{tabBar}</div>
            {hasSplitGroups ? (
              <div className="ra-group-actions">
                <TabGroupPaneActionsMenu isFocused={isFocused} onCloseGroup={commands.closeGroup} />
              </div>
            ) : null}
            <div className="ra-topbar-actions-spacer" aria-hidden="true" />
          </div>
        </div>
      )}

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
}
