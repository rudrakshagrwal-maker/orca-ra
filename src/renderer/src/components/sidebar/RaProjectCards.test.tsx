// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { DashboardAgentRowWithLineage } from '@/components/dashboard/agent-row-lineage'
import { TEST_REPO } from '@/store/repos/repo.test-fixture'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { makeTab } from '@/store/terminals/terminal-tab.test-fixture'
import { makePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { RaProjectCards } from './RaProjectCards'

const fixtures = vi.hoisted(() => ({
  rows: [] as DashboardAgentRowWithLineage[],
  inputs: {},
  state: {},
  worktrees: new Map()
}))

vi.mock('@/store', () => ({
  useAppStore: (select: (state: unknown) => unknown) => select(fixtures.state)
}))
vi.mock('@/store/slices/worktrees/listing/use-worktree-catalog', () => ({
  useWorktreeMap: () => fixtures.worktrees
}))
vi.mock('./use-sidebar-agent-rows', () => ({
  useSidebarAgentRows: () => ({ rows: fixtures.rows, inputs: fixtures.inputs })
}))
vi.mock('./sidebar-header-actions', () => ({ SidebarHeaderActions: () => null }))
vi.mock('@/lib/workspace/activation/worktree-activation', () => ({
  activateAndRevealWorkspace: vi.fn()
}))
vi.mock('./workspace-card/activity/use-worktree-agent-activation', () => ({
  activateWorktreeAgentPane: vi.fn()
}))
vi.mock('./workspace-card/activity/focused-agent-row-highlight', () => ({
  getFocusedAgentPaneKeyForWorktree: () => null
}))

afterEach(cleanup)

it('shows failures and interruptions in the actual project card', () => {
  const worktree = makeWorktree({ id: 'worktree', repoId: TEST_REPO.id, isMainWorktree: true })
  const tab = makeTab({ id: 'tab', worktreeId: worktree.id })
  const leaf = '11111111-1111-4111-8111-111111111111'
  const paneKey = makePaneKey(tab.id, leaf)
  const base = {
    paneKey,
    tab,
    rowSource: 'live',
    agentType: 'codex',
    state: 'done',
    startedAt: 1,
    lineage: { depth: 0, isFirstSibling: true, isLastSibling: true, childCount: 0 }
  } as const
  const entry = { paneKey, prompt: '', state: 'done', stateStartedAt: 1, updatedAt: 1, stateHistory: [] } as const
  const status = { ...entry, stateHistory: [], orchestration: { displayName: 'Codex session' } }
  fixtures.worktrees = new Map([[worktree.id, worktree]])
  fixtures.state = {
    repos: [TEST_REPO], folderWorkspaces: [], projectGroups: [], filterRepoIds: [], workspaceHostScope: 'all',
    openProjectCards: new Set<string>(), setProjectCardOpen: vi.fn()
  }
  fixtures.inputs = {
    tabsByWorktree: { [worktree.id]: [tab] },
    unifiedTabsByWorktree: {},
    terminalLayoutsByTabId: {},
    runtimePaneTitlesByTabId: {},
    paneForegroundAgentByPaneKey: {},
    ptyIdsByTabId: { [tab.id]: ['live'] }
  }
  fixtures.rows = [{ ...base, entry: {
    ...status, mainAgent: { state: 'done', outcome: 'failure', stateStartedAt: 1 }
  } }]
  const view = render(<RaProjectCards />)
  expect(screen.getByTitle('Codex session').getAttribute('data-state')).toBe('failed')
  fixtures.rows = [{ ...base, entry: { ...status, interrupted: true } }]
  view.rerender(<RaProjectCards />)
  expect(screen.getByTitle('Codex session').getAttribute('data-state')).toBe('interrupted')
})
