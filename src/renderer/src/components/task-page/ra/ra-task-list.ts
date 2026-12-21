import {
  reviewedTask,
  type PlanChange,
  type PlanIdea,
  type PlansPage,
  type PlanTask
} from '../../../../../shared/ra-tasks'

export const companies = {
  SAFURE: 'SAFURE',
  EV: 'EcoValley',
  A2Z: 'A2Z Livestock',
  SIDE: 'Side projects',
  SETUP: 'Setup and tools'
} as const

export type PageRow = PlanIdea | PlanTask
export type Save = (action: PlanChange, message?: string) => void

// Python supplies both membership and order.
export function groupPage(page: PlansPage) {
  const lanes = new Map<string, PageRow[]>()
  for (const row of [...page.tasks, ...page.ideas]) {
    const group = lanes.get(row.lane)
    if (group) {
      group.push(row)
    } else {
      lanes.set(row.lane, [row])
    }
  }
  return lanes
}

export function reviewAction(row: PageRow, keep: boolean): PlanChange {
  const { id } = row
  if ('task' in row) {
    return { route: keep ? 'page/keep' : 'page/drop', id, review: reviewedTask(row) }
  }
  return keep ? { route: 'idea/label', id, bucket: 'valuable' } : { route: 'seed/kill', id }
}
