import type { ManagedPane, ManagedPaneInternal } from './pane-manager-types'

export function toPublicPane(pane: ManagedPaneInternal): ManagedPane {
  return {
    id: pane.id,
    leafId: pane.leafId,
    stablePaneId: pane.stablePaneId,
    terminal: pane.terminal,
    container: pane.container,
    linkTooltip: pane.linkTooltip,
    fitAddon: pane.fitAddon,
    // RA: preserve lazy addon getters across the public pane projection.
    get searchAddon() {
      return pane.searchAddon
    },
    get serializeAddon() {
      return pane.serializeAddon
    }
  }
}

export function collectPublicPanes(
  panes: Map<number, ManagedPaneInternal>,
  limit: number
): ManagedPane[] {
  const collected: ManagedPane[] = []
  for (const pane of panes.values()) {
    if (collected.length >= limit) {
      break
    }
    collected.push(toPublicPane(pane))
  }
  return collected
}
