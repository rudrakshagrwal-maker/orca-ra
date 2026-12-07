import { memo, useState } from 'react'
import { Ellipsis } from 'lucide-react'
import type { AgentDotState } from '@/components/AgentStateDot'
import { RaAgentTile, raProgramName, raShortPath } from '@/components/ra-board/RaAgentMark'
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
  agentType?: string
  statusCard?: { age: string; action?: string }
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
  statusCard
}: Props): React.JSX.Element {
  const needsYou = dotState === 'blocked' || dotState === 'waiting' || dotState === 'permission'
  const [menuOpen, setMenuOpen] = useState(false)
  const name = needsYou && question ? question : raProgramName(agentType)
  const tooltip = [displayLabel, workspaceName, path].filter(Boolean).join(' / ')
  const canToggleWorkers = Boolean(childAgentCount && onToggleChildAgents)
  return (
    <div
      className="ra-agent-row"
      data-current={highlighted || undefined}
      data-muted={asleep || dotState === 'done' || activationDisabled || undefined}
      data-status-card={statusCard ? '' : undefined}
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
        <RaAgentTile agent={agentType} size={18} />
        {statusCard ? (
          <span className="ra-status-copy">
            <span className="ra-agent-title">{displayLabel}</span>
            <span className="ra-agent-path">{workspaceName}</span>
            {statusCard.action ? (
              <span className="ra-status-action" title={statusCard.action}>
                {statusCard.action}
              </span>
            ) : null}
          </span>
        ) : (
          <>
            <span className="ra-agent-title">{name}</span>
            {path && name !== question ? (
              <span className="ra-agent-path">{raShortPath(path)}</span>
            ) : null}
          </>
        )}
        {isUnvisited && !needsYou ? <span className="sr-only">Unread</span> : null}
        {needsYou ? <span className="ra-needs-dot" role="img" aria-label="Needs you" /> : null}
      </button>
      {statusCard ? <span className="ra-status-age">{statusCard.age}</span> : null}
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
