import { toast } from 'sonner'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { RaAgentTile } from '@/components/ra-board/RaAgentMark'
import { RepoIconGlyph } from '@/components/repo/repo-icon'
import a2zIcon from '@/assets/project-a2z.png'
import ecoValleyIcon from '@/assets/project-ecovalley.webp'
import safureIcon from '@/assets/project-safure.png'
import orcaIcon from '../../../../../resources/logo.svg'
import { launchInWorkspace } from '../ra-new-agent/launch-in-workspace'
import { RA_AGENT_LAUNCH_OPTIONS } from '../ra-new-agent/ra-agent-launch-options'
import { useEffect, useState, type ReactNode } from 'react'
import { ChevronDown, Ellipsis, Globe, PencilRuler, Plus } from 'lucide-react'
import { openProjectBoardFromUi } from '@/lib/editor/file-operations/open-project-board'
import { SCROLL_TO_CURRENT_WORKSPACE_REVEAL_REQUEST_EVENT } from '@/lib/workspace/navigation/scroll-to-current-workspace-status'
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
import { sidebarMachineName } from './SidebarToolbar'
import type { SidebarHostOption } from './worktree-list/controls/sidebar-host-options'

export const SIDEBAR_AGENT_GROUPS = ['Machine', 'Company', 'State', 'Time'] as const
type ActivityGrouping = 'session' | 'priority'

const projectLogos: Record<string, string> = {
  'a2z livestock': a2zIcon,
  a2z: a2zIcon,
  ecovalley: ecoValleyIcon,
  orca: orcaIcon,
  safure: safureIcon
}

const startOfDay = (now: number): number => new Date(now).setHours(0, 0, 0, 0)

