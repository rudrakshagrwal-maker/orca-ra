import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { terminalTabHasUnreadActivity } from '../tab-bar/terminal-tab-activity-status'
import { getVisibleSidebarHostIdSet } from '../../../../shared/sidebar-list/host-filtering'
import { SCROLL_TO_CURRENT_WORKSPACE_REVEAL_REQUEST_EVENT } from '@/lib/workspace/navigation/scroll-to-current-workspace-status'
import { toast } from 'sonner'
import { useShallow } from 'zustand/react/shallow'
import { useNow } from '@/hooks/use-now'
import { useAppStore } from '@/store'
import { getRendererAppPlatform } from '@/app-shell/platform/renderer-app-platform'
import { useWorktreeMap } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { INLINE_ACTION_CLASS_NAMES } from '@/components/ui/sonner'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import { activateTabAndFocusPane } from '@/lib/workspace/tabs/activate-tab-and-focus-pane'
import { pickerExecutionHosts } from '../../../../shared/execution-host/managed-orcad-execution-host'
import { useSidebarAgentRows } from './use-sidebar-agent-rows'
import {
  showSidebarProjects,
  useSidebarActivity,
  useSidebarBoardOpen
} from './use-sidebar-agent-shortcuts'
import { buildSidebarAgentTree } from './sidebar-agent-tree'
import { buildSidebarAgentList, buildSidebarProjects, type SidebarRow } from './sidebar-agent-list'
import { selectRaProjectState } from './ra-project-rows'
import { useSidebarHostScopeOptions } from './worktree-list/controls/use-sidebar-host-scope-options'
import { SidebarAgentRows, sidebarAgentRowMatchesSearch } from './SidebarAgentRows'
import SidebarToolbar from './SidebarToolbar'
import { SidebarAgentToolbar } from './SidebarAgentToolbar'
import { SidebarAgentGroups, type SIDEBAR_AGENT_GROUPS as GROUPS } from './SidebarAgentGroups'
import { SidebarAgentSearch } from './SidebarAgentSearch'
import type { AddRemoteHostMode } from './host-admission/ssh/AddRemoteHostDialog'
import { activateWorktreeAgentPane } from './workspace-card/activity/use-worktree-agent-activation'
import { activateRetainedAgentRow } from './workspace-card/activity/activate-retained-agent-row'
import { getFocusedAgentPaneKeyForWorktree } from './workspace-card/activity/focused-agent-row-highlight'
import { showWorkspaceTabsInSidebar } from '@/app-shell/chrome/workspace-tabs-chrome'

