import { Worker, type WorkerOptions } from 'node:worker_threads'

/** V8's default CodeRange (512 MB on x64) costs every worker ~600 MB of address space, so a few
 * workers exhaust a `ulimit -v` host (#37538). Worker JIT code stays far below this. */
export const WORKER_CODE_RANGE_MB = 64

export const MAIN_WORKER_HEAP_LIMIT_MB = 512

export function spawnWorkerThread(filename: string | URL, options: WorkerOptions = {}): Worker {
  // Keep unflushed profile writes alive. A launch-wide V8 heap flag overrides per-worker caps.
  const cap =
    process.type === 'browser' &&
    options.name !== 'orca-profile-state-writer' &&
    options.name !== 'orca-profile-state-backup'
  return new Worker(filename, {
    ...options,
    resourceLimits: {
      codeRangeSizeMb: WORKER_CODE_RANGE_MB,
      ...(cap ? { maxOldGenerationSizeMb: MAIN_WORKER_HEAP_LIMIT_MB } : {}),
      ...options.resourceLimits
    }
  })
}
