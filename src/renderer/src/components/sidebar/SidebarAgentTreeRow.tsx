import { memo, useState } from 'react'
import { Ellipsis, X } from 'lucide-react'
import { AgentStateDot, type AgentDotState } from '@/components/AgentStateDot'
import {
  RaAgentTile,
  RaPaneIconStack,
  raNeedsYou,
  raShortPath
} from '@/components/ra-board/RaAgentMark'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'

type Props = {
  displayLabel: string
  dotState?: AgentDotState
  highlighted: boolean
  isUnvisited?: boolean
  workspaceName?: string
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
  agentType?: string
  activity?: { status: string; age: string }
}

export const SidebarAgentTreeRow = memo(function SidebarAgentTreeRow({
  agentType,
  displayLabel,
  dotState,
  highlighted,
  isUnvisited,
  workspaceName,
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
  activity
}: Props): React.JSX.Element {
  const needsYou = dotState !== undefined && raNeedsYou(dotState)
  const [menuOpen, setMenuOpen] = useState(false)
  const tooltip = [displayLabel, workspaceName, path, question].filter(Boolean).join('\n')
  const canToggleWorkers = Boolean(childAgentCount && onToggleChildAgents)
  return (
    <div
      className="ra-agent-row"
      data-current={highlighted || undefined}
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
        <span className="ra-agent-icon">
          <RaPaneIconStack tabId={dragTabId} paneKey={paneKey}>
            <RaAgentTile agent={agentType} size={15} />
          </RaPaneIconStack>
          {needsYou || (!activity && isUnvisited) ? (
            <span
              className="ra-needs-dot"
              role="img"
              aria-label={needsYou ? 'Needs you' : 'Unread'}
            />
          ) : null}
        </span>
        <span className="ra-agent-copy">
          <span className="ra-agent-line">
            <span className="ra-agent-title">{displayLabel}</span>
            {!activity && path ? <span className="ra-agent-path">{raShortPath(path)}</span> : null}
          </span>
          {activity ? (
            <span className="ra-activity-meta">
              <span>{activity.status}</span>
              <span>{activity.age}</span>
            </span>
          ) : null}
        </span>
      </button>
      {!activity && dotState && !needsYou && dotState !== 'idle' ? (
        <AgentStateDot state={dotState} className="ra-row-state" />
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
          {canToggleWorkers ? (
            <DropdownMenuItem onSelect={onToggleChildAgents}>
              {childAgentsExpanded ? 'Hide workers' : 'Show workers'}
            </DropdownMenuItem>
          ) : null}
          {onRetire ? <DropdownMenuItem onSelect={onRetire}>Retire agent</DropdownMenuItem> : null}
          {onClose ? <DropdownMenuItem onSelect={onClose}>Close session</DropdownMenuItem> : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
})
