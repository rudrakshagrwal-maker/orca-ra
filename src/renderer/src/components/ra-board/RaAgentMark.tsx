import { Globe, SquareTerminal } from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { AgentStateDot, type AgentDotState } from '../AgentStateDot'
import type { AgentStatusEntry } from '../../../../shared/agent-status/contracts/agent-status-types'
import { isIconAgentType } from '../../../../shared/agent-status/presentation/agent-type-icon-agent'
import { formatAgentToolPreview } from '@/lib/agent-status/presentation/agent-row-tool-preview'
import { parseAskFromStatus } from '../../../../shared/native-chat/input/native-chat-ask'
import { parseNativeChatApprovalEnvelope } from '../../../../shared/native-chat/input/native-chat-approval-envelope'
import { formatAgentTypeLabel } from '../../../../shared/agent-status/presentation/agent-type-label'
import { collapseHomePath } from '../../../../shared/bundled-skill-locations'
import { resolveTildePath } from '../../../../shared/file-links/file-link-path-normalization'
import './ra-main.css'

export function raProgramName(agent?: string | null): string {
  if (agent === 'claude') {
    return 'Claude Code'
  }
  return agent && agent !== 'shell' ? formatAgentTypeLabel(agent) : 'Terminal'
}

export function raShortPath(path: string, homePath?: string | null): string {
  const normalized = path.replaceAll(/\\/g, '/')
  const home = homePath?.replaceAll(/\\/g, '/') ?? resolveTildePath('~/', normalized)
  if (!home) {
    return normalized
  }
  return normalized === home ? '~' : collapseHomePath(normalized, home)
}

export function RaAgentTile({
  agent,
  size = 14
}: {
  agent?: string | null
  size?: number
}): React.JSX.Element {
  const iconAgent = agent === 'agy' ? 'antigravity' : agent
  return (
    <span className="ra-agent-mark" aria-hidden="true">
      {agent === 'browser' ? (
        <Globe size={size} />
      ) : isIconAgentType(iconAgent) ? (
        <AgentIcon agent={iconAgent} size={size} />
      ) : (
        <SquareTerminal size={size} />
      )}
    </span>
  )
}

export function raNeedsYou(state: AgentDotState): boolean {
  return state === 'blocked' || state === 'waiting' || state === 'permission'
}

export function raAgentAction(entry: AgentStatusEntry | undefined, state: AgentDotState): string {
  if (!entry) {
    return ''
  }
  const waiting = raNeedsYou(state)
  if (!waiting && state !== 'working' && state !== 'monitoring') {
    return ''
  }
  if (waiting && entry.interactivePrompt) {
    const question = parseAskFromStatus(entry.interactivePrompt, entry.toolName)?.questions[0]
      ?.question
    const approval = parseNativeChatApprovalEnvelope(
      entry.interactivePrompt,
      entry.agentType
    )?.summary
    if (question || approval) {
      return question ?? approval ?? ''
    }
  }
  return (
    formatAgentToolPreview(entry, waiting ? 'waiting' : 'working') ||
    (waiting ? 'Needs you' : state === 'monitoring' ? 'Monitoring' : 'Working')
  )
}

export function RaAgentGlyph({
  state,
  entry,
  asleep
}: {
  state: AgentDotState
  entry?: Pick<AgentStatusEntry, 'toolName'>
  asleep?: boolean
}): React.JSX.Element {
  return (
    <AgentStateDot
      state={state}
      size="md"
      className="ra-agent-glyph"
      toolName={entry?.toolName}
      asleep={asleep}
    />
  )
}
