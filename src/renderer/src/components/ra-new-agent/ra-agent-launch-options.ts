import { FORK_TUI_AGENTS } from '../../../../shared/agent-launch/catalog/tui-agent'
import { TUI_AGENT_DISPLAY_NAMES } from '../../../../shared/agent-launch/catalog/tui-agent-display-names'

export const RA_AGENT_LAUNCH_OPTIONS = [
  ...FORK_TUI_AGENTS.map((id) => ({ id, label: TUI_AGENT_DISPLAY_NAMES[id] })),
  { id: 'terminal', label: 'Terminal' }
] as const
