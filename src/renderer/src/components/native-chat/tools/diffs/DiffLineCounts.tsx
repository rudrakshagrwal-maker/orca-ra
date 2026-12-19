import React from 'react'
import { cn } from '@/lib/class-names'

export function DiffLineCounts({
  added,
  removed,
  size = 'xs'
}: {
  added?: number
  removed?: number
  size?: 'xs' | 'sm'
}): React.JSX.Element | null {
  const hasAdded = typeof added === 'number' && added > 0
  const hasRemoved = typeof removed === 'number' && removed > 0
  if (!hasAdded && !hasRemoved) {
    return null
  }
  return (
    <span className={cn('shrink-0 tabular-nums', size === 'sm' ? 'text-xs' : 'text-3xs')}>
      {hasAdded && <span className="text-chat-diff-added">+{added}</span>}
      {hasAdded && hasRemoved && <span> </span>}
      {hasRemoved && <span className="text-chat-diff-removed">-{removed}</span>}
    </span>
  )
}
