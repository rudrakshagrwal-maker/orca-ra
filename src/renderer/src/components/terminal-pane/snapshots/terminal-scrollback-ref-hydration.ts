import type { TerminalLayoutSnapshot } from '../../../../../shared/workspace-layout/terminal-tab-types'

export function readTerminalScrollbackRefs(
  layout: TerminalLayoutSnapshot | undefined
): Promise<Map<string, string>> | null {
  const refs = new Set(
    Object.entries(layout?.scrollbackRefsByLeafId ?? {})
      .filter(([leafId]) => layout?.buffersByLeafId?.[leafId] === undefined)
      .map(([, ref]) => ref)
  )
  if (refs.size === 0) {
    return null
  }
  const buffers = new Map<string, string>()
  return Promise.all(
    Array.from(refs, async (ref) => {
      try {
        const buffer = await window.api.session.readTerminalScrollback({ ref })
        if (buffer) {
          buffers.set(ref, buffer)
        }
      } catch {
        // A failed read must not discard other leaves' history or hold the mount.
      }
    })
  ).then(() => buffers)
}

export function applyTerminalScrollbackRefs(
  layout: TerminalLayoutSnapshot,
  buffersByRef: ReadonlyMap<string, string> | undefined
): TerminalLayoutSnapshot {
  let buffers: Record<string, string> | undefined
  for (const [leafId, ref] of Object.entries(layout.scrollbackRefsByLeafId ?? {})) {
    const buffer = buffersByRef?.get(ref)
    if (buffer && layout.buffersByLeafId?.[leafId] === undefined) {
      buffers ??= { ...layout.buffersByLeafId }
      buffers[leafId] = buffer
    }
  }
  return buffers ? { ...layout, buffersByLeafId: buffers } : layout
}
