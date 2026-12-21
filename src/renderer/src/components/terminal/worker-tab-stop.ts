import { isSettledWorker } from '@/store/slices/agent-status/agent-status-orchestration-context'
import { toast } from 'sonner'
import type { AppState } from '@/store/types'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  canonicalOrchestrationForRow,
  hasLaterPaneActivity,
  orchestrationProducer
} from '@/runtime/agent-orchestration/visible-agent-orchestration'
import { selectWorktreeAgentOrchestration } from '../sidebar/workspace-card/activity/worktree-agent-orchestration-index'
import { parseAgentStatusPaneIdentity } from '../../../../shared/agent-status/identity/agent-status-worktree-attribution'
import { parseExecutionHostId } from '../../../../shared/execution-host'
import type { WorkerStopReceipt } from '../../../../shared/orchestration/workers/orchestration-worker-stop-receipt'

export { isSettledWorker } from '@/store/slices/agent-status/agent-status-orchestration-context'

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
      (phase === 'settled' && hasLaterPaneActivity(state, key, context.dispatchCompletedAt)) ||
      parseAgentStatusPaneIdentity(key, chat)?.tabId !== tabId
    ) {
      continue
    }
    const source = canonicalOrchestrationForRow(state, key) ?? context
    workers.set(dispatchId, orchestrationProducer(source))
  }
  return workers
}

export async function stopWorker(
  dispatch: string,
  owner: string,
  closeKeptPane?: () => string | undefined
): Promise<WorkerStopReceipt> {
  const host = parseExecutionHostId(owner)
  const target =
    host?.kind === 'runtime'
      ? { kind: 'environment' as const, environmentId: host.environmentId }
      : { kind: 'local' as const }
  const result = await callRuntimeRpc<WorkerStopReceipt>(target, 'orchestration.workerStop', {
    dispatch
  })
  if (
    result.dispatchId !== dispatch ||
    result.lastError ||
    (!result.alreadySettled && result.state !== 'stopped')
  ) {
    throw new Error(result.lastError || 'Orca could not confirm the worker stopped.')
  }
  if (result.keptOpen && result.alreadySettled && result.processAction === 'none') {
    const paneKey = closeKeptPane?.()
    if (paneKey) {
      await callRuntimeRpc(target, 'orchestration.workerKeepOpen', { paneKey, keep: false })
      return stopWorker(dispatch, owner)
    }
  }
  if (result.warning && result.processAction === 'none') {
    throw new Error(result.warning)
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
  const state = get()
  const workers = workersForTab(state, worktreeId, tabId)
  const split =
    state.terminalLayoutsByTabId?.[tabId]?.root?.type === 'split' ||
    (state.ptyIdsByTabId?.[tabId]?.length ?? 0) > 1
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
      // A split stop removes only a leaf. A whole-tab close must retire any surviving panes.
      const remainingSplit =
        split && get().tabsByWorktree[worktreeId]?.some((tab) => tab.id === tabId)
      if (
        terminal &&
        !remainingSplit &&
        results.every((result) => result.processAction === 'closed_agent_terminal')
      ) {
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
