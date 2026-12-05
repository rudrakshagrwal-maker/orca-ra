import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { Search } from 'lucide-react'
import { createPortal } from 'react-dom'
import { closeTerminalTab } from '../terminal/terminal-tab-actions'
import { getVisibleSidebarHostIdSet } from '../../../../shared/sidebar-list/host-filtering'
import {
  SCROLL_TO_CURRENT_WORKSPACE_REVEAL_REQUEST_EVENT
} from '@/lib/workspace/navigation/scroll-to-current-workspace-status'
import { toast } from 'sonner'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { useWorktreeMap } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { INLINE_ACTION_CLASS_NAMES } from '@/components/ui/sonner'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import { activateTabAndFocusPane } from '@/lib/workspace/tabs/activate-tab-and-focus-pane'
import { pickerExecutionHosts } from '../../../../shared/execution-host/managed-orcad-execution-host'
import { useSidebarAgentRows } from './use-sidebar-agent-rows'
import {
  showSidebarProjects,
  useSidebarBoardOpen
} from './use-sidebar-agent-shortcuts'
import { buildSidebarAgentTree } from './sidebar-agent-tree'
import {
  buildSidebarAgentList,
  buildSidebarProjects,
  sidebarQuestion,
  type SidebarRow
} from './sidebar-agent-list'
import { selectRaProjectState } from './ra-project-rows'
import { useSidebarHostScopeOptions } from './worktree-list/controls/use-sidebar-host-scope-options'
import { SidebarAgentTreeRow } from './SidebarAgentTreeRow'
import SidebarToolbar from './SidebarToolbar'
import { SidebarAgentToolbar } from './SidebarAgentToolbar'
import { SidebarAgentGroups, SIDEBAR_AGENT_GROUPS as GROUPS } from './SidebarAgentGroups'
import type { AddRemoteHostMode } from './host-admission/ssh/AddRemoteHostDialog'
import { activateWorktreeAgentPane } from './workspace-card/activity/use-worktree-agent-activation'
import { activateRetainedAgentRow } from './workspace-card/activity/activate-retained-agent-row'
import { getFocusedAgentPaneKeyForWorktree } from './workspace-card/activity/focused-agent-row-highlight'

export default function SidebarAgentSection({
  children,
  actionsTarget
}: {
  children?: ReactNode
  actionsTarget?: HTMLDivElement | null
}): React.JSX.Element {
  const agentRows = useSidebarAgentRows()
  const rows = useDeferredValue(agentRows.rows)
  const inputs = useDeferredValue(agentRows.inputs)
  const sleeping = useDeferredValue(useAppStore((s) => s.sleepingAgentSessionsByPaneKey))
  const acknowledged = useDeferredValue(useAppStore((s) => s.acknowledgedAgentsByPaneKey))
  return (
    <SidebarAgentList
      rows={rows}
      inputs={inputs}
      sleeping={sleeping}
      acknowledged={acknowledged}
      actionsTarget={actionsTarget}
    >
      {children}
    </SidebarAgentList>
  )
}

