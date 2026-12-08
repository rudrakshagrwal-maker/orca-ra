import { setTimeout as delay } from 'node:timers/promises'
import { AGENT_PROMPT_POST_PASTE_SUBMIT_DELAY_MS } from '../../shared/agent-launch/startup/agent-prompt-injection'
import type {
  RuntimeTerminalAgentStatus,
  RuntimeTerminalSend
} from '../../shared/runtime-terminal-contracts'
import { wrapTerminalBracketedPasteText } from '../../shared/terminal/input/terminal-bracketed-paste-text'
import type { RuntimeClient } from '../runtime-client'
import { RuntimeClientError } from '../runtime/types'

export async function sendAgentPrompt(client: RuntimeClient, terminal: string, text: string) {
  const checkReady = async () => {
    const {
      result: { agentStatus }
    } = await client.call<{ agentStatus: RuntimeTerminalAgentStatus }>('terminal.agentStatus', {
      terminal
    })
    if (agentStatus.status === 'permission' || !agentStatus.isRunningAgent) {
      throw new RuntimeClientError(
        'agent_not_ready',
        'This pane does not have an agent ready to receive text.'
      )
    }
  }
  const send = async (input: { text: string } | { enter: true }) => {
    const { result } = await client.call<{ send: RuntimeTerminalSend }>('terminal.send', {
      terminal,
      ...input,
      requireAgentStatus: 'sendable',
      requireWriteSettlement: true,
      client: { id: 'orca-cli', type: 'desktop' }
    })
    if (!result.send.accepted) {
      throw new RuntimeClientError(
        'agent_send_refused',
        result.send.refusedReason ?? 'The terminal refused the input.'
      )
    }
  }
  await checkReady()
  await send({ text: wrapTerminalBracketedPasteText(text) })
  // Match Orca's guarded paste and submit flow so a permission prompt cannot take the Enter key.
  await delay(AGENT_PROMPT_POST_PASTE_SUBMIT_DELAY_MS)
  try {
    await checkReady()
    await send({ enter: true })
  } catch (error) {
    throw new RuntimeClientError(
      'agent_submit_unconfirmed',
      'Orca pasted the text but could not confirm submission. Read the agent before retrying.',
      { reason: error instanceof Error ? error.message : String(error) }
    )
  }
  return { id: terminal, submitted: true }
}
