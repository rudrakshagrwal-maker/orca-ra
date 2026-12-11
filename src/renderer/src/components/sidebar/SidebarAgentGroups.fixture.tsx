import { defineFixture } from '../../component-fixtures/component-fixture'
import { createEmptyRateLimitState } from '../../../../shared/rate-limit-state-factory'
import SidebarToolbar from './SidebarToolbar'
import { WorkspaceOverview, WorkspaceOverviewContent } from './WorkspaceOverview'
import type { SidebarHostOption } from './worktree-list/controls/sidebar-host-options'
import { SidebarAgentGroups } from './SidebarAgentGroups'
import type { SidebarRow } from './sidebar-agent-list'
import { SidebarAgentRows } from './SidebarAgentRows'
import { useAppStore } from '@/store'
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
  dotState: index === 0 ? 'working' : undefined,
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

const claudeLead = { ...rows[0], title: 'Claude lead' }

const workerRows: SidebarRow[] = ['Codex: Supplier lead times', 'Codex: Restock thresholds'].map(
  (title, index) => ({
    ...rows[0],
    id: `worker-${index}`,
    tab: { ...rows[0].tab, id: `worker-${index}`, title },
    title,
    agentType: 'codex',
    dotState: index === 0 ? 'working' : undefined
  })
)

const workerParents = new Map(workerRows.map(({ id }) => [id, rows[0].id]))

function Projects({ withWorkers = false }: { withWorkers?: boolean }) {
  const collapsed = useAppStore((state) => state.collapsedGroups)
  const toggleCollapsed = useAppStore((state) => state.toggleCollapsedGroup)
  const matches = withWorkers ? [claudeLead, ...workerRows, ...rows.slice(1)] : rows
  const byId = new Map(matches.map((row) => [row.id, row]))
  return (
    <div className="ra-sidebar flex min-h-0 flex-col">
      <div className="ra-side-list">
        <SidebarAgentGroups
          group="Machine"
          search=""
          activityOnly={false}
          matches={matches}
          projects={[
            { id: 'orca', label: 'Orca', hostId: 'local', target: 'orca' },
            { id: 'workspace', label: 'Workspace', hostId: 'ssh:hetzner', target: 'workspace' }
          ]}
          hosts={hosts}
          renderRows={(items) => (
            <SidebarAgentRows
              items={items}
              byId={byId}
              parents={withWorkers ? workerParents : new Map()}
              byPriority={false}
              statusOpen={false}
              search=""
              now={0}
              collapsed={collapsed}
              toggleCollapsed={toggleCollapsed}
              hasUnread={(row) => row.id === '3'}
              isHighlighted={(row) => row.id === (withWorkers ? 'worker-1' : '0')}
              onActivate={() => {}}
              onRetire={() => {}}
            />
          )}
        />
      </div>
      <SidebarToolbar />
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
    if (opened.length !== 1 || !folded?.querySelector('.ra-project-branches[inert]')) {
      throw new Error('Expected one open project and a folded SAFURE project')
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

export const workers = defineFixture({
  width: 334,
  store: { activeWorktreeId: 'ev' },
  interact: async (frame) => {
    const toggle = frame.querySelector<HTMLButtonElement>('[aria-label^="Hide workers for"]')
    const workers = () => frame.querySelectorAll('.ra-agent-workers > li').length
    const nextPaint = () =>
      new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)))
    if (!toggle || workers() !== 2) {
      throw new Error('The Claude lead must show two worker sessions')
    }
    toggle.click()
    await nextPaint()
    if (workers() !== 0 || toggle.getAttribute('aria-expanded') !== 'false') {
      throw new Error('The Claude lead must fold its workers')
    }
    toggle.click()
    await nextPaint()
    if (workers() !== 2 || toggle.getAttribute('aria-expanded') !== 'true') {
      throw new Error('The Claude lead must reopen its workers')
    }
  },
  render: () => <Projects withWorkers />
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
  store: { activeWorktreeId: 'ev', rightSidebarOpen: true },
  interact: async (frame) => {
    const header = frame.querySelector('.ra-overview header')
    if (header?.textContent !== 'Overview' || header.querySelector('button')) {
      throw new Error('Overview must have a title-only header')
    }
    const nextPaint = () =>
      new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)))
    header.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, button: 2 }))
    await nextPaint()
    const closeItem = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(
      (item) => item.textContent === 'Close Overview'
    )
    if (!closeItem) {
      throw new Error('Overview must have a close command in its context menu')
    }
    closeItem.click()
    await nextPaint()
    if (frame.querySelector('.ra-overview')) {
      throw new Error('Close Overview must hide the panel')
    }
    useAppStore.getState().toggleRightSidebar()
    await nextPaint()
    if (!frame.querySelector('.ra-overview')) {
      throw new Error('The right sidebar toggle must reopen Overview')
    }
  },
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
      <WorkspaceOverview>
        <WorkspaceOverviewContent
          hosts={hosts}
          workspaceHost={hosts[0]}
          repoName="EcoValley"
          repoRemote="github.com/example/ecovalley"
          usage={usage}
          models={{ codex: 'GPT-6.2', antigravity: 'Gemini' }}
        />
      </WorkspaceOverview>
    </div>
  )
})
