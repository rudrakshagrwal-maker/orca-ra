import type { TabDropZone } from './tab-drag-data'

/** Includes the gap between the tab row and its pane. */
export const TAB_GROUP_TAB_STRIP_HEIGHT_PX = 40

export function resolveDropZone(
  rect: { left: number; top: number; width: number; height: number },
  point: { x: number; y: number }
): TabDropZone {
  const localX = point.x - rect.left
  const localY = point.y - rect.top
  const edgeWidthThreshold = rect.width * 0.1
  const edgeHeightThreshold = rect.height * 0.1
  const splitWidthThreshold = rect.width / 3

  // Keep a center merge zone and favor horizontal splits so nested layouts have stable drop targets.
  if (
    localX > edgeWidthThreshold &&
    localX < rect.width - edgeWidthThreshold &&
    localY > edgeHeightThreshold &&
    localY < rect.height - edgeHeightThreshold
  ) {
    return 'center'
  }

  if (localX < splitWidthThreshold) {
    return 'left'
  }
  if (localX > splitWidthThreshold * 2) {
    return 'right'
  }
  return localY < rect.height / 2 ? 'up' : 'down'
}

export type PaneColumnSplitTarget = {
  groupId: string
  zone: Exclude<TabDropZone, 'center'>
}
