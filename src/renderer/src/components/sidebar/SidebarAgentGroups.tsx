import { useState, type ReactNode } from 'react'
import { ChevronDown, Laptop, Server } from 'lucide-react'
import { useAppStore } from '@/store'
import { useNowSnapshot } from '@/hooks/use-now'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import { showSidebarProjects } from './use-sidebar-agent-shortcuts'
import { groupSidebarRows, type SidebarRow, type buildSidebarProjects } from './sidebar-agent-list'
import { pairSidebarMachine, sidebarMachineName } from './SidebarToolbar'
import type { AddRemoteHostMode } from './host-admission/ssh/AddRemoteHostDialog'
import type { SidebarHostOption } from './worktree-list/controls/sidebar-host-options'

export const SIDEBAR_AGENT_GROUPS = ['Machine', 'Company', 'State', 'Time'] as const

const startOfDay = (now: number): number => new Date(now).setHours(0, 0, 0, 0)

export function SidebarAgentGroups({
  group,
  search,
  matches,
  projects,
  idleProjects,
  hosts,
  renderRows,
  onHostDialogChange
}: {
  group: (typeof SIDEBAR_AGENT_GROUPS)[number]
  search: string
  matches: SidebarRow[]
  projects: ReturnType<typeof buildSidebarProjects>
  idleProjects: ReturnType<typeof buildSidebarProjects>
  hosts: SidebarHostOption[]
  renderRows: (items: SidebarRow[]) => ReactNode
  onHostDialogChange: (mode: AddRemoteHostMode | null) => void
}): React.JSX.Element {
  const collapsed = useAppStore((s) => s.collapsedGroups)
  const toggleCollapsed = useAppStore((s) => s.toggleCollapsedGroup)
  const [revealedDone, setRevealedDone] = useState<ReadonlySet<string>>(new Set())
  const today = useNowSnapshot(30_000, startOfDay, group === 'Time')
  const listedHosts = new Set<string>(hosts.map((host) => host.id))
  const idleProjectIds = new Set(idleProjects.map((project) => project.id))

  const openProject = (target: string): void => {
    showSidebarProjects()
    activateAndRevealWorkspace(target)
  }
  const section = (
    id: string,
    label: string,
    count: number,
    content: ReactNode,
    machine?: (typeof hosts)[number],
    idleProject?: { target?: string }
  ) => {
    const key = `ra:sidebar-group:${id}`
    const open = !!search || !collapsed.has(key)
    const idleTarget = idleProject?.target
    const Icon = machine ? (machine.kind === 'local' ? Laptop : Server) : ChevronDown
    return (
      <section key={id} className={machine ? 'ra-machine' : 'ra-company'}>
        <button
          type="button"
          className="ra-group-heading"
          aria-expanded={idleProject ? undefined : open}
          disabled={idleProject && !idleProject.target}
          aria-disabled={!!search && !idleProject}
          onClick={
            idleTarget
              ? () => openProject(idleTarget)
              : search
                ? undefined
                : () => toggleCollapsed(key)
          }
        >
          {machine ? <ChevronDown className="ra-fold" size={9} aria-hidden="true" /> : null}
          {idleProject ? null : <Icon size={machine ? 14 : 9} aria-hidden="true" />}
          <span className="ra-agent-title">{label}</span>
          {count ? <span className="ra-group-count">{count}</span> : null}
        </button>
        {open ? content : null}
      </section>
    )
  }

  const catalogFor = (items: SidebarRow[], hostId?: string) => {
    const grouped = Map.groupBy(items, (row) => row.companyId)
    const groups = new Map<string, { label: string; items: SidebarRow[]; target?: string }>()
    for (const project of projects) {
      if (
        hostId &&
        hostId !== (listedHosts.has(project.hostId) ? project.hostId : 'unknown-host')
      ) {
        continue
      }
      const rows = grouped.get(project.id) ?? []
      if (rows.length || idleProjectIds.has(project.id)) {
        groups.set(project.id, { label: project.label, items: rows, target: project.target })
      }
    }
    for (const [id, rows] of grouped) {
      if (!groups.has(id)) {
        groups.set(id, { label: rows[0].project, items: rows })
      }
    }
    return groups
  }
  const unlisted = matches.filter((row) => !row.hostId || !listedHosts.has(row.hostId))
  const companiesForMachine = (rows: SidebarRow[], hostId: string) =>
    [...catalogFor(rows, hostId)].map(([id, { label, items, target }]) => {
      const key = `ra:sidebar-group:mc:${hostId}:${id}`
      const open = !!search || !collapsed.has(key)
      const idleTarget = !items.length ? target : undefined
      return (
        <div key={id}>
          <button
            type="button"
            className="ra-company-label"
            aria-expanded={items.length ? open : undefined}
            disabled={!items.length && !idleTarget}
            onClick={
              idleTarget
                ? () => openProject(idleTarget)
                : search
                  ? undefined
                  : () => toggleCollapsed(key)
            }
          >
            {items.length ? <ChevronDown className="ra-fold" size={9} aria-hidden="true" /> : null}
            {label}
          </button>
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
          const items = matches.filter((row) => row.hostId === host.id)
          if (
            search &&
            !items.length &&
            !idleProjects.some((project) => project.hostId === host.id)
          ) {
            return null
          }
          const offline =
            host.health === 'disconnected' || host.health === 'error' || host.health === 'blocked'
          return section(
            `machine:${host.id}`,
            sidebarMachineName(host),
            items.filter((row) => row.state === 'Working' || row.state === 'Needs you').length,
            <>
              {offline ? (
                <button
                  type="button"
                  className="ra-pair-machine"
                  onClick={() => void pairSidebarMachine(host, onHostDialogChange)}
                >
                  Pair this machine
                </button>
              ) : null}
              {companiesForMachine(items, host.id)}
            </>,
            host
          )
        })}
        {unlisted.length || idleProjects.some((project) => !listedHosts.has(project.hostId))
          ? section(
              'unknown-host',
              'Unknown machine',
              unlisted.length,
              companiesForMachine(unlisted, 'unknown-host')
            )
          : null}
      </>
    ) : group === 'Company' ? (
      <>
        {matches.some((row) => row.pinned)
          ? section('pinned', 'Pinned', 0, renderRows(matches.filter((row) => row.pinned)))
          : null}
        {[...catalogFor(matches.filter((row) => !row.pinned))].map(
          ([id, { label, items, target }]) => {
            const done = items.filter((row) => row.state === 'Done')
            const shown = revealedDone.has(id) || search ? done : done.slice(0, 3)
            const live = items.filter((row) => row.state !== 'Done')
            return section(
              `company:${id}`,
              label,
              live.filter((row) => row.state !== 'Asleep').length,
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
              </>,
              undefined,
              items.length ? undefined : { target }
            )
          }
        )}
      </>
    ) : (
      flatGroups?.map(([label, items]) =>
        section(`${group}:${label}`, label, items.length, renderRows(items))
      )
    )

  return (
    <>
      {content}
      {!(flatGroups?.length ?? (matches.length || idleProjects.length)) ? (
        <div className="ra-empty">{search ? 'No agents match' : 'No agents'}</div>
      ) : null}
    </>
  )
}