function ProjectBranches({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className="ra-project-branches" data-open={open} inert={!open || undefined}>
      <div>{children}</div>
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
  renderRows
}: {
  group: (typeof SIDEBAR_AGENT_GROUPS)[number]
  search: string
  activityOnly: boolean
  activityGrouping?: ActivityGrouping
  matches: SidebarRow[]
  projects: ReturnType<typeof buildSidebarProjects>
  hosts: SidebarHostOption[]
  renderRows: (items: SidebarRow[]) => ReactNode
}): React.JSX.Element {
  const collapsed = useAppStore((s) => s.collapsedGroups)
  const toggleCollapsed = useAppStore((s) => s.toggleCollapsedGroup)
  const [revealedDone, setRevealedDone] = useState<ReadonlySet<string>>(new Set())
  const today = useNowSnapshot(30_000, startOfDay, group === 'Time')
  const repos = useAppStore((state) => state.repos)
  const repoById = new Map(repos.map((repo) => [repo.id, repo]))
  const activeWorktreeId = useAppStore((state) => state.activeWorktreeId)
  const activeHostId = useAppStore((state) => state.activeWorkspaceExecutionHostId)
  const [projectFold, setProjectFold] = useState<{ active: string | null; open: string | null }>()
  useEffect(() => {
    const reveal = () => setProjectFold(undefined)
    window.addEventListener(SCROLL_TO_CURRENT_WORKSPACE_REVEAL_REQUEST_EVENT, reveal)
    return () =>
      window.removeEventListener(SCROLL_TO_CURRENT_WORKSPACE_REVEAL_REQUEST_EVENT, reveal)
  }, [])
  const projectIcon = (id: string, label: string) => {
    const repo = repoById.get(id)
    const logo = projectLogos[label.toLowerCase()]
    return (
      <span className="ra-project-icon" aria-hidden="true">
        {logo && !repo?.repoIcon ? (
          <img src={logo} alt="" />
        ) : (
          <RepoIconGlyph
            repoIcon={repo?.repoIcon}
            color={repo?.badgeColor}
            className="size-[18px] shrink-0"
            iconClassName="size-[18px]"
          />
        )}
      </span>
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

  const section = (id: string, label: string, content: ReactNode) => {
    const key = `ra:sidebar-group:${id}`
    const open = !!search || !collapsed.has(key)
    return (
      <section key={id} className="ra-company">
        <div className="ra-heading-line">
          <button
            type="button"
            className="ra-group-heading"
            aria-expanded={open}
            aria-disabled={!!search}
            onClick={search ? undefined : () => toggleCollapsed(key)}
          >
            <ChevronDown size={9} aria-hidden="true" />
            <span className="ra-agent-title">{label}</span>
          </button>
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
  const activeProject = groupedProjects.find(({ hostId, items, target }) => {
    if (!activeWorktreeId || !items.length) {
      return false
    }
    const host = hosts.find((candidate) => candidate.id === hostId)
    return (
      (!activeHostId ||
        !hostId ||
        hostId === activeHostId ||
        host?.aliasHostIds?.includes(activeHostId)) &&
      (target === activeWorktreeId || items.some((row) => row.tab.worktreeId === activeWorktreeId))
    )
  })
  const projectKey = ({ id, hostId }: (typeof groupedProjects)[number]) =>
    `${group}:${hostId ?? 'unknown'}:${id}`
  const activeProjectKey = activeProject ? projectKey(activeProject) : null
  const openProject = projectFold?.active === activeProjectKey ? projectFold.open : activeProjectKey
  const toggleProject = (id: string) =>
    setProjectFold({ active: activeProjectKey, open: openProject === id ? null : id })
  function openAgentBar(workspaceId: string): void {
    window.dispatchEvent(new CustomEvent('ra:open-new-agent', { detail: { workspaceId } }))
  }
  const projectRow = (
    { id, label, items, target, hostId }: (typeof groupedProjects)[number],
    key: string,
    content: ReactNode
  ) => {
    const workspaceId = target ?? items[0]?.tab.worktreeId
    const open = !!search || openProject === key
    const host = hosts.find((candidate) => candidate.id === hostId)
    const transport =
      host?.kind ??
      (hostId?.startsWith('ssh:') ? 'ssh' : hostId?.startsWith('runtime:') ? 'runtime' : null)
    const remote = transport === 'ssh' || transport === 'runtime'
    const openProjectSettings = () => {
      const store = useAppStore.getState()
      store.openSettingsTarget({ pane: 'repo', repoId: id, hostId: host?.id })
      store.openSettingsPage()
    }
    return (
      <div
        key={key}
        className="ra-project-tree"
        data-project-open={open && items.length ? true : undefined}
      >
        <div className="ra-heading-line">
          <button
            type="button"
            className="ra-company-label"
            data-ra-project-id={id}
            title="Right-click for project settings (rename, remove)"
            onContextMenu={(event) => {
              event.preventDefault()
              openProjectSettings()
            }}
            aria-expanded={items.length ? open : undefined}
            onClick={
              search
                ? undefined
                : items.length
                  ? () => toggleProject(key)
                  : workspaceId
                    ? () => openAgentBar(workspaceId)
                    : undefined
            }
          >
            {projectIcon(id, label)}
            <span className="truncate">{label}</span>
            {remote ? (
              <span
                className="ra-project-remote"
                title={host ? sidebarMachineName(host) : undefined}
              >
                {transport === 'ssh' ? 'SSH' : 'Remote'}
              </span>
            ) : null}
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
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="ra-heading-action ra-project-more"
                aria-label={`Actions for ${label}`}
                title={`Actions for ${label}`}
              >
                <Ellipsis size={14} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={openProjectSettings}>Project settings</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {remote ? <Globe className="ra-project-globe" size={13} aria-hidden="true" /> : null}
        </div>
        {items.length ? <ProjectBranches open={open}>{content}</ProjectBranches> : null}
      </div>
    )
  }
  const flatGroups =
    group === 'State' || group === 'Time'
      ? groupSidebarRows(matches, group, today).filter(([, items]) => items.length)
      : null
  const content =
    group === 'Machine' ? (
      groupedProjects.map((project) =>
        projectRow(project, projectKey(project), renderRows(project.items))
      )
    ) : group === 'Company' ? (
      <>
        {matches.some((row) => row.pinned)
          ? section('pinned', 'Pinned', renderRows(matches.filter((row) => row.pinned)))
          : null}
        {groupedProjects.map((project) => {
          const { id, items } = project
          const done = items.filter((row) => row.state === 'Done')
          const shown = revealedDone.has(id) || search ? done : done.slice(0, 3)
          const live = items.filter((row) => row.state !== 'Done')
          return projectRow(
            project,
            projectKey(project),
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
      {group === 'Machine' || group === 'Company' ? (
        <>
          <h2 className="ra-projects-heading">Projects</h2>
          {content}
        </>
      ) : (
        content
      )}
      {!(flatGroups?.length ?? (matches.length || groupedProjects.length)) ? (
        <div className="ra-empty">{search ? 'No agents match' : 'No agents'}</div>
      ) : null}
    </>
  )
}
