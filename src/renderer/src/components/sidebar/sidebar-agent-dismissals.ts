import { create } from 'zustand'
import type { DashboardAgentRow } from '../dashboard/useDashboardData'

export const useDismissedAgentRows = create<ReadonlyMap<string, number | null>>(() => new Map())

export function dismissAgentRow(agent: DashboardAgentRow, closed = false): void {
  // A placeholder borrows the first child's clock. It must stay dismissed as children change.
  useDismissedAgentRows.setState(
    (previous) => new Map(previous).set(agent.paneKey, closed ? null : agent.entry.stateStartedAt),
    true
  )
}