const SidebarAgentList = memo(function SidebarAgentList({
  rows,
  inputs,
  sleeping,
  acknowledged,
  children,
  actionsTarget
}: ReturnType<typeof useSidebarAgentRows> & {
  sleeping: ReturnType<typeof useAppStore.getState>['sleepingAgentSessionsByPaneKey']
  acknowledged: ReturnType<typeof useAppStore.getState>['acknowledgedAgentsByPaneKey']
  children?: ReactNode
  actionsTarget?: HTMLDivElement | null
}): React.JSX.Element {
  const worktrees = useWorktreeMap()
  const projectState = useAppStore(useShallow(selectRaProjectState))
  const { hostOptions } = useSidebarHostScopeOptions()
  const hosts = useMemo(() => pickerExecutionHosts(hostOptions), [hostOptions])
  const focusedPane = useAppStore((s) =>
    s.activeWorktreeId ? getFocusedAgentPaneKeyForWorktree(s, s.activeWorktreeId) : null
  )
  const activeTabId = useAppStore((s) => s.activeTabId)
  const collapsed = useAppStore((s) => s.collapsedGroups)
  const toggleCollapsed = useAppStore((s) => s.toggleCollapsedGroup)
  const [group, setGroup] = useState<(typeof GROUPS)[number]>('Machine')
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const searchInput = useRef<HTMLInputElement>(null)
  const listNode = useRef<HTMLDivElement>(null)
  const [retired, setRetired] = useState<ReadonlyMap<string, number>>(new Map())
  const [hostDialog, setHostDialog] = useState<AddRemoteHostMode | null>(null)
  const allOpen = useSidebarBoardOpen()

  const tree = useMemo(
    () =>
      buildSidebarAgentTree(
        rows,
        { ...inputs, acknowledgedAgentsByPaneKey: acknowledged },
        inputs.runtimeAgentOrchestrationByPaneKey
      ),
    [rows, inputs, acknowledged]
  )
  const list = useMemo(
    () => buildSidebarAgentList(tree, inputs, projectState, worktrees, hostOptions, sleeping),
    [hostOptions, inputs, projectState, sleeping, tree, worktrees]
  )
  const activeRepoFilter = projectState.filterRepoIds.filter((id) =>
    projectState.repos.some((repo) => repo.id === id)
  )
  const hostFilter = getVisibleSidebarHostIdSet(projectState.hostIds, projectState.hostScope)
  const includesHost = (id: string | null): boolean =>
    !hostFilter ||
    (id !== null &&
      hosts.some(
        (host) =>
          host.id === id &&
          (hostFilter.has(host.id) || host.aliasHostIds?.some((alias) => hostFilter.has(alias)))
      ))
  const allProjects = useMemo(
    () => buildSidebarProjects(projectState, worktrees, hostOptions),
    [hostOptions, projectState, worktrees]
  )
  const projects = allProjects.filter(
    (project) =>
      includesHost(project.hostId) &&
      (!activeRepoFilter.length ||
        !projectState.repos.some((repo) => repo.id === project.id) ||
        activeRepoFilter.includes(project.id))
  )
  const excludedProjects = new Set(
    allProjects.filter((project) => !projects.includes(project)).map((project) => project.id)
  )
  const occupiedProjects = useMemo(() => new Set(list.map((row) => row.companyId)), [list])
  const byId = useMemo(() => new Map(list.map((row) => [row.id, row])), [list])
  const parents = useMemo(
    () =>
      new Map(
        [...tree.childrenByParentPaneKey].flatMap(([parent, workers]) =>
          workers.map(({ paneKey }) => [paneKey, parent] as const)
        )
      ),
    [tree.childrenByParentPaneKey]
  )
  const available = list.filter(
    (row) => row.state !== 'Done' || retired.get(row.id) !== row.agent?.entry.stateStartedAt
  )
  const search = query.trim().toLowerCase()
  const idleProjects = projects.filter(
    (project) =>
      !occupiedProjects.has(project.id) && (!search || project.label.toLowerCase().includes(search))
  )
  const matches = available.filter(
    (row) =>
      includesHost(row.hostId) &&
      !excludedProjects.has(row.companyId) &&
      (!search ||
        row.title.toLowerCase().includes(search) ||
        row.project.toLowerCase().includes(search) ||
        row.path?.toLowerCase().includes(search) ||
        sidebarQuestion(row)?.toLowerCase().includes(search))
  )
  if (projectState.sortBy === 'name') {
    matches.sort((a, b) => a.title.localeCompare(b.title))
  } else if (projectState.sortBy === 'manual') {
    matches.sort((a, b) => a.tab.sortOrder - b.tab.sortOrder)
  } else {
    matches.sort(
      (a, b) =>
        Number(b.state === 'Needs you') - Number(a.state === 'Needs you') ||
        a.tab.createdAt - b.tab.createdAt
    )
  }
  if (projectState.projectOrderBy === 'recent') {
    const latest = new Map<string, number>()
    for (const row of matches) {
      latest.set(row.companyId, Math.max(latest.get(row.companyId) ?? 0, row.timestamp))
    }
    projects.sort((a, b) => (latest.get(b.id) ?? 0) - (latest.get(a.id) ?? 0))
  }
  const needsYou = available
    .filter((row) => !row.closed && row.state === 'Needs you')
    .sort(
      (a, b) =>
        (a.agent?.entry.stateStartedAt || a.timestamp) -
        (b.agent?.entry.stateStartedAt || b.timestamp)
    )
  const activate = useCallback((row: SidebarRow): void => {
    showSidebarProjects()
    const { agent, tab } = row
    if (!agent) {
      activateAndRevealWorkspace(tab.worktreeId)
      activateTabAndFocusPane(tab.id, null)
      return
    }
    const paneKey = agent.activationPaneKey ?? agent.paneKey
    if (agent.rowSource === 'retained' && row.state !== 'Asleep') {
      activateRetainedAgentRow(tab.worktreeId, tab.id, paneKey)
    } else {
      activateWorktreeAgentPane(tab.worktreeId, tab.id, paneKey)
    }
  }, [])
  const retire = (row: SidebarRow): void => {
    const stamp = row.agent?.entry.stateStartedAt
    if (stamp === undefined) {
      return
    }
    setRetired((previous) => new Map(previous).set(row.id, stamp))
    toast('Agent retired', {
      position: 'bottom-center',
      duration: 4000,
      classNames: INLINE_ACTION_CLASS_NAMES,
      action: {
        label: 'Undo',
        onClick: () =>
          setRetired((previous) => {
            const next = new Map(previous)
            if (next.get(row.id) === stamp) {
              next.delete(row.id)
            }
            return next
          })
      }
    })
  }

  const reveal = useCallback(() => {
    const state = useAppStore.getState()
    const project =
      state.activeWorktreeId &&
      (worktrees.get(state.activeWorktreeId)?.repoId ?? state.activeWorktreeId)
    if (!project) {
      return
    }
    showSidebarProjects()
    setQuery('')
    setGroup('Machine')
    const target = allProjects.find(({ id }) => id === project)
    const host = target?.hostId ?? 'unknown-host'
    for (const key of [
      host === 'unknown-host'
        ? 'ra:sidebar-group:unknown-host'
        : `ra:sidebar-group:machine:${host}`,
      `ra:sidebar-group:mc:${host}:${project}`
    ]) {
      if (useAppStore.getState().collapsedGroups.has(key)) {
        toggleCollapsed(key)
      }
    }
    requestAnimationFrame(() => {
      const selected = listNode.current?.querySelector('[aria-current="true"]')
      const heading = listNode.current?.querySelector(
        `[data-ra-project-id="${CSS.escape(project)}"]`
      )
      const element = selected ?? heading
      element?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    })
  }, [allProjects, toggleCollapsed, worktrees])

  useEffect(() => {
    window.addEventListener(SCROLL_TO_CURRENT_WORKSPACE_REVEAL_REQUEST_EVENT, reveal)
    return () =>
      window.removeEventListener(SCROLL_TO_CURRENT_WORKSPACE_REVEAL_REQUEST_EVENT, reveal)
  }, [reveal])

  useLayoutEffect(() => {
    if (searchOpen) {
      searchInput.current?.focus()
    }
  }, [searchOpen])

  const renderRows = (items: SidebarRow[]) => {
    const included = new Set<string>()
    for (const item of items) {
      for (let id: string | undefined = item.id; id && !included.has(id); id = parents.get(id)) {
        included.add(id)
      }
    }
    const matchesHere = new Set(items.map((row) => row.id))
    const workersByParent = new Map<string, SidebarRow[]>()
    const roots: SidebarRow[] = []
    for (const id of included) {
      const row = byId.get(id)
      if (!row) {
        continue
      }
      const seen = new Set<string>([id])
      let parent = parents.get(id)
      while (parent && !byId.has(parent) && !seen.has(parent)) {
        seen.add(parent)
        parent = parents.get(parent)
      }
      // A cycle back to this row (or through hidden rows) makes it a root instead of vanishing.
      for (let up = parent, steps = 0; up && steps < 64; up = parents.get(up), steps++) {
        if (up === id) {
          parent = undefined
          break
        }
      }
      if (parent && seen.has(parent)) {
        parent = undefined
      }
      if (!parent) {
        roots.push(row)
      } else {
        const workers = workersByParent.get(parent) ?? []
        workers.push(row)
        workersByParent.set(parent, workers)
      }
    }
    const renderRow = (row: SidebarRow): ReactNode => {
      const workers = workersByParent.get(row.id) ?? []
      const foldKey = `ra:sidebar-agent:${row.id}`
      const expanded = !!search || !collapsed.has(foldKey)
      return (
        <li key={row.id} data-sidebar-agent-id={row.id}>
          <SidebarAgentTreeRow
            agentType={row.agentType}
            dragTabId={!row.closed && row.agent?.rowSource !== 'subagent' ? row.tab.id : undefined}
            displayLabel={row.title}
            dotState={row.dotState}
            isUnvisited={tree.unvisitedPaneKeys.has(row.id)}
            highlighted={
              !allOpen && (row.agent ? row.id === focusedPane : row.tab.id === activeTabId)
            }
            workspaceName={row.project}
            path={row.path}
            activationDisabled={row.closed}
            asleep={row.state === 'Asleep' && !row.closed}
            question={sidebarQuestion(row)}
            childAgentCount={workers.length}
            childAgentsExpanded={expanded}
            onToggleChildAgents={search ? undefined : () => toggleCollapsed(foldKey)}
            onRetire={
              matchesHere.has(row.id) && row.state === 'Done' ? () => retire(row) : undefined
            }
            onActivate={() => activate(row)}
            onClose={
              row.closed ||
              row.agent?.rowSource === 'subagent' ||
              row.agent?.entry.structuredHostOwned
                ? undefined
                : () =>
                    closeTerminalTab(row.tab.id, { reason: 'user', captureRecentlyClosed: true })
            }
          />
          {expanded && workers.length ? (
            <ul className="ra-agent-workers">{workers.map(renderRow)}</ul>
          ) : null}
        </li>
      )
    }
    return <ul>{roots.map(renderRow)}</ul>
  }

  const toolbar = <SidebarAgentToolbar
    allOpen={allOpen}
    attentionCount={needsYou.length}
    group={group}
    onGroupChange={setGroup}
    onOldestRequest={() => activate(needsYou[0])}
    onSearch={() => setSearchOpen(true)}
    onFocusSearch={() => searchInput.current?.focus()}
  />

  return (
    <>
      {actionsTarget ? createPortal(toolbar, actionsTarget) : toolbar}
      {searchOpen ? (
        <label className="ra-side-search">
          <Search size={13} aria-hidden="true" />
          <input
            ref={searchInput}
            type="search"
            autoComplete="off"
            aria-label="Search agents"
            placeholder="Search agents"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation()
                setQuery('')
                setSearchOpen(false)
              }
            }}
          />
        </label>
      ) : null}
      <div ref={listNode} className="ra-side-list worktree-sidebar-scrollbar">
        {children}
        <SidebarAgentGroups
          group={group}
          search={search}
          matches={matches}
          projects={projects}
          idleProjects={idleProjects}
          hosts={hosts}
          renderRows={renderRows}
          onHostDialogChange={setHostDialog}
        />
      </div>
      <SidebarToolbar hosts={hosts} hostDialog={hostDialog} onHostDialogChange={setHostDialog} />
    </>
  )
})
