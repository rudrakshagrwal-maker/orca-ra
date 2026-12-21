import { backgroundJobsDisabled } from '../../../../shared/fork-background-policy'
import type { Tab, TabGroup, TabGroupLayoutNode } from '../../../../shared/tab-types'
import { isEditorTabContentType } from '@/store/slices/editor/tabs/editor-tab-content-type'

export type VisibleGroupNode =
  | Extract<TabGroupLayoutNode, { type: 'leaf' }>
  | (Omit<Extract<TabGroupLayoutNode, { type: 'split' }>, 'first' | 'second'> & {
      path: string
      first: VisibleGroupNode
      second: VisibleGroupNode
    })

// TabGroupPanel skips disabled editors. Keep their saved tabs and the original divider paths.
export function visibleTabGroupLayout(
  layout: TabGroupLayoutNode,
  groups: readonly TabGroup[] = [],
  tabs: readonly Tab[] = []
): VisibleGroupNode {
  const hidden = new Set<string>()
  if (backgroundJobsDisabled() && layout.type === 'split') {
    const editors = new Set(
      tabs.filter((tab) => isEditorTabContentType(tab.contentType)).map((tab) => tab.id)
    )
    for (const group of groups) {
      if (group.activeTabId && editors.has(group.activeTabId)) {
        hidden.add(group.id)
      }
    }
  }
  function visit(node: TabGroupLayoutNode, path: string): VisibleGroupNode | null {
    if (node.type === 'leaf') {
      return hidden.has(node.groupId) ? null : node
    }
    const prefix = path ? `${path}.` : ''
    const first = visit(node.first, `${prefix}first`)
    const second = visit(node.second, `${prefix}second`)
    return first && second ? { ...node, path, first, second } : (first ?? second)
  }
  return visit(layout, '') ?? { type: 'leaf', groupId: groups[0].id }
}
