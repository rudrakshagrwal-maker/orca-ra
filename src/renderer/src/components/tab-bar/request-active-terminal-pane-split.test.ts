// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { requestActiveTerminalPaneSplit, takePendingTerminalPaneSplit } from './request-active-terminal-pane-split'

it('keeps a restoring tab’s split until that tab can consume it once', () => {
  requestActiveTerminalPaneSplit({ tabId: 'restoring', direction: 'horizontal' })
  expect(takePendingTerminalPaneSplit('unrelated')).toBeUndefined()
  expect(takePendingTerminalPaneSplit('restoring')).toEqual({
    tabId: 'restoring',
    direction: 'horizontal'
  })
  expect(takePendingTerminalPaneSplit('restoring')).toBeUndefined()
})
