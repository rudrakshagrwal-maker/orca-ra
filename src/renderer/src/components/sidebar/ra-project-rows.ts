import type { AppState } from '@/store/types'
import type { DashboardAgentRow } from '@/components/dashboard/useDashboardData'
import { getIndexedWorktreeMap } from '@/store/slices/worktrees/listing/worktree-catalog-index'
import { selectEphemeralVmHostLifecycles } from '@/store/slices/ephemeral-vm/ephemeral-vm-lifecycle'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import type { Worktree } from '../../../../shared/worktree/types'
import { folderWorkspaceKey, getActiveSidebarWorkspaceId } from '../../../../shared/workspace-scope'
import { parsePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { resolveAgentSessionTitle } from '../../../../shared/tab-title-resolution'
import { readSidebarAgentRows } from './use-sidebar-agent-rows'
import { agentTypeToIconAgent } from '../../../../shared/agent-status/presentation/agent-type-icon-agent'
import { applyAgentRowLineage } from '@/components/dashboard/agent-row-lineage'
import { collectLeafIds } from '../../../../shared/workspace-layout/terminal-pane-layout-tree'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host'
import {
  filterFolderWorkspacesForVisibleHosts,
  filterReposForVisibleHosts,
  getVisibleSidebarHostIdSet
} from '../../../../shared/sidebar-list/host-filtering'
import { tabHasLivePty } from '../../../../shared/tab-has-live-pty'
import { pickerExecutionHosts } from '../../../../shared/execution-host/managed-orcad-execution-host'
import { buildSidebarHostOptions } from './worktree-list/controls/sidebar-host-options'
import { buildSidebarAgentTree } from './sidebar-agent-tree'
import {
  buildSidebarAgentList,
  buildSidebarProjects,
  groupSidebarProjects,
  sidebarActivityStatus
} from './sidebar-agent-list'
import {
  getSidebarProjectScope,
  groupSidebarProjectsByHost,
  sortSidebarProjectsByRecent
} from './sidebar-project-order'

export const selectRaProjectState = (s: AppState) => ({
  repos: s.repos,
  folders: selectFolderWorkspaces(s),
  groups: s.projectGroups,
  filterRepoIds: s.filterRepoIds,
  hostIds: s.visibleWorkspaceHostIds,
  hostScope: s.workspaceHostScope,
  projectOrderBy: s.projectOrderBy,
  sortBy: s.sortBy
})

export function selectLiveSidebarAgents({ rows, inputs }: ReturnType<typeof readSidebarAgentRows>) {
  const live = rows.filter((row) => {
    if (
      row.rowSource !== 'live' ||
      row.agentType === 'shell' ||
      inputs.paneForegroundAgentByPaneKey[row.paneKey]?.shellForeground
    ) {
      return false
    }
    const { id, worktreeId } = row.tab
    if (row.entry.structuredHostOwned) {
      return inputs.unifiedTabsByWorktree[worktreeId]?.some(
        (tab) => tab.contentType === 'agent-session' && tab.id === id
      )
    }
    const tab = inputs.tabsByWorktree[worktreeId]?.find((candidate) => candidate.id === id)
    if (!tab) {
      return false
    }
    const leafId = parsePaneKey(row.activationPaneKey ?? row.paneKey)?.leafId
    const layout = inputs.terminalLayoutsByTabId[id]
    if (layout && leafId && !collectLeafIds(layout.root).includes(leafId)) {
      return false
    }
    const launch = tab.agentLaunchPane
    return (
      tabHasLivePty(inputs.ptyIdsByTabId, id) ||
      (row.entry.launchAttested === true &&
        launch !== undefined &&
        launch.leafId === leafId &&
        !launch.outcome)
    )
  })
  const livePaneKeys = new Set(live.map((row) => row.paneKey))
  const inPaneAgents = rows.filter(
    (row) =>
      row.rowSource === 'subagent' &&
      row.activationPaneKey &&
      livePaneKeys.has(row.activationPaneKey) &&
      (row.childRow?.kind === 'agent' || agentTypeToIconAgent(row.agentType) !== null)
  )
  return [...live, ...inPaneAgents]
}

export function buildRaProjects(
  state: ReturnType<typeof selectRaProjectState>,
  worktrees: ReadonlyMap<string, Worktree>,
  agentRows: ReturnType<typeof readSidebarAgentRows>
) {
  const hosts = getVisibleSidebarHostIdSet(state.hostIds, state.hostScope)
  const defaultHost = LOCAL_EXECUTION_HOST_ID
  // A saved filter naming a removed repo must not hide every project.
  const activeIds = state.filterRepoIds.filter((id) => state.repos.some((repo) => repo.id === id))
  const repos = filterReposForVisibleHosts(state.repos, hosts, defaultHost).filter(
    (repo) => !activeIds.length || activeIds.includes(repo.id)
  )
  const folders = filterFolderWorkspacesForVisibleHosts(
    state.folders,
    state.groups,
    hosts,
    defaultHost
  ).filter((folder) => !folder.isArchived)
  const { inputs } = agentRows
  const agents = selectLiveSidebarAgents(agentRows)
  const result = [
    ...Array.from(new Map(repos.map((repo) => [repo.id, repo])).values()).map((repo) => ({
      id: repo.id,
      name: repo.displayName,
      icon: repo.repoIcon,
      color: repo.badgeColor,
      target: (() => {
        const owned = [...worktrees.values()].filter((w) => w.repoId === repo.id)
        return (owned.find((w) => w.isMainWorktree) ?? owned[0])?.id
      })() as string | undefined,
      owns: (id: string) => worktrees.get(id)?.repoId === repo.id
    })),
    ...folders.map((folder) => ({
      id: folderWorkspaceKey(folder.id),
      name: folder.name,
      target: folderWorkspaceKey(folder.id) as string | undefined,
      icon: undefined,
      color: undefined,
      owns: (id: string) => id === folderWorkspaceKey(folder.id)
    }))
  ].map((project) => {
    const projectAgents = agents.filter((row) => project.owns(row.tab.worktreeId))
    const agentTabIds = new Set(projectAgents.map((row) => row.tab.id))
    // RA 3 Dec: plain terminals show too, so a project lists what is open before any agent starts.
    const shells = Object.entries(inputs.tabsByWorktree)
      .flatMap(([id, tabs]) => (project.owns(id) ? (tabs ?? []) : []))
      .filter((tab) => !agentTabIds.has(tab.id))
      .sort((a, b) => a.sortOrder - b.sortOrder)
    return { ...project, agents: projectAgents, shells }
  })
  for (const project of result) {
    project.agents.sort((a, b) =>
      state.sortBy === 'name'
        ? resolveAgentSessionTitle(a.tab, a.entry.terminalTitle, '').localeCompare(
            resolveAgentSessionTitle(b.tab, b.entry.terminalTitle, '')
          )
        : state.sortBy === 'manual'
          ? a.tab.sortOrder - b.tab.sortOrder
          : state.sortBy === 'smart' &&
              (a.state === 'blocked' || a.state === 'waiting') !==
                (b.state === 'blocked' || b.state === 'waiting')
            ? a.state === 'blocked' || a.state === 'waiting'
              ? -1
              : 1
            : // RA: rows hold their place; activity no longer reshuffles them (oldest session first).
              a.tab.createdAt - b.tab.createdAt
    )
    // Workers sit right under the agent that dispatched them; the sort orders the top level only.
    project.agents = applyAgentRowLineage(project.agents)
  }
  if (state.projectOrderBy === 'recent') {
    result.sort(
      (a, b) =>
        Math.max(0, ...b.agents.map((r) => r.entry.updatedAt)) -
        Math.max(0, ...a.agents.map((r) => r.entry.updatedAt))
    )
  }
  return result
}

export function resolveRaProjectWorkspace(
  state: AppState,
  selection: number | 'recent'
): string | undefined {
  const projects = buildRaProjects(
    selectRaProjectState(state),
    getIndexedWorktreeMap(selectWorktreesByRepo(state)),
    readSidebarAgentRows(state)
  )
  if (typeof selection === 'number') {
    return projects[selection]?.target
  }

  const history = state.worktreeNavHistory.slice(0, state.worktreeNavHistoryIndex + 1)
  const previous = history.findLast(
    (entry) => typeof entry === 'string' && projects.some((project) => project.owns(entry))
  )
  return typeof previous === 'string'
    ? previous
    : projects.find((project) => project.target)?.target
}

export function resolveActiveAgentProject(state: AppState, direction: 'up' | 'down') {
  const agentRows = readSidebarAgentRows(state)
  const liveAgents = new Set<DashboardAgentRow>(selectLiveSidebarAgents(agentRows))
  if (!liveAgents.size) {
    return undefined
  }

  const projectState = selectRaProjectState(state)
  const worktrees = getIndexedWorktreeMap(selectWorktreesByRepo(state))
  const hostOptions = buildSidebarHostOptions({
    ...state,
    ephemeralVmHosts: selectEphemeralVmHostLifecycles(state)
  })
  const hosts = pickerExecutionHosts(hostOptions)
  const { includesHost, excludedProjects } = getSidebarProjectScope(projectState, hosts)
  const { rows, inputs } = agentRows
  const tree = buildSidebarAgentTree(
    rows,
    { ...inputs, acknowledgedAgentsByPaneKey: state.acknowledgedAgentsByPaneKey },
    inputs.runtimeAgentOrchestrationByPaneKey
  )
  const matches = buildSidebarAgentList(
    tree,
    inputs,
    projectState,
    worktrees,
    hostOptions,
    state.sleepingAgentSessionsByPaneKey
  ).filter((row) => includesHost(row.hostId) && !excludedProjects.has(row.companyId))
  const projects = buildSidebarProjects(projectState, worktrees, hostOptions).filter(
    (project) => includesHost(project.hostId) && !excludedProjects.has(project.id)
  )
  if (projectState.projectOrderBy === 'recent') {
    sortSidebarProjectsByRecent(projects, matches)
  }
  const grouped = groupSidebarProjects(matches, projects, true)
  const byHost = groupSidebarProjectsByHost(grouped, hosts)
  const ordered =
    state.sidebarAgentGrouping === 'Company'
      ? grouped
      : [...hosts.flatMap(({ id }) => byHost.get(id) ?? []), ...(byHost.get('unknown-host') ?? [])]

  const active = getActiveSidebarWorkspaceId(state.activeWorkspaceKey, state.activeWorktreeId)
  const activeHost = state.activeWorkspaceExecutionHostId
  const activeProject = active && (worktrees.get(active)?.repoId ?? active)
  const current = ordered.findIndex(({ id }) => id === activeProject)
  const step = direction === 'up' ? -1 : 1
  const start = current === -1 && step === -1 ? 0 : current
  for (let offset = 1; offset <= ordered.length; offset++) {
    const project = ordered[(start + step * offset + ordered.length) % ordered.length]
    if (!project.target) {
      continue
    }
    const activeRows = project.items.filter((row) => {
      if (!row.agent || !liveAgents.has(row.agent)) {
        return false
      }
      const status = sidebarActivityStatus(row)
      return status === 'Working' || status === 'Needs you'
    })
    const target = activeRows.find(({ tab }) => tab.worktreeId === project.target) ?? activeRows[0]
    if (
      target &&
      project.id === activeProject &&
      activeRows.some(
        ({ tab, ownerHostId }) =>
          tab.worktreeId === active && (!activeHost || activeHost === ownerHostId)
      )
    ) {
      return undefined
    }
    if (target) {
      return {
        workspaceId: target.tab.worktreeId,
        executionHostId: target.ownerHostId ?? undefined
      }
    }
  }
  return undefined
}
