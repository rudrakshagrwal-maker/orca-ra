import { expect, it } from 'vitest'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host'
import { groupSidebarProjects, type SidebarRow } from './sidebar-agent-list'
import { projectSidebarAgentTree } from './sidebar-agent-tree'

function agentRow(id: string, worktreeId: string): SidebarRow {
  return {
    id,
    tab: {
      id,
      worktreeId,
      title: id,
      customTitle: null,
      color: null,
      ptyId: null,
      sortOrder: 0,
      createdAt: 1
    },
    title: id,
    project: worktreeId,
    companyId: 'repo-orca',
    hostId: LOCAL_EXECUTION_HOST_ID,
    state: 'Working',
    timestamp: 1,
    pinned: false,
    closed: false
  }
}

it('groups four worktrees under the repo with one coordinator and keeps empty projects', () => {
  const coordinator = agentRow('claude', 'orca-main')
  const rows = [
    agentRow('codex-ui', 'ra-ui'),
    agentRow('codex-restore', 'ra-restore'),
    agentRow('codex-final', 'ra-final'),
    coordinator
  ]
  const projects = groupSidebarProjects(
    rows,
    [
      { id: 'repo-orca', label: 'Orca', hostId: LOCAL_EXECUTION_HOST_ID, target: 'orca-main' },
      { id: 'repo-empty', label: 'Empty project', hostId: LOCAL_EXECUTION_HOST_ID, target: 'empty' }
    ],
    true
  )

  expect(projects.map(({ id, label, target }) => [id, label, target])).toEqual([
    ['repo-orca', 'Orca', 'orca-main'],
    ['repo-empty', 'Empty project', 'empty']
  ])
  expect(projects[1].items).toEqual([])
  const { roots, workersByParent } = projectSidebarAgentTree(
    projects[0].items,
    new Map(rows.map((row) => [row.id, row])),
    new Map([
      ['codex-ui', 'claude'],
      ['codex-restore', 'claude'],
      ['codex-final', 'claude']
    ])
  )
  expect(roots.map(({ id, tab }) => [id, tab.worktreeId])).toEqual([['claude', 'orca-main']])
  expect(workersByParent.get('claude')?.map(({ tab }) => tab.worktreeId)).toEqual([
    'ra-ui',
    'ra-restore',
    'ra-final'
  ])
})
