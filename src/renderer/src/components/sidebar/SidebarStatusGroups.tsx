import type { ReactNode } from 'react'
import { raAgentAction } from '@/components/ra-board/RaAgentMark'
import { formatCompactDuration } from '../../../../shared/agent-status/presentation/agent-row-decay-state'
import type { SidebarRow } from './sidebar-agent-list'

const groups = ['Needs you', 'Working', 'Done'] as const

export function sidebarStatusCard(row: SidebarRow, now: number): { age: string; action?: string } {
  const elapsed = Math.max(0, now - row.timestamp)
  return {
    age: elapsed < 60_000 ? 'now' : formatCompactDuration(elapsed),
    action:
      row.state === 'Asleep'
        ? 'Asleep'
        : row.dotState && raAgentAction(row.agent?.entry, row.dotState)
  }
}

export function SidebarStatusGroups({
  roots,
  workersByParent,
  renderRow,
  searching
}: {
  roots: SidebarRow[]
  workersByParent: ReadonlyMap<string, SidebarRow[]>
  renderRow: (row: SidebarRow) => ReactNode
  searching: boolean
}): ReactNode {
  if (!roots.length) {
    return <div className="ra-empty">{searching ? 'No agents match' : 'No agents'}</div>
  }
  // An urgent worker brings the family forward while keeping its parent visible.
  const priority = (row: SidebarRow): number => {
    const own = row.state === 'Needs you' ? 0 : row.state === 'Working' ? 1 : 2
    return (workersByParent.get(row.id) ?? []).reduce(
      (highest, worker) => Math.min(highest, priority(worker)),
      own
    )
  }
  const sections = Map.groupBy(roots, priority)
  return groups.map((label, index) => {
    const rows = sections.get(index)
    return rows ? (
      <section key={label} className="ra-status-section" aria-label={label}>
        <h2>
          {index === 0 ? <span className="ra-needs-dot" aria-hidden="true" /> : null}
          {label}
        </h2>
        <ul>{rows.map(renderRow)}</ul>
      </section>
    ) : null
  })
}
