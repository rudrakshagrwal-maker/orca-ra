import { toast } from 'sonner'
import { projectView, releasedOutside } from '@/app-shell/use-project-window'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { RaAgentTile } from '@/components/ra-board/RaAgentMark'
import { RepoIconGlyph } from '@/components/repo/repo-icon'
import { launchInWorkspace } from '../ra-new-agent/launch-in-workspace'
import { RA_AGENT_LAUNCH_OPTIONS } from '../ra-new-agent/ra-agent-launch-options'
import { useState, type ReactNode } from 'react'
import { ChevronDown, Globe, Laptop, PencilRuler, Plus } from 'lucide-react'
import { openProjectBoardFromUi } from '@/lib/editor/file-operations/open-project-board'
import { useAppStore } from '@/store'
import { useNowSnapshot } from '@/hooks/use-now'
import {
  groupSidebarProjects,
  groupSidebarRows,
  sidebarActivityStatus,
  SIDEBAR_ACTIVITY_PRIORITY,
  type SidebarRow,
  type buildSidebarProjects
} from './sidebar-agent-list'
import { groupSidebarProjectsByHost } from './sidebar-project-order'
import { pairSidebarMachine, sidebarMachineName } from './SidebarToolbar'
import type { AddRemoteHostMode } from './host-admission/ssh/AddRemoteHostDialog'
import type { SidebarHostOption } from './worktree-list/controls/sidebar-host-options'

export const SIDEBAR_AGENT_GROUPS = ['Machine', 'Company', 'State', 'Time'] as const
type ActivityGrouping = 'session' | 'priority'

const startOfDay = (now: number): number => new Date(now).setHours(0, 0, 0, 0)

