import type { AgentSessionContinuationRequest } from '@/lib/agent-session/context/agent-session-continuation'
import { useEffect } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { packAgentHandoff } from '../../../../shared/terminal/agent-handoff'
import { parsePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { getRuntimeTargetForWorktreeOwner } from '@/lib/files/access/file-owner-runtime-target'
import { launchAgentSessionContinuation } from '@/lib/agent-session/launch/continuation/launch-agent-session-continuation'
import { findRegisteredTerminalTab } from '@/runtime/hosted-terminals/mounted-surfaces/mounted-terminal-tab-registry'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  terminalUsageHandoff,
  useTerminalUsagePause
} from '../terminal-pane/agent-status/terminal-usage-pause'

const automaticMarker = 'Automatic usage limit handoff'
const attempted = new WeakSet<() => void>()

export async function prepareLimitContinuation(
  request: AgentSessionContinuationRequest,
  prompt: string
) {
  const paneKey = request.source.sourceLabel
  const cancel = request.onStarted
  if (!paneKey || !cancel || !request.avoidSourceAgent) {
    return { prompt, onHandoffDelivered: undefined }
  }
  try {
    return {
      prompt: await usageLimitBrief(paneKey, request.worktreeId),
      canLaunch: () => terminalUsageHandoff(paneKey) === cancel,
      onHandoffDelivered: cancel
    }
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Could not collect the paused session.')
    return null
  }
}

async function usageLimitBrief(paneKey: string, worktreeId: string) {
  const state = useAppStore.getState()
  const status = state.agentStatusByPaneKey[paneKey]
  const target = getRuntimeTargetForWorktreeOwner(state, worktreeId)
  if (!target) {
    throw new Error('The source workspace is unavailable.')
  }
  const { terminal } = await callRuntimeRpc<{ terminal: { handle: string } }>(
    target,
    'terminal.resolvePane',
    { paneKey, worktreeId }
  )
  return packAgentHandoff(
    <T,>(method: string, params: Record<string, unknown>) =>
      callRuntimeRpc<T>(target, method, params),
    terminal.handle,
    status?.orchestration?.taskTitle ||
      status?.prompt ||
      'Continue the paused task from the last user request.',
    status?.orchestration?.taskId
  )
}

export function UsageLimitHandoff() {
  const keys = useAppStore(
    useShallow((state) =>
      state.settings?.autoHandoffOnUsageLimit === true
        ? Object.keys(state.agentStatusByPaneKey)
        : []
    )
  )
  return (
    <>
      {keys.map((paneKey) => (
        <WatchLimit key={paneKey} paneKey={paneKey} />
      ))}
    </>
  )
}

function WatchLimit({ paneKey }: { paneKey: string }) {
  const pause = useTerminalUsagePause(paneKey)
  useEffect(() => {
    const cancel = terminalUsageHandoff(paneKey)
    if (!pause || !cancel || attempted.has(cancel)) {
      return
    }
    const state = useAppStore.getState()
    const status = state.agentStatusByPaneKey[paneKey]
    const source = state.paneForegroundAgentByPaneKey?.[paneKey]?.agent ?? status?.agentType
    const key = parsePaneKey(paneKey)
    if (
      !key ||
      (source !== 'claude' && source !== 'codex') ||
      status?.prompt?.startsWith(automaticMarker)
    ) {
      return
    }
    const registration = findRegisteredTerminalTab(key.tabId, status?.worktreeId)?.tab
    if (!registration) {
      return
    }
    const { worktreeId } = registration
    const tab = state.tabsByWorktree[worktreeId]?.find((tab) => tab.id === key.tabId)
    const agent = source === 'codex' ? 'claude' : 'codex'
    const current = () =>
      terminalUsageHandoff(paneKey) === cancel &&
      useAppStore.getState().settings?.autoHandoffOnUsageLimit === true
    attempted.add(cancel)
    void usageLimitBrief(paneKey, worktreeId)
      .then(async (prompt) => {
        if (!current()) {
          return
        }
        const started = await launchAgentSessionContinuation({
          agent,
          prompt: `${automaticMarker}\n\n${prompt}`,
          worktreeId,
          initialCwd: tab?.startupCwd,
          launchSource: 'terminal_context_menu',
          background: true,
          canLaunch: current,
          onHandoffDelivered: () => {
            if (terminalUsageHandoff(paneKey) !== cancel) {
              return
            }
            cancel()
            const pane = registration
              .getManager()
              ?.getPanes()
              .find((p) => p.leafId === key.leafId)
            pane?.terminal.write(
              `\r\n[Orca] ${
                agent === 'claude' ? 'Claude' : 'Codex'
              } took over after the usage limit.\r\n`
            )
          }
        })
        if (!started && current()) {
          toast.error('Handoff failed. The original session remains paused.')
        }
      })
      .catch((error: unknown) => {
        if (current()) {
          toast.error(
            error instanceof Error ? error.message : 'Could not hand off the paused task.'
          )
        }
      })
  }, [pause, paneKey])
  return null
}
