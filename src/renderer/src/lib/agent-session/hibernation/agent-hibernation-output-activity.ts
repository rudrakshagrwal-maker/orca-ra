const outputByPaneKey = new Map<string, { epoch: number; at: number }>()

export function getAgentHibernationOutputTimes(): ReadonlyMap<string, number> {
  return new Map([...outputByPaneKey].map(([paneKey, output]) => [paneKey, output.at]))
}

export function recordAgentHibernationPaneOutput(paneKey: string): void {
  if (!paneKey) {
    return
  }
  outputByPaneKey.set(paneKey, {
    epoch: getAgentHibernationPaneOutputEpoch(paneKey) + 1,
    at: Date.now()
  })
}

export function getAgentHibernationPaneOutputEpoch(paneKey: string): number {
  return outputByPaneKey.get(paneKey)?.epoch ?? 0
}

// Purge permanently removed panes to bound this renderer-lifetime map; reopened panes use fresh UUIDs and start at epoch 0.
export function forgetAgentHibernationPaneOutput(paneKey: string): void {
  outputByPaneKey.delete(paneKey)
}

// Mirror tab/worktree bulk teardown so callers need no separate prefix scan.
export function forgetAgentHibernationTabOutput(tabId: string): void {
  const prefix = `${tabId}:`
  for (const paneKey of outputByPaneKey.keys()) {
    if (paneKey.startsWith(prefix)) {
      outputByPaneKey.delete(paneKey)
    }
  }
}

export function getAgentHibernationOutputSignature(paneKeys: readonly string[]): string {
  return paneKeys
    .slice()
    .sort()
    .map((paneKey) => `${paneKey}:${getAgentHibernationPaneOutputEpoch(paneKey)}`)
    .join('|')
}

export function resetAgentHibernationOutputActivityForTests(): void {
  outputByPaneKey.clear()
}
