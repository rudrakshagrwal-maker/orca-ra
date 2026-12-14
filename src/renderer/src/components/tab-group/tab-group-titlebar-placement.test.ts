import { describe, expect, it } from 'vitest'
import type { TabGroupLayoutNode } from '../../../../shared/tab-types'
import { getTabGroupTitlebarPlacement } from './tab-group-titlebar-placement'

function leaf(groupId: string): TabGroupLayoutNode {
  return { type: 'leaf', groupId }
}

function split(
  direction: 'horizontal' | 'vertical',
  first: TabGroupLayoutNode,
  second: TabGroupLayoutNode,
  ratio = 0.5
): TabGroupLayoutNode {
  return { type: 'split', direction, first, second, ratio }
}

describe('tab group titlebar placement', () => {
  it('appends the lower left group to the left titlebar without moving the right group', () => {
    const layout = split('horizontal', split('vertical', leaf('top'), leaf('lower')), leaf('right'))
    const { hosts, placements } = getTabGroupTitlebarPlacement(layout)

    expect([...hosts]).toEqual(['top'])
    expect([...placements]).toEqual([['lower', { hostGroupId: 'top', order: 1 }]])
  })

  it('orders nested lower groups by row and assigns them to the top column over their center', () => {
    const layout = split(
      'vertical',
      split('horizontal', leaf('top-left'), leaf('top-right'), 0.6),
      split(
        'horizontal',
        split('vertical', leaf('middle-left'), leaf('bottom-left')),
        leaf('middle-right')
      )
    )
    const { hosts, placements } = getTabGroupTitlebarPlacement(layout)

    expect([...hosts]).toEqual(['top-left', 'top-right'])
    expect([...placements]).toEqual([
      ['middle-left', { hostGroupId: 'top-left', order: 1 }],
      ['middle-right', { hostGroupId: 'top-right', order: 2 }],
      ['bottom-left', { hostGroupId: 'top-left', order: 3 }]
    ])
  })
})
