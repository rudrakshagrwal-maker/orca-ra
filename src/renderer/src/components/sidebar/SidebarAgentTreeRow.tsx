import { memo, useState } from 'react'
import { ChevronDown, Ellipsis, X } from 'lucide-react'
import { AgentStateDot, agentStateLabel, type AgentDotState } from '@/components/AgentStateDot'
import type { SidebarActivityStatus } from './sidebar-agent-list'
import { RaAgentTile, RaPaneIconStack, raNeedsYou } from '@/components/ra-board/RaAgentMark'
import CacheTimer, { usePromptCacheCountdownForPane } from './workspace-card/activity/CacheTimer'
import { CopyTabIdMenuItem } from '../tab-bar/CopyTabIdMenuItem'
import { parsePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { useAppStore } from '@/store'
import type { ExecutionHostId } from '../../../../shared/execution-host'
import { AgentCheckpointsDialog } from './AgentCheckpointsDialog'
import { useTerminalUsagePause } from '../terminal-pane/agent-status/terminal-usage-pause'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'

type Props = {
  displayLabel: string
  terminalTitle?: string
  dotState?: AgentDotState
  highlighted: boolean
  isUnvisited?: boolean
  isWorker?: boolean
  workspaceName?: string
  worktreeName?: string
  path?: string
  activationDisabled?: boolean
  childAgentCount?: number
  childAgentsExpanded?: boolean
  onToggleChildAgents?: () => void
  onActivate: (event?: React.MouseEvent) => void
  onRetire?: () => void
  onClose?: () => void
  asleep?: boolean
  question?: string
  dragTabId?: string
  paneKey?: string
  cachePaneKey?: string
  checkpointWorktreeId?: string
  checkpointHostId?: ExecutionHostId
  agentType?: string
  activity?: { status: SidebarActivityStatus; age: string; session?: string; message?: string }
}

export const SidebarAgentTreeRow = memo(function SidebarAgentTreeRow({
  agentType,
  displayLabel,
  terminalTitle,
  dotState,
  highlighted,
  isUnvisited,
  isWorker,
  workspaceName,
  worktreeName,
  path,
  activationDisabled,
  childAgentCount,
  childAgentsExpanded,
  onToggleChildAgents,
  onActivate,
  onRetire,
  onClose,
  asleep,
  question,
  dragTabId,
  paneKey,
  cachePaneKey,
  checkpointWorktreeId,
  checkpointHostId,
  activity
}: Props): React.JSX.Element {
  const usagePause = useTerminalUsagePause(paneKey)
  const needsYou = !usagePause && dotState !== undefined && raNeedsYou(dotState)
  const cacheTimer = usePromptCacheCountdownForPane(
    cachePaneKey ?? '',
    Boolean(cachePaneKey && !activationDisabled && agentType === 'claude')
  )
  const [menuOpen, setMenuOpen] = useState(false)
  const [checkpointsOpen, setCheckpointsOpen] = useState(false)
  const tooltip = [
    terminalTitle ?? displayLabel,
    workspaceName,
    worktreeName,
    path,
    usagePause ?? (dotState && agentStateLabel(dotState)),
    question
  ]
    .filter(Boolean)
    .join('\n')
  const canToggleWorkers = Boolean(childAgentCount && onToggleChildAgents)
  return (
    <div
      className="ra-agent-row"
      data-current={highlighted || undefined}
      data-exited={activationDisabled || undefined}
      data-muted={asleep || dotState === 'done' || activationDisabled || undefined}
      data-activity={activity ? '' : undefined}
      onContextMenu={(event) => {
        event.preventDefault()
        setMenuOpen(true)
      }}
    >
      <button
        type="button"
        className="ra-agent-pick"
        draggable={!!dragTabId}
        onDragStart={
          dragTabId
            ? (event) => {
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('application/x-orca-agent', dragTabId)
              }
            : undefined
        }
        onClick={onActivate}
        disabled={activationDisabled}
        aria-current={highlighted || undefined}
        title={tooltip}
      >
        {isWorker ? (
          <svg className="ra-worker-branch" viewBox="0 0 12 16" aria-hidden="true">
            <path d="M1 0 V7 A7 7 0 0 0 8 14 H11" />
            <path d="M1 0 V7 A7 7 0 0 0 8 14 H11" pathLength={1} />
          </svg>
        ) : null}
        <span className="ra-agent-icon">
          <RaPaneIconStack tabId={dragTabId} paneKey={paneKey}>
            <RaAgentTile agent={agentType} size={15} />
          </RaPaneIconStack>
          {needsYou || (!usagePause && !activity && isUnvisited) ? (
            <span
              className={needsYou ? 'ra-needs-dot' : 'ra-needs-dot ra-unread-dot'}
              role="img"
              aria-label={needsYou ? 'Needs you' : 'Unread'}
            />
          ) : null}
        </span>
        <span className="ra-agent-copy">
          <span className="ra-agent-line">
            <span className="ra-agent-title">
              {/* RA 9 Dec: the row names the session (never a shell path); the icon names the agent. */}
              {terminalTitle &&
              terminalTitle !== 'Untitled session' &&
              !/\.exe$|^[a-z]:[\\/]/i.test(terminalTitle)
                ? terminalTitle
                : displayLabel}
            </span>
            {usagePause ? <span className="ra-usage-pause">{usagePause}</span> : null}
            {worktreeName ? <span className="ra-agent-worktree">{worktreeName}</span> : null}
          </span>
          {!usagePause && activity ? (
            <span className="ra-activity-meta">
              <span data-activity-status={activity.session ? undefined : activity.status}>
                {activity.session ?? activity.status}
              </span>
              <span>{activity.age}</span>
            </span>
          ) : null}
          {!usagePause && activity?.message ? (
            <span className="ra-activity-message" title={activity.message}>
              {activity.message}
            </span>
          ) : null}
        </span>
      </button>
      {!usagePause && cacheTimer ? (
        <CacheTimer {...cacheTimer} className="ra-sidebar-cache-timer" />
      ) : null}
      {!usagePause && !activity && dotState === 'working' ? (
        <AgentStateDot state="working" size="md" className="ra-row-state" />
      ) : null}
      {canToggleWorkers ? (
        <button
          type="button"
          className="ra-worker-toggle"
          aria-expanded={childAgentsExpanded}
          aria-label={`${childAgentsExpanded ? 'Hide' : 'Show'} workers for ${terminalTitle ?? displayLabel}`}
          onClick={onToggleChildAgents}
        >
          <ChevronDown size={12} aria-hidden="true" />
        </button>
      ) : null}
      {onClose ? (
        <button
          type="button"
          className="ra-agent-close"
          onClick={onClose}
          aria-label={`Close ${displayLabel}`}
        >
          <X size={13} />
        </button>
      ) : null}
      <DropdownMenu modal={false} open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="ra-agent-menu"
            aria-label={`Actions for ${displayLabel}`}
          >
            <Ellipsis size={15} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onActivate()} disabled={activationDisabled}>
            Open session
          </DropdownMenuItem>
          {path ? (
            <DropdownMenuItem onSelect={() => void navigator.clipboard.writeText(path)}>
              Copy path
            </DropdownMenuItem>
          ) : null}
          {/* RA 7 Dec: same Copy Tab ID as the tab bar, so a sidebar row can be handed to the CLI or Hermes. */}
          {dragTabId ? (
            <CopyTabIdMenuItem inset={false} unifiedTabId={resolveUnifiedTabId(dragTabId)} />
          ) : null}
          {checkpointWorktreeId && cachePaneKey ? (
            <DropdownMenuItem onSelect={() => setCheckpointsOpen(true)}>
              Checkpoints
            </DropdownMenuItem>
          ) : null}
          {canToggleWorkers ? (
            <DropdownMenuItem onSelect={onToggleChildAgents}>
              {childAgentsExpanded ? 'Hide workers' : 'Show workers'}
            </DropdownMenuItem>
          ) : null}
          {onRetire ? <DropdownMenuItem onSelect={onRetire}>Retire agent</DropdownMenuItem> : null}
          {onClose ? <DropdownMenuItem onSelect={onClose}>Close session</DropdownMenuItem> : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {checkpointsOpen && checkpointWorktreeId && cachePaneKey ? (
        <AgentCheckpointsDialog
          worktreeId={checkpointWorktreeId}
          hostId={checkpointHostId}
          agent={cachePaneKey}
          onClose={() => setCheckpointsOpen(false)}
        />
      ) : null}
    </div>
  )
})

// Sidebar rows carry a pane key or terminal id; Copy Tab ID wants the unified tab id the tab bar uses.
function resolveUnifiedTabId(id: string): string {
  const terminalId = parsePaneKey(id)?.tabId ?? id
  for (const tabs of Object.values(useAppStore.getState().unifiedTabsByWorktree)) {
    const hit = tabs?.find((tab) => tab.id === terminalId || tab.entityId === terminalId)
    if (hit) {
      return hit.id
    }
  }
  return terminalId
}
