import type { OrcaRuntimeService } from '../../orca-runtime'
import type { WorkerStopReceipt } from '../../../../shared/orchestration/workers/orchestration-worker-stop-receipt'
import { archiveWorkerOutputBeforeStop } from '../../rpc/methods/orchestration/worker/worker-stop-archive'
import { describeUnconfirmedAgentStop } from '../../../../shared/terminal/pty/lifecycle/pty-liveness-verdict'
import { inspectRemoteAttachment } from './federation-attachment-observation'
import { refuseStopWhileKeptOpen } from '../db/worker-terminal/worker-terminal-user-keep'
import { releaseRemoteAttachment } from './federated-worker-release-host'
import { settledReceipt } from '../../rpc/methods/orchestration/worker/settled-worker-stop'

/** Close the exact attached worker this host runs for its home. */
export async function stopRemoteAttachment(
  runtime: OrcaRuntimeService,
  params: { dispatchId: string }
): Promise<WorkerStopReceipt> {
  const db = runtime.getOrchestrationDb()
  const begun = db.beginRemoteAttachmentStop(params.dispatchId)
  if (begun.state === 'succeeded' || begun.state === 'failed') {
    refuseStopWhileKeptOpen(db, params.dispatchId)
    const release = await releaseRemoteAttachment({
      runtime,
      attachment: begun,
      observation: await inspectRemoteAttachment(runtime, params.dispatchId)
    })
    return settledReceipt(params.dispatchId, begun.state, release)
  }
  if (begun.state === 'stopped' || begun.state === 'abandoned') {
    return settledReceipt(params.dispatchId, begun.state)
  }
  const observation = await inspectRemoteAttachment(runtime, params.dispatchId)
  if (!observation.exact || !observation.terminal) {
    const attachment = db.markRemoteAttachmentStopUnknown(
      params.dispatchId,
      `The recorded worker process is ${observation.status}; no terminal was closed.`
    )
    return {
      dispatchId: params.dispatchId,
      state: attachment.state,
      alreadySettled: false,
      processAction: 'none',
      lastError: attachment.last_error
    }
  }
  await archiveWorkerOutputBeforeStop({
    runtime,
    db,
    dispatchId: params.dispatchId,
    terminalHandle: observation.terminal.handle,
    attachedAt: begun.created_at
  })
  try {
    const close = await runtime.closeTerminal(observation.terminal.handle)
    if (!close.ptyKilled) {
      // The tab is retired but the process was never confirmed stopped, so
      // the coordinator must not be told this dispatch reached 'stopped'.
      const attachment = db.markRemoteAttachmentStopUnknown(
        params.dispatchId,
        describeUnconfirmedAgentStop(close)
      )
      return {
        dispatchId: params.dispatchId,
        state: attachment.state,
        alreadySettled: false,
        processAction: 'closed_agent_terminal',
        lastError: attachment.last_error,
        close
      }
    }
    const attachment = db.settleRemoteAttachmentStop(params.dispatchId)
    return {
      dispatchId: params.dispatchId,
      state: attachment.state,
      alreadySettled: false,
      processAction: 'closed_agent_terminal',
      close
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    const attachment = db.markRemoteAttachmentStopUnknown(params.dispatchId, reason)
    return {
      dispatchId: params.dispatchId,
      state: attachment.state,
      alreadySettled: false,
      processAction: 'unknown',
      lastError: reason
    }
  }
}
