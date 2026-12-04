import { memo, useCallback, type MouseEvent } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { AgentStateDot, type AgentDotState } from '@/components/AgentStateDot'
import { RaAgentTile } from '@/components/ra-board/RaAgentMark'
import type { DashboardAgentRow } from '@/components/dashboard/useDashboardData'
import { useNowSnapshot } from '@/hooks/use-now'
import { formatCompactDuration } from '../../../../shared/agent-status/presentation/agent-row-decay-state'

type Props = {
  agent?: DashboardAgentRow
  displayLabel: string
  dotState?: AgentDotState
  dotTooltipLabel?: string
  highlighted: boolean
  isUnvisited?: boolean
  now?: number
  workspaceName?: string
  activationDisabled?: boolean
  childAgentCount?: number
  childAgentsExpanded?: boolean
  onToggleChildAgents?: (event: MouseEvent) => void
  onActivate: (event: MouseEvent) => void
  onRetire?: (event: MouseEvent) => void
  asleep?: boolean
  question?: string
  timestamp?: number
  dragTabId?: string
  agentType?: string
  toolName?: string
}

function SidebarAgentAge({ timestamp, now }: { timestamp: number; now?: number }) {
  const format = useCallback(
    (clock: number) => {
      const elapsed = Math.max(0, clock - timestamp)
      return elapsed < 60_000 ? 'now' : formatCompactDuration(elapsed)
    },
    [timestamp]
  )
  const age = useNowSnapshot(30_000, format, now === undefined)
  return <span className="ra-agent-age">{now === undefined ? age : format(now)}</span>
}

export const SidebarAgentTreeRow = memo(function SidebarAgentTreeRow({
  agent,
  agentType,
  displayLabel,
  dotState,
  highlighted,
  isUnvisited,
  now,
  workspaceName,
  activationDisabled,
  childAgentCount,
  childAgentsExpanded,
  onToggleChildAgents,
  onActivate,
  onRetire,
  asleep,
  question,
  timestamp,
  dragTabId,
  toolName: currentTool
}: Props): React.JSX.Element {
  const type = agentType ?? agent?.agentType
  const brand =
    type === 'claude' || type === 'claude-agent-teams' || type === 'openclaude'
      ? 'claude'
      : type === 'codex'
        ? 'codex'
        : type === 'antigravity' || type === 'agy'
          ? 'antigravity'
          : 'terminal'
  const marker = timestamp ?? agent?.entry.updatedAt
  const needsYou = dotState === 'blocked' || dotState === 'waiting' || dotState === 'permission'
  const detail = agent?.childRow?.detail
  const toolName =
    currentTool ?? (detail?.kind === 'operation' ? detail.toolName : agent?.entry.toolName)
  return (
    <>
      <div
        className="ra-agent-row"
        data-current={highlighted || undefined}
        data-needs-you={needsYou || undefined}
        data-muted={asleep || dotState === 'done' || activationDisabled || undefined}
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
          title={workspaceName ? `${displayLabel} · ${workspaceName}` : displayLabel}
        >
          <RaAgentTile agent={brand} />
          {isUnvisited ? <span className="ra-agent-unread" aria-label="Unread" /> : null}
          <span className="ra-agent-title">{displayLabel}</span>
        </button>
        {childAgentCount && onToggleChildAgents ? (
          <button
            type="button"
            className="ra-agent-fold"
            aria-expanded={childAgentsExpanded}
            aria-label={`${childAgentsExpanded ? 'Hide' : 'Show'} ${childAgentCount} ${childAgentCount === 1 ? 'worker' : 'workers'}`}
            onClick={onToggleChildAgents}
          >
            <ChevronRight size={9} aria-hidden="true" />
            {childAgentCount}
          </button>
        ) : null}
        {dotState ? (
          <AgentStateDot
            state={dotState}
            toolName={toolName}
            asleep={asleep}
            size="md"
            tooltipSide="left"
          />
        ) : null}
        <span className="ra-agent-tail">
          {marker && marker > 0 ? <SidebarAgentAge timestamp={marker} now={now} /> : null}
          {onRetire ? (
            <button
              type="button"
              className="ra-agent-retire"
              aria-label="Retire agent"
              title="Retire agent"
              onClick={onRetire}
            >
              <Check size={12} />
            </button>
          ) : null}
        </span>
      </div>
      {question && needsYou ? (
        <button type="button" className="ra-agent-question" title={question} onClick={onActivate}>
          {question}
        </button>
      ) : null}
    </>
  )
})
