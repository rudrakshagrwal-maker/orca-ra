import { toast } from 'sonner'
import type { AppState } from '@/store/types'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  canonicalOrchestrationForRow,
  orchestrationProducer
} from '@/runtime/agent-orchestration/visible-agent-orchestration'
import { selectWorktreeAgentOrchestration } from '../sidebar/workspace-card/activity/worktree-agent-orchestration-index'
import { parseAgentStatusPaneIdentity } from '../../../../shared/agent-status/identity/agent-status-worktree-attribution'
import { parseExecutionHostId } from '../../../../shared/execution-host'
import type { WorkerStopReceipt } from '../../../../shared/orchestration/workers/orchestration-worker-stop-receipt'

export function isSettledWorker(status: string | undefined): boolean {
  return status === 'completed' || status === 'failed' || status === 'circuit_broken'
}

export function workersForTab(
  state: AppState,
  worktreeId: string,
  tabId: string,
  phase: 'active' | 'settled' = 'active'
) {
  const contexts = selectWorktreeAgentOrchestration(state, worktreeId)
  const chat = state.unifiedTabsByWorktree?.[worktreeId]?.find(
    (tab) => tab.contentType === 'agent-session' && tab.id === tabId
  )
  const workers = new Map<string, string>()
  for (const [key, context] of Object.entries(contexts)) {
    const { dispatchId, dispatchStatus } = context
    if (
      !dispatchId ||
      isSettledWorker(dispatchStatus) !== (phase === 'settled') ||
      parseAgentStatusPaneIdentity(key, chat)?.tabId !== tabId
    ) {
      continue
    }
    const source = canonicalOrchestrationForRow(state, key) ?? context
    workers.set(dispatchId, orchestrationProducer(source))
  }
  return workers
}

export async function stopWorker(dispatch: string, owner: string) {
  const host = parseExecutionHostId(owner)
  const result = await callRuntimeRpc<WorkerStopReceipt>(
    host?.kind === 'runtime'
      ? { kind: 'environment', environmentId: host.environmentId }
      : { kind: 'local' },
    'orchestration.workerStop',
    { dispatch }
  )
  if (
    result.dispatchId !== dispatch ||
    result.lastError ||
    (!result.alreadySettled && result.state !== 'stopped')
  ) {
    throw new Error(result.lastError || 'Orca could not confirm the worker stopped.')
  }
  if (result.helperStopError || result.helpers?.some((h) => h.outcome === 'unconfirmed')) {
    toast.error(result.helperStopError || 'Orca could not confirm that all helpers stopped.')
  }
  return result
}

// Only a runtime dispatch owns a worker. Titles and synthetic subagent IDs never authorize a stop.
export function stopWorkersBeforeClose(
  get: () => AppState,
  worktreeId: string,
  tabId: string,
  retire: () => void,
  terminal?: { onCancel?: () => void; onClosed?: () => void }
): boolean {
  const workers = workersForTab(get(), worktreeId, tabId)
  if (!workers.size) {
    return false
  }
  void Promise.all(Array.from(workers, ([id, owner]) => stopWorker(id, owner)))
    .then((results) => {
      for (const [id, owner] of workersForTab(get(), worktreeId, tabId)) {
        if (workers.get(id) !== owner) {
          terminal?.onCancel?.()
          return
        }
      }
      // workerStop owns terminal teardown. A settled race or a chat can still need its tab removed.
      if (terminal && results.every((result) => result.processAction === 'closed_agent_terminal')) {
        terminal.onClosed?.()
      } else {
        retire()
      }
    })
    .catch((error: unknown) => {
      toast.error(error instanceof Error ? error.message : 'Could not stop the worker.')
      terminal?.onCancel?.()
    })
  return true
}
