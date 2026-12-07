import { AgentStateDot } from '@/components/AgentStateDot'
import { RaAgentTile, RaPaneIconStack } from '../ra-board/RaAgentMark'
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
  toolName,
  tabId,
  trailingWorking = false
}: {
  agent: TerminalAgent | null
  activityStatus: TerminalTabActivityStatus
  showUnreadActivity: boolean
  shell?: string
  progress?: number
  toolName?: string
  tabId?: string
  trailingWorking?: boolean
}): React.JSX.Element {
  const state = terminalTabActivityToAgentDotState(activityStatus) ?? (agent ? 'idle' : null)
  return (
    <span
      className="ra-tab-glyph"
      data-testid={state ? 'tab-agent-activity-indicator' : undefined}
      data-agent-activity-status={activityStatus}
    >
      <RaPaneIconStack tabId={tabId}>
        {agent ? <RaAgentTile agent={agent} size={14} /> : <ShellIcon shell={shell} size={14} />}
      </RaPaneIconStack>
      {activityStatus === 'permission' ? (
        <span className="ra-needs-dot" aria-label="Needs you" />
      ) : state && state !== 'idle' && !(trailingWorking && state === 'working') ? (
        <AgentStateDot
          state={state}
          size="sm"
          title={null}
          className={state === 'done' ? 'sr-only' : 'ra-agent-glyph'}
          toolName={state === 'working' ? undefined : toolName}
          progress={progress}
        />
      ) : null}
      {showUnreadActivity && activityStatus !== 'permission' ? (
        <span
          className="ra-tab-unread ra-needs-dot ra-unread-dot"
          data-testid="tab-activity-bell"
          aria-label="Unread"
        />
      ) : null}
    </span>
  )
}
