import {
  normalizeAgentStatusPayload,
  type ParsedAgentStatusPayload
} from '../../agent-status/contracts/agent-status-types'
import { readFirstString } from '../interactive-tool'
import type { AntigravityChildWork, HookListenerState } from '../listener-state'
import type { AntigravityTranscriptOrigin } from '../pane-provider-session'
import { resolvePrompt, resolveToolState } from '../prompt-fields'
import { extractToolFields, isNewTurnEvent } from '../provider-event-routing'
import { readLastUserPromptFromTranscript } from '../transcript-lines'
import { readAntigravityToolCall } from './antigravity-tool-fields'
import { isAntigravityStopStillBusy } from './antigravity-event-rules'

export function isAntigravityFeedbackTool(toolName: string | undefined): boolean {
  return toolName === 'ask_question' || toolName === 'ask_permission'
}

function isAntigravitySubagentTool(toolName: string | undefined): boolean {
  return (
    toolName === 'invoke_subagent' ||
    toolName === 'send_message' ||
    toolName === 'manage_subagents' ||
    toolName === 'swarm' ||
    toolName === 'swarm_wait' ||
    toolName === 'post_message' ||
    toolName === 'read_board' ||
    toolName === 'run_workflow'
  )
}

/** agy sends a backgrounded run_command's PostToolUse only when the command ends; daemons are never expected to. */
function trackAntigravityBackgroundCommand(
  state: HookListenerState,
  paneKey: string,
  eventName: unknown,
  conversationId: string | undefined,
  hookPayload: Record<string, unknown>
): void {
  const { toolName, toolInputSource } = readAntigravityToolCall(hookPayload)
  const stepIdx = hookPayload.stepIdx
  if (
    toolName !== 'run_command' ||
    !conversationId ||
    typeof stepIdx !== 'number' ||
    (eventName !== 'PreToolUse' && eventName !== 'PostToolUse')
  ) {
    return
  }
  const key = `${conversationId}:${stepIdx}`
  if (eventName === 'PostToolUse') {
    state.antigravityChildWorkByPaneKey.get(paneKey)?.commands?.delete(key)
    return
  }
  const args =
    typeof toolInputSource === 'object' && toolInputSource !== null ? toolInputSource : {}
  if ('IsDaemon' in args && args.IsDaemon === true) {
    return
  }
  const work = antigravityChildWork(state, paneKey)
  work.commands = (work.commands ?? new Set()).add(key)
}

function antigravityChildWork(
  state: HookListenerState,
  paneKey: string
): AntigravityChildWork {
  let work = state.antigravityChildWorkByPaneKey.get(paneKey)
  if (!work) {
    work = {}
    state.antigravityChildWorkByPaneKey.set(paneKey, work)
  }
  return work
}

