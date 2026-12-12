import { defineFixture } from '../../component-fixtures/component-fixture'
import { SidebarAgentGroups } from './SidebarAgentGroups'
import type { SidebarRow } from './sidebar-agent-list'
import { SidebarAgentTreeRow } from './SidebarAgentTreeRow'
import './ra-sidebar.css'

const rows: SidebarRow[] = [
  ['ev', 'EcoValley', 'Review inventory and reorders', 'claude'],
  ['ev', 'EcoValley', 'Check supplier notes', 'shell'],
  ['safure', 'SAFURE', 'Review listing changes', 'codex'],
  ['a2z', 'A2Z Livestock', 'Check the product site', 'codex']
].map(([companyId, project, title, agentType], index) => ({
  id: String(index),
  tab: {
    id: String(index),
    ptyId: null,
    worktreeId: companyId,
    title,
    customTitle: null,
    color: null,
    sortOrder: index,
    createdAt: 0
  },
  companyId,
  project,
  title,
  agentType,
  hostId: 'local',
  state: 'Working',
  timestamp: 0,
  pinned: false,
  closed: false
}))

export const branches = defineFixture({
  width: 300,
  store: { collapsedGroups: new Set(['ra:sidebar-group:mc:local:safure']) },
  interact: (frame) => {
    const rail = frame.querySelector('.ra-project-rail-marker[data-visible]')
    const fold = frame.querySelector('[data-ra-project-id="safure"]')?.closest('.ra-project-tree')
    const branch = frame.querySelector('.ra-agent-row[data-current="true"] .ra-project-branch')
    if (!rail || !fold?.querySelector('.ra-project-branches[inert]') || !branch) {
      throw new Error(
        `Expected project marker, fold and branch: ${Boolean(rail)}, ${Boolean(fold?.querySelector('.ra-project-branches[inert]'))}, ${Boolean(branch)}`
      )
    }
    if (getComputedStyle(branch).display === 'none') {
      throw new Error('The active project branch is hidden')
    }
  },
  render: () => (
    <div className="ra-sidebar ra-side-list">
      <SidebarAgentGroups
        group="Machine"
        search=""
        activityOnly={false}
        matches={rows}
        projects={[{ id: 'orca', label: 'Orca', hostId: 'local', target: 'orca' }]}
        hosts={[
          {
            id: 'local',
            label: 'Laptop',
            detail: '',
            kind: 'local',
            health: 'local',
            presence: 'local'
          }
        ]}
        renderRows={(items) => (
          <ul>
            {items.map((row) => (
              <li key={row.id}>
                <SidebarAgentTreeRow
                  displayLabel={row.agentType ?? 'Terminal'}
                  terminalTitle={row.title}
                  agentType={row.agentType}
                  dotState={row.id === '0' ? 'working' : undefined}
                  isUnvisited={row.id === '3'}
                  highlighted={row.id === '0'}
                  onActivate={() => {}}
                />
              </li>
            ))}
          </ul>
        )}
        onHostDialogChange={() => {}}
      />
    </div>
  )
})
