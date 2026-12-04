import type { AgentChildWorkKind } from './agent-status/child-work/agent-status-child-work'
import { getCommandTokenPathBasename, getFirstCommandToken } from './command-token-scanner'

const BACKGROUND_COMMAND_AGENTS = new Map([
  ['agy', 'antigravity'],
  ['codex', 'codex'],
  ['claude', 'claude'],
  ['gemini', 'gemini'],
  ['hermes', 'hermes'],
  ['dsh', 'dsh']
])
const BACKGROUND_COMMAND_AGENT_TYPES = new Set(BACKGROUND_COMMAND_AGENTS.values())

export function claudeBackgroundCommandAgent(command: unknown): string | undefined {
  if (typeof command !== 'string') {
    return undefined
  }
  const executable = getCommandTokenPathBasename(getFirstCommandToken(command))
    .toLowerCase()
    .replace(/\.(?:exe|cmd|bat|ps1)$/, '')
  return BACKGROUND_COMMAND_AGENTS.get(executable)
}

export function claudeBackgroundCommandRowAgentType(agentType: string | undefined): string {
  return agentType && BACKGROUND_COMMAND_AGENT_TYPES.has(agentType) ? agentType : 'shell'
}

/** Claude OSC reports omit task type. Shell task IDs use b plus eight task ID characters. */
export function isClaudeShellTaskId(id: string): boolean {
  return /(?:^|\/)b[a-z0-9]{8}$/.test(id)
}

/** Share SDK local_agent/local_bash/monitor and hook subagent/teammate/shell classification so both lanes agree which tasks are agents. */
export function classifyClaudeBackgroundTaskKind(taskType: unknown): AgentChildWorkKind {
  switch (taskType) {
    case 'local_agent':
    case 'local_subagent':
    case 'subagent':
    case 'teammate':
      return 'agent'
    case 'local_workflow':
      return 'workflow'
    case 'local_bash':
    case 'shell':
    case 'background_shell':
      return 'command'
    case 'monitor':
      return 'monitor'
    default:
      return 'unknown'
  }
}
