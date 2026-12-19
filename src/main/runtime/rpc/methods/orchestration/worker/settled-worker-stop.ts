import type { WorkerStopReceipt } from '../../../../../../shared/orchestration/workers/orchestration-worker-stop-receipt'
import type { OrcaRuntimeService } from '../../../../orca-runtime'
import { refuseStopWhileKeptOpen } from '../../../../orchestration/db/worker-terminal/worker-terminal-user-keep'
import {
  completeWorkerTerminalRelease,
  type WorkerReleaseReceipt
} from './worker-release-completion'

export async function stopSettledWorker(
  runtime: OrcaRuntimeService,
  dispatchId: string,
  state: string
): Promise<WorkerStopReceipt> {
  const db = runtime.getOrchestrationDb()
  if (state !== 'succeeded' && state !== 'failed') {
    return settledReceipt(dispatchId, state)
  }
  refuseStopWhileKeptOpen(db, dispatchId)
  const requested = db.requestWorkerTerminalRelease(dispatchId)
  if (requested.disposition !== 'requested') {
    return settledReceipt(dispatchId, state, {
      state: requested.disposition,
      processAction: 'none',
      reason: requested.disposition === 'retained' ? requested.reason : undefined
    })
  }
  const release = await completeWorkerTerminalRelease({
    runtime,
    db,
    dispatchId,
    resource: requested.resource
  })
  return settledReceipt(dispatchId, state, release)
}

// A report settles the task, while release owns the remaining terminal and its archive.
export function settledReceipt(
  dispatchId: string,
  state: string,
  release?: Pick<WorkerReleaseReceipt, 'state' | 'processAction' | 'lastError' | 'reason'>
): WorkerStopReceipt {
  const uncertain = release?.state === 'release_unknown' || release?.state === 'release_pending'
  return {
    dispatchId,
    state,
    alreadySettled: true,
    processAction: release?.processAction ?? 'none',
    ...(uncertain || release?.lastError
      ? { lastError: release?.lastError ?? 'The worker terminal close is unconfirmed.' }
      : {}),
    ...(release?.reason ? { warning: `Worker terminal retained: ${release.reason}` } : {})
  }
}
