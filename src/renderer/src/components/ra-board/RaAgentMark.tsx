import { Globe, SquareTerminal } from 'lucide-react'
import { useId } from 'react'
import { AgentStateDot, type AgentDotState } from '../AgentStateDot'
import type { AgentStatusEntry } from '../../../../shared/agent-status/contracts/agent-status-types'
import { formatAgentToolPreview } from '@/lib/agent-status/presentation/agent-row-tool-preview'
import { parseAskFromStatus } from '../../../../shared/native-chat/input/native-chat-ask'
import { parseNativeChatApprovalEnvelope } from '../../../../shared/native-chat/input/native-chat-approval-envelope'
import './ra-main.css'

export function RaAgentTile({ agent }: { agent?: string | null }): React.JSX.Element {
  const gradientId = useId()
  return (
    <span className="ra-brand-tile" data-brand={agent} aria-hidden="true">
      {agent === 'claude' ? (
        <svg viewBox="0 0 14 14" fill="currentColor">
          <path d="m7 .8.9 4.3L12 3 8.9 6.3l4.3.7-4.3.9L12 11l-4.1-2.1L7 13.2l-.9-4.3L2 11l3.1-3.1L.8 7l4.3-.7L2 3l4.1 2.1Z" />
        </svg>
      ) : agent === 'codex' ? (
        <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="m7 1.4 4.9 2.8v5.6L7 12.6l-4.9-2.8V4.2ZM5 5.6 6.6 7 5 8.4m2.6.2h1.8" />
        </svg>
      ) : agent === 'antigravity' ? (
        <svg viewBox="0 0 14 14" fill="none">
          <defs>
            <linearGradient id={gradientId}>
              <stop stopColor="#4f8ef7" />
              <stop offset=".5" stopColor="#3ccf91" />
              <stop offset="1" stopColor="#f6c344" />
            </linearGradient>
          </defs>
          <path
            d="M2.5 11.5C3.5 6 5 3 7 3s3.5 3 4.5 8.5"
            stroke={`url(#${gradientId})`}
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      ) : agent === 'browser' ? (
        <Globe />
      ) : (
        <SquareTerminal />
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
