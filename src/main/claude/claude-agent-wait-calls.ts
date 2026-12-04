import { claudeBackgroundCommandAgent } from '../../shared/claude-background-task-kind'
import { BoundedMap } from '../../shared/bounded-map'
import { runsOrcaOrchestrationWait } from '../../shared/orca-cli-invocations'
import {
  claudeRecord,
  claudeToolUses,
  readClaudeMessageEnvelope
} from './structured/journal/claude-structured-item-translation'

/** Bash identity and worker-wait evidence, keyed by tool use until the task starts. */
export class ClaudeAgentWaitCalls {
  private readonly pending = new BoundedMap<
    string,
    { awaitsAgents: boolean; agentType?: string }
  >({ maxEntries: 256 })

  observe(message: Record<string, unknown>): void {
    const envelope = readClaudeMessageEnvelope(message)
    for (const tool of envelope ? claudeToolUses(envelope) : []) {
      const command = claudeRecord(tool.input)?.command
      if (typeof command === 'string' && tool.name === 'Bash') {
        this.pending.set(tool.id, {
          awaitsAgents: runsOrcaOrchestrationWait(command),
          agentType: claudeBackgroundCommandAgent(command)
        })
      }
    }
  }

  take(toolUseId: string | undefined) {
    if (toolUseId === undefined) {
      return undefined
    }
    const call = this.pending.get(toolUseId)
    this.pending.delete(toolUseId)
    return call
  }

  clear(): void {
    this.pending.clear()
  }
}
