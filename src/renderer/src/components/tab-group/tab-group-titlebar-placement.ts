import type { TabGroupLayoutNode } from '../../../../shared/tab-types'
import { projectTabGroupLayoutLeaves } from '../../../../shared/workspace-layout/tab-group-layout-tree'

export function getTabGroupTitlebarPlacement(layout: TabGroupLayoutNode) {
  const leaves = projectTabGroupLayoutLeaves(layout)
  const columns = leaves.filter(({ rect }) => rect.top === 0)
  const stackedGroups = leaves
    .filter(({ rect }) => rect.top > 0)
    .sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left)
  const hosts = new Set<string>()
  const placements = new Map<string, { hostGroupId: string; order: number }>()

  stackedGroups.forEach(({ groupId, rect }, index) => {
    // A pane can span multiple titlebar columns when the horizontal splits are staggered.
    const center = (rect.left + rect.right) / 2
    const column = columns.find(({ rect: bounds }) => center <= bounds.right)
    if (column) {
      hosts.add(column.groupId)
      placements.set(groupId, { hostGroupId: column.groupId, order: index + 1 })
    }
  })
  return { hosts, placements }
}
