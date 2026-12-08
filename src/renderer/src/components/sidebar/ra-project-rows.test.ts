import { expect, it, vi } from 'vitest'
import type { DashboardAgentRowWithLineage } from '@/components/dashboard/agent-row-lineage'
import { TEST_REPO } from '@/store/repos/repo.test-fixture'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { makeTab } from '@/store/terminals/terminal-tab.test-fixture'
import type { AppState } from '@/store/types'
import { makePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { folderWorkspaceKey } from '../../../../shared/workspace-scope'
import {
  buildRaProjects,
  resolveActiveAgentProject,
  resolveRaProjectWorkspace,
  selectRaProjectState
} from './ra-project-rows'
import { readSidebarAgentRows } from './use-sidebar-agent-rows'

vi.mock('./use-sidebar-agent-rows', () => ({ readSidebarAgentRows: vi.fn() }))

const LEAF = '11111111-1111-4111-8111-111111111111'
const emptyInputs: ReturnType<typeof readSidebarAgentRows>['inputs'] = {
  tabsByWorktree: {},
  unifiedTabsByWorktree: {},
  terminalLayoutsByTabId: {},
  ptyIdsByTabId: {},
  paneForegroundAgentByPaneKey: {},
  agentStatusByPaneKey: {},
  retainedAgentsByPaneKey: {},
  migrationUnsupportedByPtyId: {},
  orchestrationByWorktree: new Map(),
  runtimeAgentOrchestrationByPaneKey: {},
  runtimePaneTitlesByTabId: {},
  agentStatusEpoch: 0
}

function liveRow(
  tab: ReturnType<typeof makeTab>,
  leafId = LEAF,
  launchAttested = false
): DashboardAgentRowWithLineage {
  const paneKey = makePaneKey(tab.id, leafId)
  return {
    paneKey,
    tab,
    rowSource: 'live',
    agentType: 'codex',
    state: 'working',
    startedAt: 1,
    entry: {
      paneKey,
      state: 'working',
      prompt: '',
      updatedAt: 1,
      stateStartedAt: 1,
      stateHistory: [],
      launchAttested
    },
    lineage: { depth: 0, isFirstSibling: true, isLastSibling: true, childCount: 0 }
  }
}

it('keeps represented live and launching rows while dropping closed, exited and removed split panes', () => {
  const worktree = makeWorktree({ id: 'worktree', repoId: TEST_REPO.id })
  const leaf = LEAF
  const removedLeaf = '22222222-2222-4222-8222-222222222222'
  const split = makeTab({ id: 'split', worktreeId: worktree.id })
  const exited = makeTab({ id: 'exited', worktreeId: worktree.id })
  const launch = makeTab({
    id: 'launch',
    worktreeId: worktree.id,
    agentLaunchPane: { leafId: leaf }
  })
  const closed = makeTab({ id: 'closed', worktreeId: worktree.id })
  const state = selectRaProjectState({
    repos: [TEST_REPO],
    folderWorkspaces: [],
    projectGroups: [],
    filterRepoIds: [],
    workspaceHostScope: 'all'
  } as unknown as AppState)
  const projects = buildRaProjects(state, new Map([[worktree.id, worktree]]), {
    rows: [
      liveRow(split),
      liveRow(split, removedLeaf),
      liveRow(exited, leaf, true),
      liveRow(launch, leaf, true),
      liveRow(closed, leaf, true)
    ],
    inputs: {
      ...emptyInputs,
      tabsByWorktree: { [worktree.id]: [split, exited, launch] },
      terminalLayoutsByTabId: {
        split: {
          root: { type: 'leaf', leafId: leaf },
          activeLeafId: leaf,
          expandedLeafId: null
        }
      },
      ptyIdsByTabId: { split: ['live'], closed: ['stale'] }
    }
  })
  expect(projects[0]?.agents.map(({ paneKey }) => paneKey)).toEqual([
    makePaneKey('split', leaf),
    makePaneKey('launch', leaf)
  ])
})

it('nests workers and in-pane agents under the coordinator across worktrees', () => {
  const main = makeWorktree({ id: 'main', repoId: TEST_REPO.id, isMainWorktree: true })
  const child = makeWorktree({ id: 'child', repoId: TEST_REPO.id })
  const parent = liveRow(makeTab({ id: 'parent', worktreeId: main.id }))
  const worker = liveRow(makeTab({ id: 'worker', worktreeId: child.id }))
  worker.entry.orchestration = { parentPaneKey: parent.paneKey }
  const subagent: DashboardAgentRowWithLineage = {
    ...worker,
    paneKey: 'subagent',
    rowSource: 'subagent',
    activationPaneKey: worker.paneKey,
    entry: {
      ...worker.entry,
      paneKey: 'subagent',
      orchestration: { parentPaneKey: worker.paneKey }
    }
  }
  const state = selectRaProjectState({
    repos: [TEST_REPO],
    folderWorkspaces: [],
    projectGroups: [],
    filterRepoIds: [],
    workspaceHostScope: 'all'
  } as unknown as AppState)
  const projects = buildRaProjects(
    state,
    new Map([
      [main.id, main],
      [child.id, child]
    ]),
    {
      rows: [worker, subagent, parent],
      inputs: {
        ...emptyInputs,
        tabsByWorktree: { [main.id]: [parent.tab], [child.id]: [worker.tab] },
        ptyIdsByTabId: { parent: ['parent-pty'], worker: ['worker-pty'] }
      }
    }
  )
  expect(
    projects[0]?.agents.map(({ paneKey, lineage }) => [
      paneKey,
      lineage.parentPaneKey,
      lineage.childCount
    ])
  ).toEqual([
    [makePaneKey('parent', LEAF), undefined, 1],
    [makePaneKey('worker', LEAF), makePaneKey('parent', LEAF), 1],
    ['subagent', makePaneKey('worker', LEAF), 0]
  ])
})

it('uses the project order for digits and recovers the last workspace without a selection', () => {
  const first = { ...TEST_REPO, id: 'first' }
  const second = { ...TEST_REPO, id: 'second' }
  const head = makeWorktree({ id: 'head', repoId: first.id, isMainWorktree: true })
  const child = makeWorktree({ id: 'child', repoId: first.id })
  const other = makeWorktree({ id: 'other', repoId: second.id })
  const state = {
    repos: [second, first],
    worktreesByRepo: { first: [child, head], second: [other] },
    folderWorkspaces: [],
    projectGroups: [],
    filterRepoIds: [],
    workspaceHostScope: 'all',
    projectOrderBy: 'manual',
    activeWorkspaceKey: null,
    activeWorktreeId: 'child',
    worktreeNavHistory: ['child', 'tasks'],
    worktreeNavHistoryIndex: 1
  } as unknown as AppState
  vi.mocked(readSidebarAgentRows).mockReturnValue({ rows: [], inputs: emptyInputs })
  expect(resolveRaProjectWorkspace(state, 0)).toBe('other')
  expect(resolveRaProjectWorkspace(state, 1)).toBe('head')
  expect(resolveRaProjectWorkspace({ ...state, activeWorktreeId: null }, 'recent')).toBe('child')
})

it('cycles working and needs-you projects in sidebar order and wraps in both directions', () => {
  const idle = makeWorktree({ id: 'idle-main', repoId: 'idle' })
  const main = makeWorktree({ id: 'working-main', repoId: 'working', isMainWorktree: true })
  const child = makeWorktree({ id: 'working-child', repoId: 'working' })
  const remote = makeWorktree({ id: 'remote-main', repoId: 'remote', hostId: 'ssh:build' })
  const empty = makeWorktree({ id: 'empty-main', repoId: 'empty' })
  const folder = makeFolderWorkspace({ id: 'waiting' })
  const idleRow = liveRow(makeTab({ id: 'idle', worktreeId: idle.id }))
  idleRow.state = 'idle'
  const workingRow = liveRow(makeTab({ id: 'working', worktreeId: child.id }))
  const remoteRow = liveRow(makeTab({ id: 'remote', worktreeId: remote.id }))
  const waitingRow = liveRow(makeTab({ id: 'waiting', worktreeId: folderWorkspaceKey(folder.id) }))
  waitingRow.state = 'waiting'
  waitingRow.entry.state = 'waiting'
  const rows = [remoteRow, waitingRow, idleRow, workingRow]
  vi.mocked(readSidebarAgentRows).mockReturnValue({
    rows,
    inputs: {
      ...emptyInputs,
      tabsByWorktree: Object.fromEntries(rows.map(({ tab }) => [tab.worktreeId, [tab]])),
      ptyIdsByTabId: Object.fromEntries(rows.map(({ tab }) => [tab.id, [`pty-${tab.id}`]]))
    }
  })
  const state = {
    repos: [
      { ...TEST_REPO, id: 'working' },
      { ...TEST_REPO, id: 'remote', executionHostId: 'ssh:build' },
      { ...TEST_REPO, id: 'idle' },
      { ...TEST_REPO, id: 'empty' }
    ],
    worktreesByRepo: { idle: [idle], working: [main, child], remote: [remote], empty: [empty] },
    folderWorkspaces: [folder],
    projectGroups: [],
    filterRepoIds: [],
    workspaceHostScope: 'all',
    projectOrderBy: 'manual',
    sshTargetLabels: new Map(),
    sleepingAgentSessionsByPaneKey: {},
    acknowledgedAgentsByPaneKey: {},
    activeWorkspaceKey: null,
    activeWorktreeId: 'working-child'
  } as unknown as AppState

  expect(resolveActiveAgentProject(state, 'down')?.workspaceId).toBe('folder:waiting')
  expect(resolveActiveAgentProject(state, 'up')).toEqual({
    workspaceId: 'remote-main',
    executionHostId: 'ssh:build'
  })
  expect(
    resolveActiveAgentProject({ ...state, activeWorktreeId: 'idle-main' }, 'up')?.workspaceId
  ).toBe('working-child')
  expect(
    resolveActiveAgentProject({ ...state, activeWorktreeId: 'remote-main' }, 'down')?.workspaceId
  ).toBe('working-child')
  expect(
    resolveActiveAgentProject({ ...state, activeWorkspaceKey: 'folder:waiting' }, 'down')
      ?.workspaceId
  ).toBe('remote-main')
  expect(
    resolveActiveAgentProject({ ...state, sidebarAgentGrouping: 'Company' }, 'up')?.workspaceId
  ).toBe('folder:waiting')
  expect(
    resolveActiveAgentProject({ ...state, sidebarAgentGrouping: 'Company' }, 'down')?.workspaceId
  ).toBe('remote-main')
  const unselected = { ...state, activeWorktreeId: null }
  expect(resolveActiveAgentProject(unselected, 'down')?.workspaceId).toBe('working-child')
  expect(resolveActiveAgentProject(unselected, 'up')?.workspaceId).toBe('remote-main')

  waitingRow.entry.updatedAt = 2
  expect(
    resolveActiveAgentProject({ ...state, projectOrderBy: 'recent' }, 'down')?.workspaceId
  ).toBe('remote-main')

  workingRow.state = 'done'
  remoteRow.state = 'idle'
  waitingRow.state = 'done'
  expect(resolveActiveAgentProject(state, 'down')).toBeUndefined()
  expect(resolveActiveAgentProject(state, 'up')).toBeUndefined()
})
