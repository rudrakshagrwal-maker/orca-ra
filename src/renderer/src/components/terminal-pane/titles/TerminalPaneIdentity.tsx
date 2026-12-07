import { useLayoutEffect, useState, type RefObject } from 'react'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'
import { useAppStore } from '@/store'
import { makePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { agentRowDisplayDotState } from '@/lib/agent-status/presentation/agent-row-dot-state'
import { RaAgentTile, raNeedsYou, raProgramName, raShortPath } from '../../ra-board/RaAgentMark'
import { resolveAgentRowState } from '../../../../../shared/agent-status/presentation/agent-row-decay-state'
import { useNow } from '@/hooks/use-now'
import type { PaneCwdMap } from '../layout/split/resolve-split-cwd'

export function TerminalPaneIdentity({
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
  const [exitCode, setExitCode] = useState(pane.container.dataset.ptyExited)
  const pathTooltip = [
    path,
    branch,
    diff && (diff.added || diff.removed) ? `+${diff.added} / -${diff.removed}` : null
  ]
    .filter(Boolean)
    .join('\n')
  useLayoutEffect(() => {
    const updateExit = (): void => setExitCode(pane.container.dataset.ptyExited)
    const observer = new MutationObserver(updateExit)
    observer.observe(pane.container, { attributes: true, attributeFilter: ['data-pty-exited'] })
    updateExit()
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
      observer.disconnect()
      leave()
      pane.container.removeEventListener('pointerenter', enter)
      pane.container.removeEventListener('pointerleave', leave)
    }
  }, [pane.container, pane.id])
  return (
    <>
      <RaAgentTile agent={agent} size={16} />
      <button
        className="ra-pane-program"
        type="button"
        title={title ?? name}
        aria-label={`Edit pane title: ${title ?? name}`}
        onClick={(event) => {
          if (event.detail === 0) {
            onRename()
          }
        }}
        onDoubleClick={onRename}
      >
        {title || name}
      </button>
      {path ? (
        <span className="ra-pane-path" title={pathTooltip}>
          {raShortPath(path, homePath)}
        </span>
      ) : null}
      {needs ? <span className="ra-needs-dot" role="img" aria-label="Needs you" /> : null}
      <span className="ra-pane-spacer" />
      {exitCode !== undefined ? (
        <span className="ra-pane-exited" title={`Exit code ${exitCode}`}>
          Exited
        </span>
      ) : null}
    </>
  )
}
