// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import type { NativeChatApi } from '../../../../../../preload/api/native-chat-api'
import { useAppStore } from '@/store'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  LEAF_ID,
  makeAgentEntry,
  makeGroup,
  makeTerminalTab,
  makeUnifiedTab
} from '@/components/test-support/workspace-layout-test-fixtures'
import { useTerminalPaneChatState } from '../../../terminal-pane/chat/use-terminal-pane-chat-state'
import { useTerminalPaneChatProjection } from '../../../terminal-pane/chat/use-terminal-pane-chat-projection'
import { TerminalPaneNativeChatPortal } from '../../../terminal-pane/chat/TerminalPaneNativeChatPortal'
import type { TerminalPaneController } from '../../../terminal-pane/controller/use-terminal-pane-controller'
import { useNativeChatToggleShortcut } from '../../pane/routing/use-native-chat-toggle-shortcut'
import { installNativeChatMessageListTestViewport } from '../../viewport/virtualization/native-chat-message-list-test-viewport'
import '../../NativeChatView'

const tabId = 'tab'
const worktreeId = 'workspace'
const toggle = () =>
  fireEvent.keyDown(document.body, { key: 'F11', code: 'F11', ctrlKey: true, shiftKey: true })

function mountTerminal(agent: 'claude' | 'codex' | null) {
  const group = makeGroup(worktreeId, [tabId])
  const tab = makeTerminalTab(tabId, worktreeId, 'Shell')
  const status =
    agent &&
    makeAgentEntry(tabId, 'waiting', Date.now(), {
      agentType: agent,
      providerSession: { key: 'session_id', id: 'running-session' }
    })
  useAppStore.setState({
    activeWorktreeId: worktreeId,
    groupsByWorktree: { [worktreeId]: [group] },
    activeGroupIdByWorktree: { [worktreeId]: group.id },
    tabsByWorktree: { [worktreeId]: [tab] },
    unifiedTabsByWorktree: { [worktreeId]: [makeUnifiedTab(tabId, worktreeId, tabId, 'Shell')] },
    agentStatusByPaneKey: status ? { [status.paneKey]: status } : {}
  })
  const container = document.createElement('div')
  const element = document.createElement('div')
  container.append(element)
  const pane = { id: 1, leafId: LEAF_ID, container, terminal: { element, focus: vi.fn() } }
  const managerRef = { current: { getPanes: () => [pane], getActivePane: () => pane } }
  function Terminal() {
    useNativeChatToggleShortcut(worktreeId, true)
    const [chatLeafId, setChatLeafId] = useState<string | null>(null)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the controller fields read by the chat hooks are needed.
    const controller = {
      tabId,
      worktreeId,
      managerRef,
      chatLeafId,
      setChatLeafId,
      tabWideAgentHintLeafId: LEAF_ID,
      paneCount: 1,
      onAgentExitedRef: { current: null },
      nativeChatTranscriptIsLocalReadable: true,
      contextMenu: { open: false },
      contextMenuLeafId: LEAF_ID,
      getContextMenuLeafId: () => LEAF_ID,
      activePane: pane,
      managedPanes: [pane],
      paneTitles: {},
      isRendererVisible: true,
      paneTransportsRef: { current: new Map([[1, { getPtyId: () => tab.ptyId }]]) }
    } as unknown as TerminalPaneController
    Object.assign(controller, useTerminalPaneChatState(controller))
    Object.assign(controller, useTerminalPaneChatProjection(controller), {
      readNativeChatTerminalDraft: () => null,
      readNativeChatTerminalScreen: () => null
    })
    return (
      <TooltipProvider>
        {controller.contextMenuCanToggleChat ? (
          <button onClick={controller.handleContextMenuToggleNativeChat}>Toggle</button>
        ) : null}
        <TerminalPaneNativeChatPortal controller={controller} />
      </TooltipProvider>
    )
  }
  const wrapper = document.createElement('div')
  document.body.append(wrapper)
  wrapper.append(container)
  render(<Terminal />, { container: wrapper.appendChild(document.createElement('div')) })
  return element
}

describe('running agent terminal chat', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    useAppStore.setState(useAppStore.getInitialState())
    document.body.replaceChildren()
  })

  it('leaves a shell in terminal mode', () => {
    mountTerminal(null)
    expect(screen.queryByRole('button')).toBeNull()
    expect(toggle()).toBe(true)
    expect(useAppStore.getState().unifiedTabsByWorktree[worktreeId][0].viewMode).not.toBe('chat')
  })

  it.each(['claude', 'codex'] as const)(
    'streams the existing %s session and uncovers its terminal',
    async (agent) => {
      const restoreViewport = installNativeChatMessageListTestViewport()
      const close = vi.fn()
      const subscribe = vi.fn<NativeChatApi['subscribe']>(() => close)
      vi.stubGlobal('api', {
        ...window.api,
        nativeChat: { readSession: async () => ({ messages: [] }), subscribe }
      })
      try {
        const terminal = mountTerminal(agent)
        const button = screen.getByRole('button')
        if (agent === 'claude') {
          fireEvent.click(button)
        } else {
          toggle()
        }
        await screen.findByRole('textbox')
        expect(terminal.inert).toBe(true)
        const [args, emit] = subscribe.mock.calls[0]
        expect(args).toMatchObject({ agent, sessionId: 'running-session' })
        act(() =>
          emit({
            type: 'snapshot',
            hasMore: false,
            messages: [
              {
                id: '1',
                role: 'user',
                source: 'transcript',
                timestamp: null,
                blocks: [{ type: 'text', text: 'Existing question' }]
              }
            ]
          })
        )
        expect(await screen.findByText('Existing question')).toBeInTheDocument()
        act(() =>
          emit({
            type: 'appended',
            messages: [
              {
                id: '2',
                role: 'assistant',
                source: 'transcript',
                timestamp: null,
                blocks: [{ type: 'text', text: 'Streamed reply' }]
              }
            ]
          })
        )
        expect(await screen.findByText('Streamed reply')).toBeInTheDocument()
        toggle()
        expect(terminal.inert).toBe(false)
        expect(terminal.isConnected).toBe(true)
        expect(useAppStore.getState().tabsByWorktree[worktreeId][0].ptyId).toBe('pty-tab')
        expect(close).toHaveBeenCalled()
      } finally {
        restoreViewport()
      }
    }
  )
})
