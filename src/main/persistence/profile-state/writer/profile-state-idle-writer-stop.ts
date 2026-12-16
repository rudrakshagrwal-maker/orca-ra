// RA: isolate idle writer retirement and hourly legacy refresh gating for desktop profile-state.
import type { ProfileStateWriteWorkerClient } from './profile-state-writer-worker-client'
import { LEGACY_DOCUMENT_REFRESH_INTERVAL_MS } from '../document-parts/profile-state-legacy-document-refresh'

export class ProfileStateIdleWriterStop {
  private timer: ReturnType<typeof setTimeout> | undefined
  private lastLegacyRefreshAt = Date.now()

  constructor(
    private readonly options: {
      delayMs?: number
      getWriter: () => ProfileStateWriteWorkerClient | null
      canSchedule: () => boolean
      onStop: (writer: ProfileStateWriteWorkerClient) => void
    }
  ) {}

  get pending(): boolean {
    return this.timer !== undefined
  }

  scheduleAfterReady(): void {
    void this.options.getWriter()?.ready.then(
      () => this.schedule(),
      () => {}
    )
  }

  schedule(): void {
    const { delayMs } = this.options
    if (delayMs === undefined || this.timer || !this.options.canSchedule()) {
      return
    }
    const writer = this.options.getWriter()
    if (!writer) {
      return
    }
    this.timer = setTimeout(() => {
      this.timer = undefined
      this.options.onStop(writer)
    }, delayMs)
    this.timer.unref?.()
  }

  cancel(): void {
    clearTimeout(this.timer)
    this.timer = undefined
  }

  close(
    writer: ProfileStateWriteWorkerClient,
    canStop: () => boolean,
    onClosed: (revision: number) => void
  ): Promise<void> | undefined {
    const refreshLegacy =
      Date.now() - this.lastLegacyRefreshAt >= LEGACY_DOCUMENT_REFRESH_INTERVAL_MS
    return closeIdleProfileStateWriter(writer, canStop, refreshLegacy, (revision, refreshed) => {
      if (refreshed) {
        this.lastLegacyRefreshAt = Date.now()
      }
      onClosed(revision)
    })
  }
}

export function closeIdleProfileStateWriter(
  writer: ProfileStateWriteWorkerClient,
  canStop: () => boolean,
  refreshLegacyDocuments: boolean,
  onClosed: (revision: number, refreshedLegacy: boolean) => void
): Promise<void> | undefined {
  if (!canStop()) {
    return undefined
  }
  let revision: number
  try {
    // A faulted writer stays in place so assertWritable keeps reporting its failure.
    writer.assertWritable()
    revision = writer.acknowledgedRevision
  } catch {
    return undefined
  }
  return writer.close({ refreshLegacyDocuments }).then(
    () => onClosed(revision, refreshLegacyDocuments),
    () => {}
  )
}
