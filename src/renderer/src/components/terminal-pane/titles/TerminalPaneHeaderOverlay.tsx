import type { PaneTitleOverlayRect } from './pane-title-overlay-rects'
import { ImeInput } from '@/lib/text-input/ime/ime-text-field'
import { useMemo, type CSSProperties, type RefObject } from 'react'
import { Maximize2, MessageSquarePlus, RotateCcw, Minimize2, SquareTerminal, X } from 'lucide-react'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'
import type { PaneManager } from '@/lib/pane-manager/pane-manager'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import {
  canCloseTerminalPane,
  terminalPaneCloseLabel
} from '../layout/close/terminal-pane-close-affordance'
import { isImeCompositionKeyDown } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import type { PtyTransport } from '../pty-transport/pty-transport-types'
import { TerminalPaneHeaderDropSurface } from '../input/file-drop/TerminalPaneHeaderDropSurface'
import { makePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { findSiblingGroupId } from '../../../../../shared/workspace-layout/tab-group-layout-tree'
import { visibleTabGroupLayout } from '../../tab-group/visible-tab-group-layout'
import { useAppStore } from '@/store'
import { useWorktreeMap } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { NativeChatSettingsButton } from '../../native-chat/appearance/NativeChatSettingsButton'
import type { PaneCwdMap } from '../layout/split/resolve-split-cwd'
import { TerminalPaneIdentity } from './TerminalPaneIdentity'
import { ClaudeDiffPanelNoticeBanner } from '../provider-notices/claude-diff-panel/ClaudeDiffPanelNoticeBanner'
import { useTerminalUsagePause } from '../agent-status/terminal-usage-pause'

type TerminalPaneHeaderOverlayProps = {
  tabId: string
  worktreeId: string
  cwd: string
  paneCwdRef: RefObject<PaneCwdMap>
  /** Used by ephemeral one-off command terminals that omit the header affordance. */
  showSplitButton?: boolean
  isTabPinned: boolean
  paneCount: number
  activePaneId: number | null | undefined
  expandedPaneId: number | null
  panes: readonly ManagedPane[]
  paneTitles: Readonly<Record<number, string>>
  paneTitleOverlayRects: Readonly<Record<number, PaneTitleOverlayRect>>
  renamingPaneId: number | null
  renameValue: string
  renameInputRef: RefObject<HTMLInputElement | null>
  terminalContentVisible: boolean
  hiddenStartupStyle: CSSProperties
  managerRef: RefObject<PaneManager | null>
  paneTransportsRef: RefObject<Map<number, PtyTransport>>
  savedPtyIds?: Readonly<Record<string, string>>
  /** True for native chat’s return-to-terminal control; entering chat uses the conversation action. */
  canShowTerminal?: boolean
  /** Flip the active pane from the native chat view back to the terminal. */
  onShowTerminal?: () => void
  canContinueAgentSessionInNewSession?: boolean
  onContinueAgentSessionInNewSession?: (pane: ManagedPane) => void
  onRemoveTitle: (paneId: number) => void
  onZoomPane: (paneId: number) => void
  onPaneTitleContextMenu: (event: React.MouseEvent<HTMLElement>, paneId: number) => void
  onStartRename: (paneId: number) => void
  onClosePane: (paneId: number) => void
  onRenameValueChange: (value: string) => void
  onRenameSubmit: () => void
  onRenameCancel: () => void
  onRenameBlur: () => void
}

export default function TerminalPaneHeaderOverlay({
  tabId,
  worktreeId,
  cwd,
  paneCwdRef,
  showSplitButton = true,
  isTabPinned,
  paneCount,
  activePaneId,
  expandedPaneId,
  panes,
  paneTitles,
  paneTitleOverlayRects,
  renamingPaneId,
  renameValue,
  renameInputRef,
  terminalContentVisible,
  hiddenStartupStyle,
  managerRef,
  paneTransportsRef,
  savedPtyIds,
  canShowTerminal,
  onShowTerminal,
  canContinueAgentSessionInNewSession,
  onContinueAgentSessionInNewSession,
  onRemoveTitle,
  onZoomPane,
  onPaneTitleContextMenu,
  onStartRename,
  onClosePane,
  onRenameValueChange,
  onRenameSubmit,
  onRenameCancel,
  onRenameBlur
}: TerminalPaneHeaderOverlayProps): React.JSX.Element {
  const t = useTranslate()
  const branch = useWorktreeMap()
    .get(worktreeId)
    ?.branch?.replace(/^refs\/heads\//, '')
  const diff = useAppStore((s) => s.gitBranchLineTotalByWorktree[worktreeId])
  const activePane = panes.find((pane) => pane.id === activePaneId)
  const usagePause = useTerminalUsagePause(activePane && makePaneKey(tabId, activePane.leafId))
  const layout = useAppStore((s) => s.layoutByWorktree[worktreeId])
  const split = terminalContentVisible && layout?.type === 'split'
  const groups = useAppStore((s) => (split ? s.groupsByWorktree[worktreeId] : undefined))
  const tabs = useAppStore((s) => (split ? s.unifiedTabsByWorktree[worktreeId] : undefined))
  const removeFromSplit = useMemo(() => {
    const tab = tabs?.find((item) => item.contentType === 'terminal' && item.entityId === tabId)
    const source = groups?.find((group) => group.id === tab?.groupId)
    if (!source || !layout) {
      return null
    }
    const sibling = findSiblingGroupId(visibleTabGroupLayout(layout, groups, tabs), source.id)
    if (!sibling) {
      return null
    }
    return () => {
      const state = useAppStore.getState()
      // Move background workers too so the source group collapses.
      for (const id of source.tabOrder) {
        state.moveUnifiedTabToGroup(id, sibling, { activate: false })
      }
      state.focusGroup(worktreeId, sibling)
    }
  }, [groups, tabs, layout, tabId, worktreeId])

  return (
    <div
      className="pane-title-overlay-layer"
      data-pane-title-surface="dark"
      style={{
        display: terminalContentVisible ? undefined : 'none',
        ...hiddenStartupStyle
      }}
    >
      {panes.map((pane) => {
        const title = paneTitles[pane.id]
        const isEditing = renamingPaneId === pane.id
        const overlayRect = paneTitleOverlayRects[pane.id]
        const isActivePane = activePaneId === pane.id
        const ptyId =
          paneTransportsRef.current.get(pane.id)?.getPtyId() ?? savedPtyIds?.[pane.leafId]
        const closeLabel = removeFromSplit
          ? 'Remove from split'
          : paneCount > 1
            ? 'Show other pane'
            : terminalPaneCloseLabel(paneCount, t)
        const showCloseButton =
          (removeFromSplit && showSplitButton) ||
          canCloseTerminalPane({ paneCount, showSplitButton, isTabPinned })
        if (!terminalContentVisible || !overlayRect) {
          return null
        }

        return (
          <TerminalPaneHeaderDropSurface
            key={makePaneKey(tabId, pane.leafId)}
            destination={{ pane, tabId, worktreeId, cwd, managerRef, paneTransportsRef }}
            className="pane-title-bar ra-pane-header"
            data-terminal-tab-id={tabId}
            data-ra-pane-id={pane.id}
            data-pane-prevent-terminal-focus=""
            {...(isActivePane ? { 'data-active-pane': '' } : {})}
            {...(isEditing ? { 'data-editing': '' } : {})}
            onPointerDownCapture={() =>
              managerRef.current?.setActivePane(pane.id, { focus: false })
            }
            onContextMenuCapture={(event) => onPaneTitleContextMenu(event, pane.id)}
            style={{
              left: overlayRect.left + 1,
              top: overlayRect.top + 1,
              width: overlayRect.width - 2
            }}
          >
            {isEditing ? (
              <ImeInput
                ref={renameInputRef}
                className="pane-title-input"
                aria-label={t(
                  'auto.components.terminal.pane.TerminalPane.7dbbfcbecc',
                  'Pane title'
                )}
                placeholder={t(
                  'auto.components.terminal.pane.TerminalPane.7dbbfcbecc',
                  'Pane title'
                )}
                value={renameValue}
                onChange={(event) => onRenameValueChange(event.target.value)}
                onKeyDown={(event) => {
                  // Wait for non-composition Enter so accepting a CJK IME candidate cannot commit the rename.
                  if (isImeCompositionKeyDown(event)) {
                    return
                  }
                  if (event.key === 'Enter') {
                    onRenameSubmit()
                  } else if (event.key === 'Tab') {
                    // Commit Tab explicitly because headless/SSH focus may not blur; submitting closes the editor and makes later blur inert.
                    onRenameSubmit()
                  } else if (event.key === 'Escape') {
                    onRenameCancel()
                  }
                }}
                onBlur={onRenameBlur}
              />
            ) : (
              <>
                {paneCount > 1 && (
                  <div
                    className="pane-title-drag-handle"
                    aria-hidden="true"
                    onPointerDown={(event) => {
                      managerRef.current?.beginPaneDragFromPointerDown(
                        pane.id,
                        event.currentTarget,
                        event.nativeEvent
                      )
                    }}
                  />
                )}
                <TerminalPaneIdentity
                  pane={pane}
                  tabId={tabId}
                  worktreeId={worktreeId}
                  cwd={cwd}
                  paneCwdRef={paneCwdRef}
                  branch={branch}
                  diff={diff}
                  title={title}
                  onRename={() => onStartRename(pane.id)}
                />
                {ptyId ? (
                  <ClaudeDiffPanelNoticeBanner
                    key={ptyId}
                    ptyId={ptyId}
                    tabId={tabId}
                    leafId={pane.leafId}
                    container={pane.container}
                  />
                ) : null}
                {canContinueAgentSessionInNewSession && isActivePane && usagePause ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    title={usagePause}
                    onClick={() => onContinueAgentSessionInNewSession?.(pane)}
                  >
                    <MessageSquarePlus />
                    {t(
                      'components.agentSessionContinuation.handOffToAnotherAgent',
                      'Hand Off to Another Agent'
                    )}
                  </Button>
                ) : null}
                <div className="pane-title-actions ra-pane-actions">
                  {canShowTerminal && isActivePane ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="pane-title"
                          size="icon-xs"
                          aria-label={t(
                            'components.native-chat.toggle.showTerminal',
                            'Show terminal'
                          )}
                          onClick={(event) => {
                            event.stopPropagation()
                            onShowTerminal?.()
                          }}
                        >
                          <SquareTerminal className="size-3" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom" sideOffset={4}>
                        {t('components.native-chat.toggle.showTerminal', 'Show terminal')}
                      </TooltipContent>
                    </Tooltip>
                  ) : null}
                  {canContinueAgentSessionInNewSession && isActivePane && !usagePause ? (
                    <button
                      type="button"
                      title={t(
                        'components.agentSessionContinuation.handOffToAnotherAgent',
                        'Hand Off to Another Agent'
                      )}
                      aria-label={t(
                        'components.agentSessionContinuation.handOffToAnotherAgent',
                        'Hand Off to Another Agent'
                      )}
                      onClick={() => onContinueAgentSessionInNewSession?.(pane)}
                    >
                      <MessageSquarePlus />
                    </button>
                  ) : null}
                  {canShowTerminal && isActivePane ? <NativeChatSettingsButton /> : null}
                  {title ? (
                    <button
                      type="button"
                      className="ra-pane-action-on-hover"
                      title="Remove pane title"
                      aria-label="Remove pane title"
                      onClick={() => onRemoveTitle(pane.id)}
                    >
                      <RotateCcw />
                    </button>
                  ) : null}
                  {paneCount > 1 ? (
                    <button
                      type="button"
                      title={expandedPaneId === pane.id ? 'Restore pane' : 'Zoom pane'}
                      aria-label={expandedPaneId === pane.id ? 'Restore pane' : 'Zoom pane'}
                      onClick={() => onZoomPane(pane.id)}
                    >
                      {expandedPaneId === pane.id ? <Minimize2 /> : <Maximize2 />}
                    </button>
                  ) : null}
                  {showCloseButton ? (
                    <button
                      type="button"
                      title={closeLabel}
                      aria-label={closeLabel}
                      className={paneCount === 1 ? 'ra-pane-action-on-hover' : undefined}
                      onClick={() => {
                        if (removeFromSplit) {
                          removeFromSplit()
                        } else if (paneCount > 1) {
                          // Inner panes share one tab. Zoom its sibling without stopping either PTY.
                          const other = panes.find((item) => item.id !== pane.id)
                          if (other) {
                            onZoomPane(other.id)
                          }
                        } else {
                          onClosePane(pane.id)
                        }
                      }}
                    >
                      <X />
                    </button>
                  ) : null}
                </div>
              </>
            )}
          </TerminalPaneHeaderDropSurface>
        )
      })}
    </div>
  )
}
