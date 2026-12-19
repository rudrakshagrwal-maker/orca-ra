// @vitest-environment happy-dom
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { createGlobalSettingsFixture } from '../../../../shared/global-settings-test-fixture'
import { makePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { launchAgentSessionContinuation } from '@/lib/agent-session/launch/continuation/launch-agent-session-continuation'
import {
  bindTerminalUsagePause,
  terminalUsageHandoff
} from '../terminal-pane/agent-status/terminal-usage-pause'
import type { ConnectPanePtySession } from '../terminal-pane/pty-connection/connect-pane-pty-session'
import { UsageLimitHandoff } from './UsageLimitHandoff'

const { write, leafId } = vi.hoisted(() => ({
  write: vi.fn(),
  leafId: '11111111-1111-4111-8111-111111111111'
}))
vi.mock('@/store', async () => ({ useAppStore: (await import('zustand')).create(() => ({})) }))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: vi.fn() }))
vi.mock('@/lib/files/access/file-owner-runtime-target', () => ({
  getRuntimeTargetForWorktreeOwner: () => ({ kind: 'local' })
}))
vi.mock('@/runtime/hosted-terminals/mounted-surfaces/mounted-terminal-tab-registry', () => ({
  findRegisteredTerminalTab: () => ({
    tab: {
      worktreeId: 'project',
      getManager: () => ({ getPanes: () => [{ leafId, terminal: { write } }] })
    }
  })
}))
vi.mock('@/lib/agent-session/launch/continuation/launch-agent-session-continuation', () => ({
  launchAgentSessionContinuation: vi.fn(async () => true)
}))
vi.mock('../terminal-pane/layout/split/terminal-pane-split-request-routing', () => ({
  holdTerminalPaneMount: () => () => {}
}))
vi.mock('../terminal-pane/pty-connection/input/codex-pane-stale', () => ({
  isCodexPaneStale: () => false
}))
vi.mock('../terminal-pane/snapshots/replay-guard', () => ({ isPaneReplaying: () => false }))
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

it.each(['codex', 'claude'] as const)(
  'hands off a detected %s limit only after opt-in and cancels resume on delivery',
  async (agent) => {
    const paneKey = makePaneKey('source', leafId)
    useAppStore.setState({
      settings: createGlobalSettingsFixture({}),
      tabsByWorktree: {},
      agentStatusByPaneKey: {
        [paneKey]: {
          paneKey,
          agentType: agent,
          state: 'working',
          stateStartedAt: 1,
          updatedAt: 1,
          stateHistory: [],
          prompt: 'Finish the review'
        }
      }
    })
    vi.mocked(callRuntimeRpc).mockImplementation(async (_target, method) => {
      if (method === 'terminal.resolvePane') {
        return { terminal: { handle: 'term_1' } }
      }
      if (method === 'terminal.show') {
        return { terminal: { worktreeId: 'project', worktreePath: '/src' } }
      }
      if (method === 'terminal.readChat') {
        return {
          chat: {
            handle: 'term_1',
            messages: [{ role: 'assistant', text: 'Two fixes remain' }],
            hasMore: false
          }
        }
      }
      if (method === 'git.status') {
        return {
          entries: [{ path: 'report.ts', area: 'staged', status: 'added', added: 2, removed: 0 }]
        }
      }
      throw new Error(method)
    })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- Only the live transport identity and pane key are used when detecting a pause.
    const session = {
      cacheKey: paneKey,
      deps: { tabId: 'source', worktreeId: 'project' },
      transport: { getPtyId: () => 'pty_1' }
    } as unknown as ConnectPanePtySession
    const limit = bindTerminalUsagePause(session, () => true)
    try {
      render(<UsageLimitHandoff />)
      act(() =>
        limit.observe(
          agent === 'codex'
            ? "ERROR: You've hit your usage limit."
            : "You've hit your session limit."
        )
      )
      expect(terminalUsageHandoff(paneKey)).toBeTypeOf('function')
      expect(launchAgentSessionContinuation).not.toHaveBeenCalled()
      act(() =>
        useAppStore.setState({
          settings: createGlobalSettingsFixture({ autoHandoffOnUsageLimit: true })
        })
      )
      await waitFor(() => expect(launchAgentSessionContinuation).toHaveBeenCalledOnce())
      const launch = vi.mocked(launchAgentSessionContinuation).mock.calls[0]![0]
      expect(launch.agent).toBe(agent === 'codex' ? 'claude' : 'codex')
      expect(launch.prompt).toContain('Finish the review')
      expect(launch.prompt).toContain('Two fixes remain')
      expect(launch.prompt).toContain('report.ts +2 -0')
      expect(terminalUsageHandoff(paneKey)).toBeTypeOf('function')
      act(() => launch.onHandoffDelivered?.())
      expect(terminalUsageHandoff(paneKey)).toBeUndefined()
      expect(write).toHaveBeenCalledWith(
        expect.stringContaining(agent === 'codex' ? 'Claude' : 'Codex')
      )
    } finally {
      limit.dispose()
    }
  }
)
