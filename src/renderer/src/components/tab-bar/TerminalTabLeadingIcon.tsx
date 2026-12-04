import { AgentStateDot } from '@/components/AgentStateDot'
import { SquareTerminal } from 'lucide-react'
import type { TerminalAgent } from '../../../../shared/agent-status/identity/terminal-agent'
import {
  terminalTabActivityToAgentDotState,
  type TerminalTabActivityStatus
} from './terminal-tab-activity-status'

export function TerminalTabLeadingIcon({
  agent,
  activityStatus,
  showUnreadActivity,
  toolName
}: {
  agent: TerminalAgent | null
  activityStatus: TerminalTabActivityStatus
  showUnreadActivity: boolean
  toolName?: string
}): React.JSX.Element {
  const state = terminalTabActivityToAgentDotState(activityStatus) ?? (agent ? 'idle' : null)
  return (
    <span
      className="ra-tab-glyph"
      data-testid={state ? 'tab-agent-activity-indicator' : undefined}
      data-agent-activity-status={activityStatus}
    >
      {state ? (
        <AgentStateDot
          state={state}
          size="sm"
          title={null}
          className="ra-agent-glyph"
          toolName={toolName}
        />
      ) : (
        <SquareTerminal size={12} aria-hidden="true" />
      )}
      {showUnreadActivity ? (
        <span className="ra-tab-unread" data-testid="tab-activity-bell" aria-label="Unread" />
      ) : null}
    </span>
  )
}