export default function SidebarAgentSection({
  children,
  actionsTarget,
  tabsAbove,
  gearInToolbar
}: {
  children?: React.ReactNode
  actionsTarget?: HTMLDivElement | null
  tabsAbove: boolean
  gearInToolbar: boolean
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
      tabsAbove={tabsAbove}
      gearInToolbar={gearInToolbar}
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
  actionsTarget,
  tabsAbove,
  gearInToolbar
}: ReturnType<typeof useSidebarAgentRows> & {
  sleeping: ReturnType<typeof useAppStore.getState>['sleepingAgentSessionsByPaneKey']
  acknowledged: ReturnType<typeof useAppStore.getState>['acknowledgedAgentsByPaneKey']
  children?: React.ReactNode
  actionsTarget?: HTMLDivElement | null
  tabsAbove: boolean
  gearInToolbar: boolean
}): React.JSX.Element {
  const worktrees = useWorktreeMap()
  const windowsShell = useAppStore((state) =>
    getRendererAppPlatform() === 'win32' ? state.settings?.terminalWindowsShell : undefined
  )
  const projectState = useAppStore(useShallow(selectRaProjectState))
  const { hostOptions } = useSidebarHostScopeOptions()
  const hosts = useMemo(() => pickerExecutionHosts(hostOptions), [hostOptions])
  const focusedPane = useAppStore((s) =>
    s.activeWorktreeId ? getFocusedAgentPaneKeyForWorktree(s, s.activeWorktreeId) : null
  )
  const activeTabId = useAppStore((s) => s.activeTabId)
  const unreadTerminalTabs = useAppStore((s) => s.unreadTerminalTabs)
  const unreadAgentCompletionPanes = useAppStore((s) => s.unreadAgentCompletionPanes)
  const collapsed = useAppStore((s) => s.collapsedGroups)
  const toggleCollapsed = useAppStore((s) => s.toggleCollapsedGroup)
  const [group, setGroup] = useState<(typeof GROUPS)[number]>('Machine')
  const listNode = useRef<HTMLDivElement>(null)
  const { statusOpen, setStatusOpen, toggleActivity } = useSidebarActivity(listNode, tabsAbove)
  const sidebarOpen = useAppStore((s) => s.sidebarOpen)
  const activityVisible = statusOpen && (tabsAbove || sidebarOpen)
  const now = useNow(30_000, activityVisible)
  const [activityGrouping, setActivityGrouping] = useState<'session' | 'priority'>('session')
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const searchInput = useRef<HTMLInputElement>(null)
  const closeSearch = useCallback((): void => {
    setSearchOpen(false)
    setQuery('')
  }, [])
  const changeGroup = useCallback(
    (next: (typeof GROUPS)[number]): void => {
      showWorkspaceTabsInSidebar()
      setStatusOpen(false)
      setGroup(next)
    },
    [setStatusOpen]
  )
  useEffect(() => {
    const change = (event: Event): void => {
      const { detail } = event as CustomEvent<{
        enabled?: boolean
        grouping?: 'session' | 'priority'
        group?: (typeof GROUPS)[number]
      }>
      if (detail.group) changeGroup(detail.group)
      if (detail.grouping) setActivityGrouping(detail.grouping)
      if (detail.enabled !== undefined) {
        showSidebarProjects()
        if (detail.enabled && !tabsAbove) useAppStore.getState().setSidebarOpen(true)
        if (!detail.enabled) closeSearch()
        setStatusOpen(detail.enabled)
      }
      event.preventDefault()
    }
    window.addEventListener('orca:set-sidebar-display', change)
    return () => window.removeEventListener('orca:set-sidebar-display', change)
  }, [changeGroup, closeSearch, setStatusOpen, tabsAbove])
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
    () =>
      buildSidebarAgentList(
        tree,
        inputs,
        projectState,
        worktrees,
        hostOptions,
        sleeping,
        windowsShell
      ),
    [hostOptions, inputs, projectState, sleeping, tree, windowsShell, worktrees]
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
  const excludedProjects = new Set(
    projectState.repos
      .filter((repo) => activeRepoFilter.length && !activeRepoFilter.includes(repo.id))
      .map((repo) => repo.id)
  )
  const projects = allProjects.filter(
    (project) => includesHost(project.hostId) && !excludedProjects.has(project.id)
  )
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
  const matches = available.filter(
    (row) =>
      includesHost(row.hostId) &&
      !excludedProjects.has(row.companyId) &&
      sidebarAgentRowMatchesSearch(row, search)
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
  const hasUnread = (row: SidebarRow): boolean =>
    tree.unvisitedPaneKeys.has(row.id) ||
    terminalTabHasUnreadActivity({
      terminalTabId: row.tab.id,
      unreadTerminalTabs,
      unreadAgentCompletionPanes
    })
  const hasAttention = needsYou.length > 0 || available.some(hasUnread)
  const activate = useCallback(
    (row: SidebarRow): void => {
      showSidebarProjects()
      if (tabsAbove) {
        setStatusOpen(false)
      }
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
    },
    [setStatusOpen, tabsAbove]
  )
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
    showWorkspaceTabsInSidebar()
    setStatusOpen(false)
    setQuery('')
    setGroup('Machine')
    const target = allProjects.find(({ id }) => id === project)
    const host = target?.hostId ?? 'unknown-host'
    for (const key of [
      host === 'unknown-host'
        ? 'ra:sidebar-group:unknown-host'
        : `ra:sidebar-group:machine:${host}`,
      `ra:sidebar-group:mc:${host}:${project}`,
      `ra:sidebar-group:mc:${host}:${project}:${state.activeWorktreeId}`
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
  }, [allProjects, setStatusOpen, toggleCollapsed, worktrees])

  useEffect(() => {
    window.addEventListener(SCROLL_TO_CURRENT_WORKSPACE_REVEAL_REQUEST_EVENT, reveal)
    return () =>
      window.removeEventListener(SCROLL_TO_CURRENT_WORKSPACE_REVEAL_REQUEST_EVENT, reveal)
  }, [reveal])

  const renderRows = (items: SidebarRow[]) => (
    <SidebarAgentRows
      items={items}
      byId={byId}
      parents={parents}
      byPriority={statusOpen && activityGrouping === 'priority'}
      statusOpen={statusOpen}
      search={search}
      now={now}
      collapsed={collapsed}
      toggleCollapsed={toggleCollapsed}
      hasUnread={hasUnread}
      isHighlighted={(row) =>
        !allOpen && (row.agent ? row.id === focusedPane : row.tab.id === activeTabId)
      }
      onActivate={activate}
      onRetire={retire}
    />
  )

  const toolbar = (
    <SidebarAgentToolbar
      statusOpen={activityVisible}
      gearInToolbar={gearInToolbar}
      attentionCount={needsYou.length}
      hasAttention={hasAttention}
      group={group}
      activityGrouping={activityGrouping}
      onActivityGroupingChange={setActivityGrouping}
      onGroupChange={changeGroup}
      onToggleStatus={() => {
        if (activityVisible) {
          closeSearch()
        }
        toggleActivity()
      }}
      onOldestRequest={() => activate(needsYou[0])}
      onSearch={() => {
        if (tabsAbove) {
          setStatusOpen(true)
        } else {
          useAppStore.getState().setSidebarOpen(true)
        }
        setSearchOpen(true)
      }}
      onFocusSearch={() => searchInput.current?.focus()}
    />
  )

  const activityRows = statusOpen
    ? matches.filter((row) => row.agentType !== 'shell' && (row.agent || row.agentType))
    : matches

  return (
    <>
      {actionsTarget ? createPortal(toolbar, actionsTarget) : toolbar}
      {searchOpen ? (
        <SidebarAgentSearch
          inputRef={searchInput}
          query={query}
          onChange={setQuery}
          onClose={closeSearch}
        />
      ) : null}
      <div
        ref={listNode}
        className="ra-side-list worktree-sidebar-scrollbar"
        data-ra-activity-view={activityVisible || undefined}
        onKeyDown={(event) => {
          if (tabsAbove && activityVisible && event.key === 'Escape' && !event.defaultPrevented) {
            event.preventDefault()
            setStatusOpen(false)
            closeSearch()
            actionsTarget?.querySelector<HTMLElement>('button[aria-pressed]')?.focus()
          }
        }}
      >
        {!tabsAbove ? children : null}
        <SidebarAgentGroups
          group={statusOpen ? 'Machine' : group}
          search={search}
          activityOnly={statusOpen}
          activityGrouping={activityVisible ? activityGrouping : undefined}
          matches={activityRows}
          projects={projects}
          hosts={hosts.filter((host) => includesHost(host.id))}
          renderRows={renderRows}
          onHostDialogChange={setHostDialog}
        />
      </div>
      <SidebarToolbar hosts={hosts} hostDialog={hostDialog} onHostDialogChange={setHostDialog} />
    </>
  )
})
