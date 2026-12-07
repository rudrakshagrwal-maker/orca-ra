import { useState, type ReactNode } from 'react'
import { ChevronDown, Globe, Laptop, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { useNowSnapshot } from '@/hooks/use-now'
import { activateAndRevealWorkspaceWithOutcome } from '@/lib/workspace/activation/worktree-activation'
import { openNewTerminalTabInWorkspace } from '@/store/terminals/terminal-active-workspace-creation'
import {
  groupSidebarRows,
  sidebarActivityStatus,
  SIDEBAR_ACTIVITY_PRIORITY,
  type SidebarRow,
  type buildSidebarProjects
} from './sidebar-agent-list'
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
  renderRows: (items: SidebarRow[]) => ReactNode
  onHostDialogChange: (mode: AddRemoteHostMode | null) => void
}): React.JSX.Element {
  const collapsed = useAppStore((s) => s.collapsedGroups)
  const toggleCollapsed = useAppStore((s) => s.toggleCollapsedGroup)
  const [revealedDone, setRevealedDone] = useState<ReadonlySet<string>>(new Set())
  const today = useNowSnapshot(30_000, startOfDay, group === 'Time')
  const listedHosts = new Set<string>(hosts.map((host) => host.id))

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
    const Icon = machine ? (machine.kind === 'local' ? Laptop : Globe) : ChevronDown
    return (
      <section key={id} className={machine ? 'ra-machine' : 'ra-company'}>
        <div className="ra-heading-line">
          <button
            type="button"
            className={id.startsWith('company:') ? 'ra-company-label' : 'ra-group-heading'}
            aria-expanded={open}
            aria-disabled={!!search}
            onClick={search ? undefined : () => toggleCollapsed(key)}
          >
            {id.startsWith('company:') ? null : <Icon size={machine ? 14 : 9} aria-hidden="true" />}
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
      // RA 7 Dec: every project shows in the tree, with or without agents (not while searching or in activity view).
      if (rows.length || (!search && !activityOnly)) {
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
  function newTab(target: string, hostId: SidebarRow['hostId']): void {
    const outcome = activateAndRevealWorkspaceWithOutcome(target, {
      navigationIntent: 'user-open',
      providesInitialSurface: true,
      executionHostId: hostId ?? undefined
    })
    if ('opened' in outcome) {
      void openNewTerminalTabInWorkspace(useAppStore.getState, target).catch((error: unknown) =>
        toast.error(error instanceof Error ? error.message : 'Could not open a terminal')
      )
    }
  }
  const companiesForMachine = (rows: SidebarRow[], hostId: string) =>
    [...catalogFor(rows, hostId)].flatMap(([id, { label, items, target }]) => {
      const sessions: [string | undefined, SidebarRow[]][] = items.length
        ? [...Map.groupBy(items, (item) => item.tab.worktreeId)]
        : [[target, items]]
      return sessions.map(
        ([workspaceId, workspaceRows]) => {
          const key = `ra:sidebar-group:mc:${hostId}:${id}${workspaceId === target ? '' : `:${workspaceId}`}`
          const open = !!search || !collapsed.has(key)
          const sessionName = workspaceRows[0]?.sessionName ?? label
          return (
            <div key={key}>
              <div className="ra-heading-line">
                <button
                  type="button"
                  className="ra-company-label"
                  data-ra-project-id={id}
                  aria-expanded={workspaceRows.length ? open : undefined}
                  onClick={
                    search
                      ? undefined
                      : workspaceRows.length
                        ? () => toggleCollapsed(key)
                        : workspaceId
                          ? () => newTab(workspaceId, null)
                          : undefined
                  }
                >
                  <span className="truncate">{sessionName}</span>
                  <ChevronDown className="ra-fold ml-auto" size={12} aria-hidden="true" />
                </button>
                {workspaceId ? (
                  <button
                    type="button"
                    className="ra-heading-action"
                    title={`New tab in ${sessionName}`}
                    aria-label={`New tab in ${sessionName}`}
                    onClick={() => newTab(workspaceId, workspaceRows[0]?.ownerHostId ?? null)}
                  >
                    <Plus size={13} />
                  </button>
                ) : null}
              </div>
              {open ? renderRows(workspaceRows) : null}
            </div>
          )
        }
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
          if ((search || activityOnly) && !items.length) {
            return null
          }
          const unpaired = host.kind === 'ssh' && !host.aliasHostIds?.length
          const unavailable =
            host.kind !== 'local' &&
            !items.length &&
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
              {companiesForMachine(items, host.id)}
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
        {[...catalogFor(matches.filter((row) => !row.pinned))].map(([id, { label, items }]) => {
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
      {content}
      {!(flatGroups?.length ?? matches.length) ? (
        <div className="ra-empty">{search ? 'No agents match' : 'No agents'}</div>
      ) : null}
    </>
  )
}
