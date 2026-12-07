import React from 'react'
import { cn } from '@/lib/class-names'
import { translate } from '@/i18n/i18n'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { formatAgentProgressPercent } from '@/components/AgentProgressRing'
import {
  StateIndicatorTooltip,
  type StateIndicatorTooltipSide
} from '@/components/StateIndicatorTooltip'
import type { AgentListStatus } from '../../../shared/agent-status/presentation/agent-list-status'
import './sidebar/ra-sidebar.css'

export type AgentDotState = AgentListStatus

export function agentStateLabel(state: AgentDotState): string {
  const labels = {
    working: 'Working',
    monitoring: 'Monitoring background tasks',
    blocked: 'Blocked',
    waiting: 'Waiting for input',
    interrupted: 'Interrupted',
    failed: 'Failed',
    done: 'Done',
    idle: 'Idle',
    unverifiable: 'No recent update',
    unconfirmed: 'Couldn’t confirm',
    permission: 'Needs attention'
  }
  return translate(`auto.components.AgentStateDot.${state}`, labels[state])
}

export function agentStateProgressLabel(
  state: AgentDotState,
  progress: number | undefined,
  baseLabel = agentStateLabel(state)
): string {
  return progress !== undefined && (state === 'working' || needsYou(state))
    ? `${baseLabel} · ${formatAgentProgressPercent(progress)}`
    : baseLabel
}

function needsYou(state: AgentDotState): boolean {
  return state === 'waiting' || state === 'blocked' || state === 'permission'
}

function workingGlyph(toolName = ''): keyof typeof glyphs {
  const tool = (toolName.split('__').at(-1) ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, '')
  if (/^(read|view|open)(file|lines|notebook)?$/.test(tool)) {
    return 'read'
  }
  if (
    /^(edit|write|update|replace|create|notebookedit|applypatch|multiedit|strreplace)(file|text)?$/.test(
      tool
    )
  ) {
    return 'write'
  }
  if (
    /^(search|grep|rg|glob|find|ls|list|websearch|webfetch)(files|text|dir|directory|code|web)?$/.test(
      tool
    )
  ) {
    return 'search'
  }
  if (/^(bash|shell|exec|execute|run|powershell|terminal)(command|code|script)?$/.test(tool)) {
    return 'run'
  }
  return 'think'
}

const glyphs = {
  think: {
    label: 'Thinking',
    shape: (
      <g fill="currentColor" stroke="none">
        <circle cx="3" cy="7" r="1.45" />
        <circle cx="7" cy="7" r="1.45" />
        <circle cx="11" cy="7" r="1.45" />
      </g>
    )
  },
  read: {
    label: 'Reading',
    shape: (
      <>
        <rect x="2" y="1.5" width="10" height="11" rx="1.5" />
        <path d="M4 4h6" strokeWidth="1.6" />
      </>
    )
  },
  write: {
    label: 'Writing',
    shape: (
      <g fill="currentColor" stroke="none">
        <rect x="2" y="3" width="10" height="1.6" rx=".8" />
        <rect x="2" y="6.2" width="8" height="1.6" rx=".8" />
        <rect x="2" y="9.4" width="6" height="1.6" rx=".8" />
      </g>
    )
  },
  run: {
    label: 'Running code',
    shape: (
      <g strokeWidth="1.4">
        <path d="M2.5 4l3 3-3 3" />
        <path d="M7.5 10.5h4" />
      </g>
    )
  },
  search: {
    label: 'Searching',
    shape: (
      <g strokeWidth="1.3">
        <circle cx="6" cy="6" r="3.6" />
        <path d="M8.7 8.7L12 12" />
      </g>
    )
  },
  ask: {
    label: 'Asking you',
    shape: (
      <g strokeWidth="1.4">
        <path d="M4.8 4.8a2.3 2.3 0 114 1.6c-.9.7-1.8 1.1-1.8 2.3" />
        <circle cx="7" cy="11.4" r=".5" fill="currentColor" />
      </g>
    )
  },
  done: { label: 'Done', shape: <path d="M3 7.2l2.6 2.6L11 4.4" strokeWidth="1.4" /> },
  error: { label: 'Failed', shape: <path d="M4 4l6 6M10 4l-6 6" strokeWidth="1.4" /> },
  sleep: { label: 'Asleep, wakes on focus', shape: <path d="M4 4h4L4 9h4M9 2.5h2.5L9 5h2.5" /> },
  quiet: { label: '', shape: <circle cx="7" cy="7" r="1.3" fill="currentColor" stroke="none" /> }
}

type Props = {
  state: AgentDotState
  size?: 'sm' | 'md'
  className?: string
  title?: string | null
  tooltipSide?: StateIndicatorTooltipSide
  progress?: number
  toolName?: string
  asleep?: boolean
}

export const AgentStateDot = React.memo(function AgentStateDot({
  state,
  size = 'sm',
  className,
  title,
  tooltipSide,
  progress,
  toolName,
  asleep
}: Props): React.JSX.Element {
  useUiLanguageRevision()
  const glyph = needsYou(state)
    ? 'ask'
    : asleep
      ? 'sleep'
      : state === 'done'
        ? 'done'
        : state === 'failed'
          ? 'error'
          : state === 'working' || state === 'monitoring'
            ? workingGlyph(toolName)
            : 'quiet'
  const { label: action, shape } = glyphs[glyph]
  const label = agentStateProgressLabel(state, progress, action || agentStateLabel(state))
  return (
    <StateIndicatorTooltip label={title === undefined ? label : title} side={tooltipSide}>
      <span
        className={cn('ra-state-glyph', size === 'md' ? 'size-3.5' : 'size-3', className)}
        aria-label={label}
        data-glyph={glyph}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 14 14"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
        >
          {shape}
        </svg>
      </span>
    </StateIndicatorTooltip>
  )
})
