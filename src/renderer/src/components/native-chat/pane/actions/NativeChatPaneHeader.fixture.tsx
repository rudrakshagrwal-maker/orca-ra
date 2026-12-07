import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { NativeChatPaneHeader } from './NativeChatPaneHeader'

export const settings = defineFixture({
  width: 420,
  render: () => (
    <div className="relative bg-background p-6 pb-20">
      <NativeChatPaneHeader
        tabId="fixture-chat"
        worktreeId="fixture-workspace"
        nativeChat={{ sessionId: 'fixture-session', agent: undefined }}
        focused
        colorScheme={undefined}
      />
    </div>
  ),
  interact: (frame) => {
    frame
      .querySelector<HTMLButtonElement>('button[aria-label="Chat settings"]')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  }
})
