import { describe, expect, it } from 'vitest'
import type { AgentStatusEntry } from '../../../../shared/agent-status/contracts/agent-status-types'
import type { AgentStateHistoryEntry } from '../../../../shared/agent-status/lifecycle/agent-state-history'

import type { Tab } from '../../../../shared/tab-types'
import { structuredAgentSessionPaneKey } from '../../../../shared/agent-session/view/structured-agent-session-projection'
import { countActivityUnread } from './useActivityUnreadCount'
import { buildActivityEvents } from './activity-event-builder'

import { makeRepo, makeTab, makeWorktree, PANE_KEY } from './ActivityPrototypePage-test-fixtures'

{
  function historyEntry(
    startedAt: number,
    state: AgentStateHistoryEntry['state']
  ): AgentStateHistoryEntry {
    return { state, prompt: `prompt-${startedAt}`, startedAt }
  }

  function build(args: {
    entries?: Record<string, AgentStatusEntry>
    activityClearedAtByPaneKey?: Record<string, number>
    now?: number
  }) {
    const repo = makeRepo()
    const worktree = makeWorktree()
    const tab = makeTab()
    return buildActivityEvents({
      chatNames: new Map(),
      agentStatusByPaneKey: args.entries ?? {},
      retainedAgentsByPaneKey: {},
      tabsByWorktree: { [worktree.id]: [tab] },
      worktreeMap: new Map([[worktree.id, worktree]]),
      repoMap: new Map([[repo.id, repo]]),
      acknowledgedAgentsByPaneKey: {},
      activityClearedAtByPaneKey: args.activityClearedAtByPaneKey,
      now: args.now ?? 100_000
    })
  }

  it('removes a finished chat from Activity and unread when its tab closes', () => {
    const repo = makeRepo()
    const worktree = makeWorktree()
    const tab: Tab = {
      id: 'chat-1',
      entityId: 'session-1',
      worktreeId: worktree.id,
      groupId: 'group-1',
      customLabel: null,
      color: null,
      sortOrder: 0,
      createdAt: 1,
      contentType: 'agent-session',
      agentSessionAgent: 'codex',
      label: 'Codex chat'
    }
    const paneKey = structuredAgentSessionPaneKey(tab.id, tab.entityId)
    const entry: AgentStatusEntry = {
      paneKey,
      tabId: tab.id,
      worktreeId: worktree.id,
      state: 'done',
      terminalResumeEligible: false,
      agentType: 'codex',
      prompt: 'finish it',
      updatedAt: 2000,
      stateStartedAt: 2000,
      stateHistory: []
    }
    const args = {
      chatNames: new Map(),
      agentStatusByPaneKey: { [paneKey]: entry },
      retainedAgentsByPaneKey: {
        [paneKey]: {
          entry, worktreeId: worktree.id, tab: makeTab(), agentType: 'codex' as const, startedAt: 2000
        }
      },
      migrationUnsupportedByPtyId: {},
      tabsByWorktree: {},
      unifiedTabsByWorktree: { [worktree.id]: [tab] },
      worktreeMap: new Map([[worktree.id, worktree]]),
      repoMap: new Map([[repo.id, repo]]),
      acknowledgedAgentsByPaneKey: {},
      now: 3000
    }
    expect(buildActivityEvents(args).events.map((event) => event.entry.paneKey)).toEqual([paneKey])
    expect(countActivityUnread(args, args.now)).toBe(1)
    const closed = { ...args, unifiedTabsByWorktree: {} }
    expect(buildActivityEvents(closed).events).toEqual([])
    expect(countActivityUnread(closed, closed.now)).toBe(0)
  })

  describe('buildActivityEvents cleared cutoff', () => {
    const doneEntry: AgentStatusEntry = {
      state: 'done',
      prompt: 'finish it',
      updatedAt: 2_000,
      stateStartedAt: 2_000,
      paneKey: PANE_KEY,
      stateHistory: [historyEntry(1_000, 'done')],
      agentType: 'claude'
    }

    it('hides events stamped at or before the pane cutoff', () => {
      const { events } = build({
        entries: { [PANE_KEY]: doneEntry },
        activityClearedAtByPaneKey: { [PANE_KEY]: 2_000 }
      })
      expect(events).toHaveLength(0)
    })

    it('keeps events newer than the cutoff', () => {
      const { events } = build({
        entries: { [PANE_KEY]: doneEntry },
        activityClearedAtByPaneKey: { [PANE_KEY]: 1_000 }
      })
      expect(events.map((event) => event.timestamp)).toEqual([2_000])
    })
  })
}