export function SidebarAgentGroups({
  group,
  search,
  activityOnly,
  activityGrouping,
  matches,
  projects,
  hosts,
  renderRows,
  onHostDialogChange
}: {
  group: (typeof SIDEBAR_AGENT_GROUPS)[number]
  search: string
  activityOnly: boolean
  activityGrouping?: ActivityGrouping
  matches: SidebarRow[]
  projects: ReturnType<typeof buildSidebarProjects>
  hosts: SidebarHostOption[]
  renderRows: (items: SidebarRow[], allFinished?: SidebarRow[]) => ReactNode
  onHostDialogChange: (mode: AddRemoteHostMode | null) => void
}): React.JSX.Element {
  const collapsed = useAppStore((s) => s.collapsedGroups)
  const toggleCollapsed = useAppStore((s) => s.toggleCollapsedGroup)
  const [revealedDone, setRevealedDone] = useState<ReadonlySet<string>>(new Set())
  const today = useNowSnapshot(30_000, startOfDay, group === 'Time')
  const repos = useAppStore((state) => state.repos)
  const repoById = new Map(repos.map((repo) => [repo.id, repo]))
  const projectIcon = (id: string) => {
    const repo = repoById.get(id)
    return (
      <RepoIconGlyph
        repoIcon={repo?.repoIcon}
        color={repo?.badgeColor}
        className="size-4 shrink-0"
        iconClassName="size-3.5"
      />
    )
  }

  if (activityGrouping === 'priority') {
    const byStatus = Map.groupBy(matches, sidebarActivityStatus)
    return (
      <>
        {SIDEBAR_ACTIVITY_PRIORITY.map((status) => {
          const items = byStatus.get(status)
          return items ? (
            <section key={status} className="ra-company">
              <h2 className="ra-group-heading" data-activity-status={status}>
                {status}
              </h2>
              {renderRows(items)}
            </section>
          ) : null
        })}
        {matches.length ? null : (
          <div className="ra-empty">{search ? 'No agents match' : 'No agents'}</div>
        )}
      </>
    )
  }

  // RA: both company and machine headers share drag, settings and detach.
  function projectActions(
    id: string,
    hostId?: string
  ): React.ButtonHTMLAttributes<HTMLButtonElement> {
    async function open(drag: boolean) {
      const view = projectView(useAppStore.getState(), id)
      if (typeof view === 'string') {
        toast.info(view)
        return
      }
      if (!(await window.api.projectWindow?.open(view, drag).catch(() => false))) {
        toast.info('Project stayed here. Check live local terminals and other project windows.')
      }
    }
    return {
      title: 'Drag outside Orca or right-click for project options',
      onContextMenu: async (event) => {
        event.preventDefault()
        const store = useAppStore.getState()
        const api = window.api.projectWindow
        const action = api ? await api.menu(projectView(store, id)) : 'settings'
        if (action === 'open') {
          void open(false)
        }
        if (action === 'settings') {
          store.openSettingsTarget({ pane: 'repo', repoId: id, hostId: hostId as never })
          store.openSettingsPage()
        }
      },
      onPointerDown: (event) => {
        if (
          !window.api.projectWindow ||
          event.button !== 0 ||
          !event.isPrimary ||
          event.pointerType === 'touch'
        ) {
          return
        }
        const button = event.currentTarget
        const { pointerId, clientX, clientY } = event
        const controller = new AbortController()
        const options = { signal: controller.signal }
        button.setPointerCapture(pointerId)
        function cancel() {
          controller.abort()
          if (button.hasPointerCapture(pointerId)) {
            button.releasePointerCapture(pointerId)
          }
        }
        window.addEventListener(
          'keydown',
          (e) => {
            if (e.key === 'Escape') {
              cancel()
            }
          },
          options
        )
        button.addEventListener('lostpointercapture', cancel, options)
        button.addEventListener('pointercancel', cancel, options)
        button.addEventListener(
          'pointerup',
          (e: PointerEvent) => {
            if (e.pointerId !== pointerId) {
              return
            }
            cancel()
            if (Math.hypot(e.clientX - clientX, e.clientY - clientY) < 6) {
              return
            }
            const swallow = (click: MouseEvent) => {
              click.preventDefault()
              click.stopPropagation()
            }
            button.addEventListener('click', swallow, { capture: true, once: true })
            setTimeout(() => button.removeEventListener('click', swallow, true), 0)
            if (releasedOutside(e.clientX, e.clientY, window.innerWidth, window.innerHeight)) {
              void open(true)
            }
          },
          options
        )
      }
    }
  }
  const section = (
    id: string,
    label: string,
    content: ReactNode,
    machine?: (typeof hosts)[number]
  ) => {
    const key = `ra:sidebar-group:${id}`
    const open = !!search || !collapsed.has(key)
    const isProject = id.startsWith('company:')
    const Icon = machine ? (machine.kind === 'local' ? Laptop : Globe) : ChevronDown
    return (
      <section
        key={id}
        className={machine ? 'ra-machine' : isProject ? 'ra-company ra-project-tree' : 'ra-company'}
      >
        <div className="ra-heading-line">
          <button
            type="button"
            className={isProject ? 'ra-company-label' : 'ra-group-heading'}
            aria-expanded={open}
            aria-disabled={!!search}
            {...(isProject
              ? projectActions(
                  id.slice('company:'.length),
                  projects.find((p) => p.id === id.slice('company:'.length))?.hostId
                )
              : {})}
            onClick={search ? undefined : () => toggleCollapsed(key)}
          >
            {isProject ? (
              projectIcon(id.slice('company:'.length))
            ) : (
              <Icon size={machine ? 14 : 9} aria-hidden="true" />
            )}
            <span className="ra-agent-title">{label}</span>
            {machine ? (
              <ChevronDown className="ra-fold ml-auto" size={12} aria-hidden="true" />
            ) : null}
          </button>
          {machine ? (
            <button
              type="button"
              className="ra-heading-action"
              aria-label={`New session on ${label}`}
              title={`New session on ${label}`}
              onClick={() =>
                useAppStore.getState().openModal('add-repo', { sessionHostId: machine.id })
              }
            >
              <Plus size={13} />
            </button>
          ) : null}
        </div>
        {open ? content : null}
      </section>
    )
  }

  const groupedProjects = groupSidebarProjects(
    group === 'Company' ? matches.filter((row) => !row.pinned) : matches,
    projects,
    !search && !activityOnly
  )
  const projectsByHost = groupSidebarProjectsByHost(groupedProjects, hosts)
  const unlisted = projectsByHost.get('unknown-host') ?? []
  function openAgentBar(workspaceId: string): void {
    window.dispatchEvent(new CustomEvent('ra:open-new-agent', { detail: { workspaceId } }))
  }
  const companiesForMachine = (groups: typeof groupedProjects, hostId: string) =>
    groups.map(({ id, label, items, target }) => {
      const workspaceId = target ?? items[0]?.tab.worktreeId
      const key = `ra:sidebar-group:mc:${hostId}:${id}`
      const open = !!search || !collapsed.has(key)
      return (
        <div key={key} className="ra-project-tree">
          <div className="ra-heading-line">
            <button
              type="button"
              className="ra-company-label"
              data-ra-project-id={id}
              {...projectActions(id, hostId)}
              aria-expanded={items.length ? open : undefined}
              onClick={
                search
                  ? undefined
                  : items.length
                    ? () => toggleCollapsed(key)
                    : workspaceId
                      ? () => openAgentBar(workspaceId)
                      : undefined
              }
            >
              {projectIcon(id)}
              <span className="truncate">{label}</span>
              {items.length ? (
                <ChevronDown className="ra-fold ml-auto" size={12} aria-hidden="true" />
              ) : null}
            </button>
            {workspaceId ? (
              // RA 7 Dec: one click on + shows the agents; one more click starts it in this project.
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="ra-heading-action ra-project-plus"
                    title={`New agent in ${label}`}
                    aria-label={`New agent in ${label}`}
                  >
                    <Plus size={14} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  {RA_AGENT_LAUNCH_OPTIONS.map(({ id: agent, label }) => (
                    <DropdownMenuItem
                      key={agent}
                      onSelect={() =>
                        void launchInWorkspace(workspaceId, agent).catch((error: unknown) =>
                          toast.error(error instanceof Error ? error.message : 'Could not start it')
                        )
                      }
                    >
                      <RaAgentTile agent={agent === 'terminal' ? null : agent} size={15} />
                      {label}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuItem onSelect={() => openProjectBoardFromUi(workspaceId)}>
                    <PencilRuler size={15} />
                    Excalidraw board
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
          {open && items.length ? renderRows(items) : null}
        </div>
      )
    })
  const flatGroups =
    group === 'State' || group === 'Time'
      ? groupSidebarRows(matches, group, today).filter(([, items]) => items.length)
      : null
  const content =
    group === 'Machine' ? (
      <>
        {hosts.map((host) => {
          const hostProjects = projectsByHost.get(host.id) ?? []
          if ((search || activityOnly) && !hostProjects.length) {
            return null
          }
          const unpaired = host.kind === 'ssh' && !host.aliasHostIds?.length
          const unavailable =
            host.kind !== 'local' &&
            !hostProjects.some(({ items }) => items.length) &&
            (host.health === 'disconnected' || host.health === 'error' || host.health === 'blocked')
          return section(
            `machine:${host.id}`,
            sidebarMachineName(host),
            <>
              {unpaired || unavailable ? (
                <button
                  type="button"
                  className="ra-pair-machine"
                  onClick={() => void pairSidebarMachine(host, onHostDialogChange)}
                >
                  pair this machine
                </button>
              ) : null}
              {companiesForMachine(hostProjects, host.id)}
            </>,
            host
          )
        })}
        {unlisted.length
          ? section(
              'unknown-host',
              'Unknown machine',
              companiesForMachine(unlisted, 'unknown-host')
            )
          : null}
      </>
    ) : group === 'Company' ? (
      <>
        {matches.some((row) => row.pinned)
          ? section('pinned', 'Pinned', renderRows(matches.filter((row) => row.pinned)))
          : null}
        {groupedProjects.map(({ id, label, items }) => {
          const done = items.filter((row) => row.state === 'Done')
          const shown = revealedDone.has(id) || search ? done : done.slice(0, 3)
          const live = items.filter((row) => row.state !== 'Done')
          return section(
            `company:${id}`,
            label,
            <>
              {items.length ? renderRows([...live, ...shown], done) : null}
              {done.length > shown.length ? (
                <button
                  type="button"
                  className="ra-more"
                  onClick={() => setRevealedDone((previous) => new Set(previous).add(id))}
                >
                  Show {done.length - shown.length} more
                </button>
              ) : null}
            </>
          )
        })}
      </>
    ) : (
      flatGroups?.map(([label, items]) => section(`${group}:${label}`, label, renderRows(items)))
    )

  return (
    <>
      {content}
      {!(flatGroups?.length ?? (matches.length || groupedProjects.length)) ? (
        <div className="ra-empty">{search ? 'No agents match' : 'No agents'}</div>
      ) : null}
    </>
  )
}
