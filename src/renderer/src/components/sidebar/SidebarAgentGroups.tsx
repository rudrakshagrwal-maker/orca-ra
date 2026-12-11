import { toast } from 'sonner'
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
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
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

function ProjectBranches({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className="ra-project-branches" data-open={open} inert={!open || undefined}>
      <div>{children}</div>
    </div>
  )
}

function ProjectRail({ children }: { children: ReactNode }) {
  const container = useRef<HTMLDivElement>(null)
  const marker = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const root = container.current
    const indicator = marker.current
    if (!root || !indicator) {
      return
    }
    let frame = 0
    const place = (): void => {
      const heading = root
        .querySelector('.ra-project-branches:not([inert]) .ra-agent-row[data-current="true"]')
        ?.closest('.ra-project-tree')
        ?.querySelector('.ra-heading-line')
      if (heading) {
        const rect = heading.getBoundingClientRect()
        const y = rect.top + rect.height / 2 - root.getBoundingClientRect().top
        indicator.style.transform = `translateY(${y}px) translateY(-50%)`
      }
      indicator.toggleAttribute('data-visible', Boolean(heading))
    }
    const schedule = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(place)
    }
    place()
    const changes = new MutationObserver(schedule)
    changes.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-current', 'inert']
    })
    const sizes = new ResizeObserver(schedule)
    sizes.observe(root)
    return () => {
      changes.disconnect()
      sizes.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [])
  return (
    <div className="ra-project-rail" ref={container}>
      <span className="ra-project-rail-marker" ref={marker} aria-hidden="true" />
      {children}
    </div>
  )
}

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
  renderRows: (items: SidebarRow[]) => ReactNode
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
            onClick={search ? undefined : () => toggleCollapsed(key)}
          >
            {isProject ? (
              projectIcon(id.slice('company:'.length))
            ) : (
              <Icon size={machine ? 14 : 9} aria-hidden="true" />
            )}
            <span className="ra-agent-title">{label}</span>
            {machine || isProject ? (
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
        {isProject ? (
          <ProjectBranches open={open}>{content}</ProjectBranches>
        ) : open ? (
          content
        ) : null}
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
              title="Right-click for project settings (rename, remove)"
              onContextMenu={(event) => {
                // RA 7 Dec: right-click a project for its settings, where Remove project lives.
                event.preventDefault()
                const store = useAppStore.getState()
                store.openSettingsTarget({ pane: 'repo', repoId: id, hostId: hostId as never })
                store.openSettingsPage()
              }}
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
          {items.length ? <ProjectBranches open={open}>{renderRows(items)}</ProjectBranches> : null}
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
              {items.length ? renderRows([...live, ...shown]) : null}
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
      {group === 'Machine' || group === 'Company' ? <ProjectRail>{content}</ProjectRail> : content}
      {!(flatGroups?.length ?? (matches.length || groupedProjects.length)) ? (
        <div className="ra-empty">{search ? 'No agents match' : 'No agents'}</div>
      ) : null}
    </>
  )
}
