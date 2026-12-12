import { defineFixture } from '../../component-fixtures/component-fixture'
import { createEmptyRateLimitState } from '../../../../shared/rate-limit-state-factory'
import SidebarToolbar from './SidebarToolbar'
import { WorkspaceOverviewContent } from './WorkspaceOverview'
import type { SidebarHostOption } from './worktree-list/controls/sidebar-host-options'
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

const hosts: SidebarHostOption[] = [
  {
    id: 'local',
    label: 'Laptop',
    detail: '',
    kind: 'local',
    health: 'local',
    presence: 'local'
  },
  {
    id: 'ssh:hetzner',
    label: 'Hetzner box',
    detail: '',
    kind: 'ssh',
    health: 'available',
    presence: 'configured',
    aliasHostIds: ['ssh:hetzner']
  }
]

function Projects() {
  return (
    <div className="ra-sidebar flex min-h-0 flex-col">
      <div className="ra-side-list">
        <SidebarAgentGroups
          group="Machine"
          search=""
          activityOnly={false}
          matches={rows}
          projects={[
            { id: 'orca', label: 'Orca', hostId: 'local', target: 'orca' },
            { id: 'workspace', label: 'Workspace', hostId: 'ssh:hetzner', target: 'workspace' }
          ]}
          hosts={hosts}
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
      <SidebarToolbar hostDialog={null} onHostDialogChange={() => {}} />
    </div>
  )
}

export const branches = defineFixture({
  width: 300,
  store: { activeWorktreeId: 'ev' },
  interact: async (frame) => {
    const opened = frame.querySelectorAll('.ra-project-tree[data-project-open]')
    const safure = frame.querySelector<HTMLButtonElement>('[data-ra-project-id="safure"]')
    const folded = safure?.closest('.ra-project-tree')
    const branch = frame.querySelector('.ra-agent-row[data-current="true"] .ra-project-branch')
    if (
      opened.length !== 1 ||
      !folded?.querySelector('.ra-project-branches[inert]') ||
      !branch ||
      getComputedStyle(branch).display === 'none'
    ) {
      throw new Error('Expected one open project, an active branch and a folded SAFURE project')
    }
    const nextPaint = () =>
      new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)))
    safure?.click()
    await nextPaint()
    if (
      safure?.getAttribute('aria-expanded') !== 'true' ||
      opened[0].hasAttribute('data-project-open')
    ) {
      throw new Error('Opening SAFURE must fold EcoValley')
    }
    frame.querySelector<HTMLButtonElement>('[data-ra-project-id="ev"]')?.click()
    await nextPaint()
    if (
      safure.getAttribute('aria-expanded') !== 'false' ||
      !opened[0].hasAttribute('data-project-open')
    ) {
      throw new Error('Opening EcoValley must fold SAFURE')
    }
  },
  render: () => <Projects />
})

const usage = createEmptyRateLimitState({
  codex: {
    provider: 'codex',
    status: 'ok',
    session: { usedPercent: 32, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: { usedPercent: 64, windowMinutes: 10080, resetsAt: null, resetDescription: null },
    updatedAt: 1,
    error: null
  },
  antigravity: {
    provider: 'antigravity',
    status: 'ok',
    session: null,
    weekly: null,
    buckets: [
      {
        name: 'Gemini',
        usedPercent: 45,
        windowMinutes: 10080,
        resetsAt: null,
        resetDescription: null
      }
    ],
    updatedAt: 1,
    error: null
  }
})

export const overview = defineFixture({
  width: 1000,
  store: { activeWorktreeId: 'ev' },
  render: () => (
    <div className="grid h-[620px] grid-cols-[260px_1fr_246px] gap-1.5 bg-background text-foreground">
      <Projects />
      <div className="my-1.5 min-w-0 rounded-lg border border-border bg-card">
        <div className="border-b border-border p-3 text-sm">
          EcoValley / Review inventory and reorders
        </div>
        <p className="p-4 text-sm text-muted-foreground">
          Sample workspace for the sidebar and Overview
        </p>
      </div>
      <aside className="ra-overview">
        <header>
          <h2>Overview</h2>
        </header>
        <WorkspaceOverviewContent
          hosts={hosts}
          workspaceHost={hosts[0]}
          repoName="EcoValley"
          repoRemote="github.com/example/ecovalley"
          usage={usage}
          models={{ codex: 'GPT-6.2', antigravity: 'Gemini' }}
        />
      </aside>
    </div>
  )
})
