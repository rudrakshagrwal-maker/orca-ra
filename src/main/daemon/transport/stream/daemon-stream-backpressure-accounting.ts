// RA: reusable scratch maps avoid per-chunk allocations on the daemon stream hot path.
export type ClientBacklog = {
  queuedChars: Map<string, number>
  queuedMetadataBytes: Map<string, number>
  pendingWriteBytes: Map<string, number>
}

export const EMPTY_SESSION_MAP: ReadonlyMap<string, number> = new Map()

export function copySessionMapInto(
  target: Map<string, number>,
  source: ReadonlyMap<string, number>
): void {
  target.clear()
  for (const [sessionId, value] of source) {
    target.set(sessionId, value)
  }
}

export function accumulateClientBacklogs(args: {
  clients: ReadonlyMap<string, ClientBacklog>
  bytesBySession: Map<string, number>
  accountedSessions: Set<string>
  trackAccounted: boolean
  isDroppable: (sessionId: string) => boolean
  ownsSession: (clientId: string, sessionId: string) => boolean
}): number {
  const { clients, bytesBySession, accountedSessions, trackAccounted, isDroppable, ownsSession } =
    args
  bytesBySession.clear()
  if (trackAccounted) {
    accountedSessions.clear()
  }
  let total = 0
  for (const [clientId, client] of clients) {
    for (const [sessionId, chars] of client.queuedChars) {
      if (trackAccounted) {
        accountedSessions.add(sessionId)
      }
      // Background data has its own keep-tail budget; only its undroppable frames need pausing.
      if (isDroppable(sessionId)) {
        continue
      }
      const bytes = 2 * chars
      total += bytes
      if (ownsSession(clientId, sessionId)) {
        bytesBySession.set(sessionId, (bytesBySession.get(sessionId) ?? 0) + bytes)
      }
    }
    for (const [sessionId, bytes] of client.queuedMetadataBytes) {
      if (trackAccounted) {
        accountedSessions.add(sessionId)
      }
      total += bytes
      if (ownsSession(clientId, sessionId)) {
        bytesBySession.set(sessionId, (bytesBySession.get(sessionId) ?? 0) + bytes)
      }
    }
    for (const [sessionId, bytes] of client.pendingWriteBytes) {
      if (trackAccounted) {
        accountedSessions.add(sessionId)
      }
      total += bytes
      if (ownsSession(clientId, sessionId)) {
        bytesBySession.set(sessionId, (bytesBySession.get(sessionId) ?? 0) + bytes)
      }
    }
  }
  return total
}
