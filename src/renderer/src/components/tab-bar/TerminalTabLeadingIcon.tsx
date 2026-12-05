import { AgentStateDot } from '@/components/AgentStateDot'
import { RaAgentTile } from '../ra-board/RaAgentMark'
import { ShellIcon } from './shell-icons'
import type { TerminalAgent } from '../../../../shared/agent-status/identity/terminal-agent'
import {
  terminalTabActivityToAgentDotState,
  type TerminalTabActivityStatus
} from './terminal-tab-activity-status'

export function TerminalTabLeadingIcon({
  agent,
  activityStatus,
  showUnreadActivity,
  shell,
  progress,
  toolName
}: {
  agent: TerminalAgent | null
  activityStatus: TerminalTabActivityStatus
  showUnreadActivity: boolean
  shell?: string
  progress?: number
  toolName?: string
}): React.JSX.Element {
  const state = terminalTabActivityToAgentDotState(activityStatus) ?? (agent ? 'idle' : null)
  return (
    <span
      className="ra-tab-glyph"
      data-testid={state ? 'tab-agent-activity-indicator' : undefined}
      data-agent-activity-status={activityStatus}
    >
      {agent ? <RaAgentTile agent={agent} size={14} /> : <ShellIcon shell={shell} size={13} />}
      {state === 'permission' || state === 'waiting' || state === 'blocked' ? (
        <span className="ra-needs-dot" aria-label="Needs you" />
      ) : state && state !== 'idle' ? (
        <AgentStateDot
          state={state}
          size="sm"
          title={null}
          className="ra-agent-glyph"
          toolName={toolName}
          progress={progress}
        />
      ) : null}
      {showUnreadActivity ? (
        <span className="ra-tab-unread" data-testid="tab-activity-bell" aria-label="Unread" />
      ) : null}
    </span>
  )
}
