import {
  memo,
  useCallback,
  useDeferredValue,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode
} from 'react'
import { ListFilter, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { useWorktreeMap } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { useOptionalShortcutLabel } from '@/hooks/useShortcutLabel'
import { INLINE_ACTION_CLASS_NAMES } from '@/components/ui/sonner'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import { activateTabAndFocusPane } from '@/lib/workspace/tabs/activate-tab-and-focus-pane'
import { pickerExecutionHosts } from '../../../../shared/execution-host/managed-orcad-execution-host'
import { useSidebarAgentRows } from './use-sidebar-agent-rows'
import {
  openSidebarBoard,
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
import { SidebarAgentGroups, SIDEBAR_AGENT_GROUPS as GROUPS } from './SidebarAgentGroups'
import type { AddRemoteHostMode } from './host-admission/ssh/AddRemoteHostDialog'
import { activateWorktreeAgentPane } from './workspace-card/activity/use-worktree-agent-activation'
import { activateRetainedAgentRow } from './workspace-card/activity/activate-retained-agent-row'
import { getFocusedAgentPaneKeyForWorktree } from './workspace-card/activity/focused-agent-row-highlight'

export default function SidebarAgentSection({
  children
}: {
  children?: ReactNode
}): React.JSX.Element {
  const agentRows = useSidebarAgentRows()
  const rows = useDeferredValue(agentRows.rows)
  const inputs = useDeferredValue(agentRows.inputs)
  const sleeping = useDeferredValue(useAppStore((s) => s.sleepingAgentSessionsByPaneKey))
  const acknowledged = useDeferredValue(useAppStore((s) => s.acknowledgedAgentsByPaneKey))
  return (
    <SidebarAgentList rows={rows} inputs={inputs} sleeping={sleeping} acknowledged={acknowledged}>
      {children}
    </SidebarAgentList>
  )
}

const SidebarAgentList = memo(function SidebarAgentList({
  rows,
  inputs,
  sleeping,
  acknowledged,
  children
}: ReturnType<typeof useSidebarAgentRows> & {
  sleeping: ReturnType<typeof useAppStore.getState>['sleepingAgentSessionsByPaneKey']
  acknowledged: ReturnType<typeof useAppStore.getState>['acknowledgedAgentsByPaneKey']
  children?: ReactNode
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
  const [retired, setRetired] = useState<ReadonlyMap<string, number>>(new Map())
  const [hostDialog, setHostDialog] = useState<AddRemoteHostMode | null>(null)
  const allOpen = useSidebarBoardOpen()
  const boardShortcut = useOptionalShortcutLabel('app.openAgentsBoard')
  const launchShortcut = useOptionalShortcutLabel('app.newAgentBar')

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
  const projects = useMemo(
    () => buildSidebarProjects(projectState, worktrees, hostOptions),
    [hostOptions, projectState, worktrees]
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
  const committedRows = useRef(byId)
  useLayoutEffect(() => {
    committedRows.current = byId
  }, [byId])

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
      !search ||
      row.title.toLowerCase().includes(search) ||
      row.project.toLowerCase().includes(search)
  )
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
  const getEventRow = useCallback((event: MouseEvent): SidebarRow | undefined => {
    const id =
      event.currentTarget.closest<HTMLElement>('[data-sidebar-agent-id]')?.dataset.sidebarAgentId
    return id ? committedRows.current.get(id) : undefined
  }, [])
  const activateRow = useCallback(
    (event: MouseEvent): void => {
      const row = getEventRow(event)
      if (row && !row.closed) {
        activate(row)
      }
    },
    [activate, getEventRow]
  )
  const toggleWorkers = useCallback(
    (event: MouseEvent): void => {
      const row = getEventRow(event)
      if (row) {
        toggleCollapsed(`ra:sidebar-agent:${row.id}`)
      }
    },
    [getEventRow, toggleCollapsed]
  )
  const retire = useCallback(
    (event: MouseEvent): void => {
      const row = getEventRow(event)
      const stamp = row?.agent?.entry.stateStartedAt
      if (!row || stamp === undefined) {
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
    },
    [getEventRow]
  )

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
      const detail = row.agent?.childRow?.detail
      return (
        <li key={row.id} data-sidebar-agent-id={row.id}>
          <SidebarAgentTreeRow
            toolName={detail?.kind === 'operation' ? detail.toolName : row.agent?.entry.toolName}
            agentType={row.agentType}
            dragTabId={!row.closed && row.agent?.rowSource !== 'subagent' ? row.tab.id : undefined}
            displayLabel={row.title}
            dotState={row.dotState}
            isUnvisited={tree.unvisitedPaneKeys.has(row.id)}
            timestamp={row.timestamp}
            highlighted={
              !allOpen && (row.agent ? row.id === focusedPane : row.tab.id === activeTabId)
            }
            workspaceName={row.project}
            activationDisabled={row.closed}
            asleep={row.state === 'Asleep' && !row.closed}
            question={sidebarQuestion(row)}
            childAgentCount={workers.length}
            childAgentsExpanded={expanded}
            onToggleChildAgents={search ? undefined : toggleWorkers}
            onRetire={matchesHere.has(row.id) && row.state === 'Done' ? retire : undefined}
            onActivate={activateRow}
          />
          {expanded && workers.length ? (
            <ul className="ra-agent-workers">{workers.map(renderRow)}</ul>
          ) : null}
        </li>
      )
    }
    return <ul>{roots.map(renderRow)}</ul>
  }

  return (
    <>
      <div className="ra-side-head">
        <button
          type="button"
          className="ra-side-tab"
          aria-pressed={!allOpen}
          onClick={showSidebarProjects}
        >
          Projects
        </button>
        <button
          type="button"
          className="ra-side-tab"
          aria-pressed={allOpen}
          onClick={openSidebarBoard}
          title={boardShortcut ? `All agents (${boardShortcut})` : undefined}
        >
          All
        </button>
        <span className="flex-1" />
        {needsYou.length ? (
          <button
            type="button"
            className="ra-need-pill"
            aria-label={`${needsYou.length} need you. Open the oldest.`}
            title="Open the oldest agent waiting for you"
            onClick={() => activate(needsYou[0])}
          >
            <span />
            {needsYou.length}
          </button>
        ) : null}
        <button
          type="button"
          className="ra-side-icon"
          aria-label={`Group by ${group}. Click to change`}
          title={`Group by ${group}`}
          onClick={() => setGroup(GROUPS[(GROUPS.indexOf(group) + 1) % GROUPS.length])}
        >
          <ListFilter size={14} />
        </button>
        <button
          type="button"
          className="ra-side-icon"
          aria-label="New agent"
          title={launchShortcut ? `New agent (${launchShortcut})` : 'New agent'}
          onClick={() => window.dispatchEvent(new Event('ra:open-new-agent'))}
        >
          <Plus size={14} />
        </button>
      </div>
      <label className="ra-side-search">
        <Search size={13} aria-hidden="true" />
        <input
          type="search"
          autoComplete="off"
          aria-label="Search agents"
          placeholder="Search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') {
              return
            }
            event.stopPropagation()
            setQuery('')
            event.currentTarget.blur()
          }}
        />
      </label>
      <div className="ra-side-list worktree-sidebar-scrollbar">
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