export function normalizeAntigravityEvent(
  state: HookListenerState,
  eventName: unknown,
  promptText: string,
  paneKey: string,
  hookPayload: Record<string, unknown>,
  transcriptOrigin: AntigravityTranscriptOrigin = 'unknown'
): ParsedAgentStatusPayload | null {
  const transcriptPath = readFirstString(hookPayload, ['transcriptPath', 'transcript_path'])
  const conversationId = readFirstString(hookPayload, ['conversationId', 'conversation_id'])
  const work = state.antigravityChildWorkByPaneKey.get(paneKey)
  const lastStatus = state.lastStatusByPaneKey.get(paneKey)
  const knownRootId =
    work?.subagentParent ??
    (lastStatus?.payload.agentType === 'antigravity' ? lastStatus.providerSession?.id : undefined)
  const parentId = readFirstString(hookPayload, ['parentConversationId', 'parent_conversation_id'])
  const rootId = readFirstString(hookPayload, ['rootConversationId', 'root_conversation_id'])
  if (
    (parentId && parentId !== conversationId) ||
    (rootId && conversationId && rootId !== conversationId) ||
    (transcriptOrigin === 'child' && (!knownRootId || conversationId !== knownRootId)) ||
    (transcriptOrigin === 'unknown' &&
      knownRootId &&
      conversationId &&
      conversationId !== knownRootId &&
      !readFirstString(hookPayload, ['lastUserInput']))
  ) {
    return null
  }
  if (knownRootId && conversationId && conversationId !== knownRootId) {
    state.antigravityChildWorkByPaneKey.delete(paneKey)
  }
  if (eventName === 'PreInvocation') {
    state.antigravityCompletedTranscriptByPaneKey.delete(paneKey)
    const currentWork = state.antigravityChildWorkByPaneKey.get(paneKey)
    if (currentWork) {
      delete currentWork.swarmWaitParked
    }
  } else if (
    transcriptPath &&
    eventName !== 'Stop' &&
    state.antigravityCompletedTranscriptByPaneKey.get(paneKey) === transcriptPath
  ) {
    // Ignore bookkeeping PostToolUse after Stop so finished rows do not resurrect.
    return null
  }

  const toolName = readAntigravityToolCall(hookPayload).toolName
  if (
    conversationId &&
    (eventName === 'PreToolUse' || eventName === 'PostToolUse') &&
    isAntigravitySubagentTool(toolName)
  ) {
    antigravityChildWork(state, paneKey).subagentParent = conversationId
  }
  if (toolName === 'swarm_wait' && (eventName === 'PreToolUse' || eventName === 'PostToolUse')) {
    antigravityChildWork(state, paneKey).swarmWaitParked =
      eventName === 'PreToolUse' || !readFirstString(hookPayload, ['error'])
  }
  trackAntigravityBackgroundCommand(state, paneKey, eventName, conversationId, hookPayload)

  const childWork = state.antigravityChildWorkByPaneKey.get(paneKey)
  const termination = readFirstString(hookPayload, [
    'terminationReason',
    'termination_reason'
  ])?.toLowerCase()
  const canContinue =
    eventName === 'Stop' && termination !== 'error' && termination !== 'user_canceled'
  const stopStillBusy = canContinue && isAntigravityStopStillBusy(hookPayload)
  // agy can report fullyIdle=true while the coordinator waits for swarm posts.
  const stopParkedBySwarmWait = canContinue && childWork?.swarmWaitParked === true
  const stopContinuesRun = stopStillBusy || stopParkedBySwarmWait
  const heldOpenByHelpers =
    stopParkedBySwarmWait || (stopStillBusy && childWork?.subagentParent !== undefined)
  // A backgrounded command holds it the same way, as monitoring so silence can still bound it.
  const heldOpenByCommands =
    stopStillBusy && !heldOpenByHelpers && (childWork?.commands?.size ?? 0) > 0
  const stateName =
    eventName === 'PreToolUse' && isAntigravityFeedbackTool(toolName)
      ? 'waiting'
      : eventName === 'Stop'
        ? stopContinuesRun
          ? 'working'
          : 'done'
        : eventName === 'PreInvocation' ||
            eventName === 'PostInvocation' ||
            eventName === 'PreToolUse' ||
            eventName === 'PostToolUse'
          ? 'working'
          : null

  if (!stateName) {
    return null
  }

  const resetsTurn = isNewTurnEvent('antigravity', eventName)
  // Cache prompts per turn instead of rescanning large transcripts per hook.
  const cachedPrompt = resetsTurn ? undefined : state.lastPromptByPaneKey.get(paneKey)
  const effectivePrompt =
    promptText || cachedPrompt || readLastUserPromptFromTranscript(transcriptPath) || ''
  const snapshot = resolveToolState(
    state,
    paneKey,
    stopContinuesRun ? {} : extractToolFields('antigravity', eventName, hookPayload),
    { resetOnNewTurn: resetsTurn }
  )

  const payload = normalizeAgentStatusPayload({
    state: stateName,
    prompt: resolvePrompt(state, paneKey, effectivePrompt, {
      resetOnNewTurn: resetsTurn
    }),
    agentType: 'antigravity',
    toolName: snapshot.toolName,
    toolInput: snapshot.toolInput,
    interactivePrompt: snapshot.interactivePrompt,
    lastAssistantMessage: snapshot.lastAssistantMessage,
    lastAssistantMessageIsToolOutput: snapshot.lastAssistantMessageIsToolOutput,
    ...(heldOpenByCommands ? { workingMode: 'monitoring' as const } : {}),
    mainAgent:
      heldOpenByHelpers || heldOpenByCommands
        ? { state: 'done', stateStartedAt: Date.now() }
        : undefined
  })
  // Stop between tools can report fullyIdle=false; only an idle Stop is terminal.
  if (eventName === 'Stop' && !stopContinuesRun) {
    state.antigravityChildWorkByPaneKey.delete(paneKey)
    if (transcriptPath) {
      state.antigravityCompletedTranscriptByPaneKey.set(paneKey, transcriptPath)
    }
  }
  return payload
}
