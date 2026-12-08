import { getVisibleSidebarHostIdSet } from '../../../../shared/sidebar-list/host-filtering'
import type { selectRaProjectState } from './ra-project-rows'
import type { buildSidebarProjects, groupSidebarProjects, SidebarRow } from './sidebar-agent-list'
import type { SidebarHostOption } from './worktree-list/controls/sidebar-host-options'

export function getSidebarProjectScope(
  state: ReturnType<typeof selectRaProjectState>,
  hosts: readonly SidebarHostOption[]
) {
  const activeRepoFilter = state.filterRepoIds.filter((id) =>
    state.repos.some((repo) => repo.id === id)
  )
  const excludedProjects = new Set(
    state.repos
      .filter((repo) => activeRepoFilter.length && !activeRepoFilter.includes(repo.id))
      .map((repo) => repo.id)
  )
  const hostFilter = getVisibleSidebarHostIdSet(state.hostIds, state.hostScope)
  const includesHost = (id: string | null): boolean =>
    !hostFilter ||
    hosts.some(
      (host) =>
        host.id === id &&
        (hostFilter.has(host.id) || host.aliasHostIds?.some((alias) => hostFilter.has(alias)))
    )
  return { excludedProjects, includesHost }
}

export function groupSidebarProjectsByHost(
  projects: ReturnType<typeof groupSidebarProjects>,
  hosts: readonly SidebarHostOption[]
) {
  const listedHosts = new Set<string>(hosts.map((host) => host.id))
  return Map.groupBy(projects, ({ hostId }) =>
    hostId && listedHosts.has(hostId) ? hostId : 'unknown-host'
  )
}

export function sortSidebarProjectsByRecent(
  projects: ReturnType<typeof buildSidebarProjects>,
  rows: readonly SidebarRow[]
): void {
  const latest = new Map<string, number>()
  for (const row of rows) {
    latest.set(row.companyId, Math.max(latest.get(row.companyId) ?? 0, row.timestamp))
  }
  projects.sort((a, b) => (latest.get(b.id) ?? 0) - (latest.get(a.id) ?? 0))
}
