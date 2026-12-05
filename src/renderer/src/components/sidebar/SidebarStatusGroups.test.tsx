// @vitest-environment happy-dom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import type { SidebarRow } from './sidebar-agent-list'
import { SidebarStatusGroups } from './SidebarStatusGroups'

function session(id: string, state: SidebarRow['state']): SidebarRow {
  return {
    id,
    tab: {
      id,
      worktreeId: 'project',
      title: id,
      customTitle: null,
      color: null,
      ptyId: null,
      sortOrder: 0,
      createdAt: 1000
    },
    title: id,
    project: 'Project',
    companyId: 'project',
    hostId: 'local',
    state,
    timestamp: 1000,
    pinned: false,
    closed: false
  }
}

afterEach(cleanup)

it('moves the parent of an urgent worker to the first group while keeping other sessions separate', () => {
  const parent = session('Coordinator', 'Done')
  const workers = new Map([[parent.id, [session('Code review', 'Needs you')]]])
  render(
    <SidebarStatusGroups
      roots={[session('Older task', 'Done'), session('Write docs', 'Working'), parent]}
      workersByParent={workers}
      renderRow={(row) => <li key={row.id}>{row.title}</li>}
      searching={false}
    />
  )

  const sections = screen.getAllByRole('region')
  expect(sections.map((section) => within(section).getByRole('listitem').textContent)).toEqual([
    'Coordinator',
    'Write docs',
    'Older task'
  ])
})
