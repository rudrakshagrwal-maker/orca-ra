import type { Socket } from 'node:net'
import { STREAM_ENTRY_OVERHEAD_BYTES } from './daemon-stream-entry-accounting'
import {
  accumulateClientBacklogs,
  copySessionMapInto,
  EMPTY_SESSION_MAP,
  type ClientBacklog
} from './daemon-stream-backpressure-accounting'

const HIGH_WATER_BYTES = 4 * 1024 * 1024
const LOW_WATER_BYTES = 1024 * 1024
const SESSION_HIGH_WATER_BYTES = 64 * 1024
const SESSION_LOW_WATER_BYTES = 32 * 1024

/** Counts held strings and socket writes together, including small writes that bypass the hold. */
export class DaemonStreamBackpressure {
  private readonly clients = new Map<string, ClientBacklog>()
  private readonly pausedSessions = new Set<string>()
  // RA: reuse per-refresh scratch collections instead of allocating Maps/Sets per PTY chunk.
  private readonly bytesBySession = new Map<string, number>()
  private readonly accountedSessions = new Set<string>()
  // Keep-tail dropping bounds stalled consumers; pausing again would freeze the shell behind them.
  private readonly stallReleasedSessions = new Set<string>()
  private pressured = false

  constructor(
    private readonly setPaused: (
      sessionId: string,
      paused: boolean,
      onStallTimeout?: () => void
    ) => void,
    private readonly isDroppable: (sessionId: string) => boolean,
    private readonly ownsSession: (clientId: string, sessionId: string) => boolean = () => true,
    // Stall release must reconcile cached droppability for already-queued data.
    private readonly onDroppabilityChanged: (sessionId: string) => void = () => {}
  ) {}

  setQueued(
    clientId: string,
    queuedChars: ReadonlyMap<string, number>,
    queuedMetadataBytes: ReadonlyMap<string, number> = EMPTY_SESSION_MAP
  ): void {
    const client = this.getOrCreateClient(clientId)
    copySessionMapInto(client.queuedChars, queuedChars)
    copySessionMapInto(client.queuedMetadataBytes, queuedMetadataBytes)
    this.pruneClient(clientId, client)
    this.refresh()
  }

  write(
    clientId: string,
    sessionId: string,
    socket: Pick<Socket, 'write'>,
    line: string | Buffer,
    onComplete?: () => void
  ): void {
    const client = this.getOrCreateClient(clientId)
    const bytes =
      (typeof line === 'string' ? Buffer.byteLength(line) : line.length) +
      STREAM_ENTRY_OVERHEAD_BYTES
    client.pendingWriteBytes.set(sessionId, (client.pendingWriteBytes.get(sessionId) ?? 0) + bytes)
    this.refresh()
    socket.write(line, () => {
      // A disconnected client's callbacks must not debit a replacement connection's writes.
      if (this.clients.get(clientId) === client) {
        const remaining = (client.pendingWriteBytes.get(sessionId) ?? 0) - bytes
        if (remaining > 0) {
          client.pendingWriteBytes.set(sessionId, remaining)
        } else {
          client.pendingWriteBytes.delete(sessionId)
        }
        this.pruneClient(clientId, client)
        this.refresh()
      }
      onComplete?.()
    })
  }

  refresh(): void {
    const bytesBySession = this.bytesBySession
    const accountedSessions = this.accountedSessions
    const trackAccounted = this.stallReleasedSessions.size > 0
    const total = accumulateClientBacklogs({
      clients: this.clients,
      bytesBySession,
      accountedSessions,
      trackAccounted,
      isDroppable: this.isDroppable,
      ownsSession: this.ownsSession
    })
    if (total >= HIGH_WATER_BYTES) {
      this.pressured = true
    } else if (total <= LOW_WATER_BYTES) {
      this.pressured = false
    }

    for (const sessionId of this.pausedSessions) {
      if (!this.pressured || (bytesBySession.get(sessionId) ?? 0) <= SESSION_LOW_WATER_BYTES) {
        this.pausedSessions.delete(sessionId)
        this.setPaused(sessionId, false)
      }
    }
    if (this.pressured) {
      for (const [sessionId, bytes] of bytesBySession) {
        if (bytes >= SESSION_HIGH_WATER_BYTES && !this.stallReleasedSessions.has(sessionId)) {
          this.pausedSessions.add(sessionId)
          // Detach/termination may have released the session's pause since the last update.
          this.setPaused(sessionId, true, () => this.releaseStalledSession(sessionId))
        }
      }
    }
    if (trackAccounted) {
      for (const sessionId of this.stallReleasedSessions) {
        // Resume ordinary pausing only after this session has no remaining backlog.
        if (!accountedSessions.has(sessionId)) {
          this.stallReleasedSessions.delete(sessionId)
        }
      }
      accountedSessions.clear()
    }
  }

  /** Release a stalled producer into keep-tail dropping; lost contact does not prove child exit. */
  releaseStalledSession(sessionId: string): void {
    this.stallReleasedSessions.add(sessionId)
    this.onDroppabilityChanged(sessionId)
    if (this.pausedSessions.delete(sessionId)) {
      this.setPaused(sessionId, false)
    }
    this.refresh()
  }

  isStallReleased(sessionId: string): boolean {
    return this.stallReleasedSessions.has(sessionId)
  }

  clear(clientId?: string): void {
    if (clientId === undefined) {
      this.clients.clear()
      this.stallReleasedSessions.clear()
    } else {
      this.clients.delete(clientId)
    }
    this.refresh()
  }

  private getOrCreateClient(clientId: string): ClientBacklog {
    let client = this.clients.get(clientId)
    if (!client) {
      client = {
        queuedChars: new Map(),
        queuedMetadataBytes: new Map(),
        pendingWriteBytes: new Map()
      }
      this.clients.set(clientId, client)
    }
    return client
  }

  private pruneClient(clientId: string, client: ClientBacklog): void {
    if (
      client.queuedChars.size === 0 &&
      client.queuedMetadataBytes.size === 0 &&
      client.pendingWriteBytes.size === 0
    ) {
      this.clients.delete(clientId)
    }
  }
}
