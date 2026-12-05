import type { PaneTitleOverlayRect } from './pane-title-overlay-rects'
import { ImeInput } from '@/lib/text-input/ime/ime-text-field'
import { useLayoutEffect, type CSSProperties, type RefObject } from 'react'
import {
  Copy,
  Maximize2,
  MessageSquarePlus,
  RotateCcw,
  Minimize2,
  SquareSplitHorizontal,
  SquareSplitVertical,
  SquareTerminal,
  X
} from 'lucide-react'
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
import { useAppStore } from '@/store'
import { useWorktreeMap } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { agentRowDisplayDotState } from '@/lib/agent-status/presentation/agent-row-dot-state'
import { RaAgentTile, raNeedsYou, raProgramName, raShortPath } from '../../ra-board/RaAgentMark'
import { NativeChatSettingsButton } from '../../native-chat/appearance/NativeChatSettingsButton'
import { copyTerminalPaneMenuSelection } from '../clipboard/terminal-pane-menu-copy-actions'
import { resolveAgentRowState } from '../../../../../shared/agent-status/presentation/agent-row-decay-state'
import { useNow } from '@/hooks/use-now'
import type { PaneCwdMap } from '../layout/split/resolve-split-cwd'

type TerminalPaneHeaderOverlayProps = {
  tabId: string
  worktreeId: string
  cwd: string
  homePath?: string | null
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
  /** True for native chat’s return-to-terminal control; entering chat uses the conversation action. */
  canShowTerminal?: boolean
  /** Flip the active pane from the native chat view back to the terminal. */
  onShowTerminal?: () => void
  canContinueAgentSessionInNewSession?: boolean
  onContinueAgentSessionInNewSession?: (pane: ManagedPane) => void
  onRemoveTitle: (paneId: number) => void
  onSplitPane: (pane: ManagedPane, direction: 'vertical' | 'horizontal') => void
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
  homePath,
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
  canShowTerminal,
  onShowTerminal,
  canContinueAgentSessionInNewSession,
  onContinueAgentSessionInNewSession,
  onRemoveTitle,
  onSplitPane,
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
        const closeLabel = terminalPaneCloseLabel(paneCount, t)
        const showCloseButton = canCloseTerminalPane({ paneCount, showSplitButton, isTabPinned })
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
                <PaneIdentity
                  pane={pane}
                  tabId={tabId}
                  worktreeId={worktreeId}
                  cwd={cwd}
                  paneCwdRef={paneCwdRef}
                  homePath={homePath}
                  branch={branch}
                  diff={diff}
                  title={title}
                  onRename={() => onStartRename(pane.id)}
                />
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
                  {showSplitButton ? (
                    <>
                      <button
                        type="button"
                        title="Split right"
                        aria-label="Split right"
                        onClick={() => onSplitPane(pane, 'vertical')}
                      >
                        <SquareSplitVertical />
                      </button>
                      <button
                        type="button"
                        title="Split down"
                        aria-label="Split down"
                        onClick={() => onSplitPane(pane, 'horizontal')}
                      >
                        <SquareSplitHorizontal />
                      </button>
                    </>
                  ) : null}
                  <button
                    type="button"
                    title="Copy selection"
                    aria-label="Copy selection"
                    onClick={() => void copyTerminalPaneMenuSelection(pane)}
                  >
                    <Copy />
                  </button>
                  {canContinueAgentSessionInNewSession && isActivePane ? (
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
                      onClick={() => onClosePane(pane.id)}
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

function PaneIdentity({
  pane,
  tabId,
  worktreeId,
  cwd,
  homePath,
  paneCwdRef,
  branch,
  diff,
  title,
  onRename
}: {
  pane: ManagedPane
  tabId: string
  worktreeId: string
  cwd: string
  homePath?: string | null
  paneCwdRef: RefObject<PaneCwdMap>
  branch?: string
  diff?: { added: number; removed: number } | null
  title?: string
  onRename: () => void
}): React.JSX.Element {
  const key = makePaneKey(tabId, pane.leafId)
  const entry = useAppStore((s) => s.agentStatusByPaneKey[key])
  const foreground = useAppStore((s) => s.paneForegroundAgentByPaneKey[key])
  const tab = useAppStore((s) =>
    s.tabsByWorktree[worktreeId]?.find((candidate) => candidate.id === tabId)
  )
  const now = useNow(15_000)
  const path = paneCwdRef.current.get(pane.id)?.cwd ?? cwd
  const agent = foreground?.shellForeground
    ? null
    : (foreground?.agent ??
      entry?.agentType ??
      (tab?.agentLaunchPane?.leafId === pane.leafId && !tab.agentLaunchPane.outcome
        ? tab.launchAgent
        : null))
  const state =
    entry && agent
      ? agentRowDisplayDotState({ entry, state: resolveAgentRowState(entry, now, true) })
      : 'idle'
  const name = raProgramName(agent)
  const needs = raNeedsYou(state)
  const pathTooltip = [
    path,
    branch,
    diff && (diff.added || diff.removed) ? '+' + diff.added + ' / -' + diff.removed : null
  ]
    .filter(Boolean)
    .join('\n')
  useLayoutEffect(() => {
    const setHovered = (hovered: boolean): void => {
      pane.container
        .closest('.pane-manager-root')
        ?.parentElement?.querySelector(`.ra-pane-header[data-ra-pane-id="${pane.id}"]`)
        ?.toggleAttribute('data-ra-hovered', hovered)
    }
    const enter = (): void => setHovered(true)
    const leave = (): void => setHovered(false)
    pane.container.addEventListener('pointerenter', enter)
    pane.container.addEventListener('pointerleave', leave)
    return () => {
      leave()
      pane.container.removeEventListener('pointerenter', enter)
      pane.container.removeEventListener('pointerleave', leave)
    }
  }, [pane.container, pane.id])
  return (
    <>
      <RaAgentTile agent={agent} size={16} />
      {title ? (
        <button
          className="ra-pane-program"
          type="button"
          title={title}
          aria-label={'Edit pane title: ' + title}
          onClick={onRename}
        >
          {name}
        </button>
      ) : (
        <span className="ra-pane-program">{name}</span>
      )}
      {path ? (
        <span className="ra-pane-path" title={pathTooltip}>
          {raShortPath(path, homePath)}
        </span>
      ) : null}
      {needs ? <span className="ra-needs-dot" role="img" aria-label="Needs you" /> : null}
      <span className="ra-pane-spacer" />
    </>
  )
}
