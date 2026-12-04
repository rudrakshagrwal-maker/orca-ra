import { useCallback, useDeferredValue, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, Laptop, ListFilter, Plus, Search, Server } from 'lucide-react'
import { toast } from 'sonner'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { useWorktreeMap } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { useNow } from '@/hooks/use-now'
import { INLINE_ACTION_CLASS_NAMES } from '@/components/ui/sonner'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { activateAndRevealWorktree } from '@/lib/workspace/activation/worktree-activation'
import { activateTabAndFocusPane } from '@/lib/workspace/tabs/activate-tab-and-focus-pane'
import { pickerExecutionHosts } from '../../../../shared/execution-host/managed-orcad-execution-host'
import { useSidebarAgentRows } from './use-sidebar-agent-rows'
import {
  openSidebarBoard,
  showSidebarProjects,
  useSidebarAgentShortcuts
} from './use-sidebar-agent-shortcuts'
import { buildSidebarAgentTree } from './sidebar-agent-tree'
import {
  buildSidebarAgentList,
  groupSidebarRows,
  sidebarQuestion,
  type SidebarRow
} from './sidebar-agent-list'
import { selectRaProjectState } from './ra-project-rows'
import { useSidebarHostScopeOptions } from './worktree-list/controls/use-sidebar-host-scope-options'
import { SidebarAgentTreeRow } from './SidebarAgentTreeRow'
import SidebarToolbar, { pairSidebarMachine, sidebarMachineName } from './SidebarToolbar'
import type { AddRemoteHostMode } from './host-admission/ssh/AddRemoteHostDialog'
import { activateWorktreeAgentPane } from './workspace-card/activity/use-worktree-agent-activation'
import { activateRetainedAgentRow } from './workspace-card/activity/activate-retained-agent-row'
import { getFocusedAgentPaneKeyForWorktree } from './workspace-card/activity/focused-agent-row-highlight'

const GROUPS = ['Machine', 'Company', 'State', 'Time'] as const

export default function SidebarAgentSection({
  children
}: {
  children?: ReactNode
}): React.JSX.Element {
  const agentRows = useSidebarAgentRows()
  const rows = useDeferredValue(agentRows.rows)
  const inputs = useDeferredValue(agentRows.inputs)
  const worktrees = useWorktreeMap()
  const projectState = useAppStore(useShallow(selectRaProjectState))
  const { hostOptions } = useSidebarHostScopeOptions()
  const hosts = pickerExecutionHosts(hostOptions)
  const sleeping = useAppStore((s) => s.sleepingAgentSessionsByPaneKey)
  const acknowledged = useAppStore((s) => s.acknowledgedAgentsByPaneKey)
  const focusedPane = useAppStore((s) =>
    s.activeWorktreeId ? getFocusedAgentPaneKeyForWorktree(s, s.activeWorktreeId) : null
  )
  const activeTabId = useAppStore((s) => s.activeTabId)
  const collapsed = useAppStore((s) => s.collapsedGroups)
  const toggleCollapsed = useAppStore((s) => s.toggleCollapsedGroup)
  const [group, setGroup] = useState<(typeof GROUPS)[number]>('Machine')
  const [query, setQuery] = useState('')
  const [revealedDone, setRevealedDone] = useState<ReadonlySet<string>>(new Set())
  const [retired, setRetired] = useState<ReadonlyMap<string, number>>(new Map())
  const [hostDialog, setHostDialog] = useState<AddRemoteHostMode | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const now = useNow(30_000)
  const mac = getShortcutPlatform() === 'darwin'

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

  const available = list.filter(
    (row) => row.state !== 'Done' || retired.get(row.id) !== row.agent?.entry.stateStartedAt
  )
  const search = query.trim().toLowerCase()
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
  const jumps = available
    .filter(
      (row) =>
        !row.closed &&
        (row.state === 'Needs you' || row.dotState === 'working' || row.dotState === 'monitoring')
    )
    .slice(0, 7)
  const activate = useCallback((row: SidebarRow): void => {
    showSidebarProjects()
    const { agent, tab } = row
    if (!agent) {
      activateAndRevealWorktree(tab.worktreeId)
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
  const allOpen = useSidebarAgentShortcuts(jumps, activate, searchRef)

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

  const renderRows = (items: SidebarRow[], nested: boolean) => {
    const byId = new Map(items.map((row) => [row.id, row]))
    const childIds = nested
      ? new Set(
          items.flatMap(({ id }) =>
            (tree.childrenByParentPaneKey.get(id) ?? []).map((worker) => worker.paneKey)
          )
        )
      : new Set<string>()
    const renderRow = (row: SidebarRow): ReactNode => {
      const workers = nested
        ? (tree.childrenByParentPaneKey.get(row.id) ?? []).flatMap((worker) => {
            const item = byId.get(worker.paneKey)
            return item ? [item] : []
          })
        : []
      const foldKey = `ra:sidebar-agent:${row.id}`
      const expanded = !!search || !collapsed.has(foldKey)
      const index = jumps.indexOf(row)
      return (
        <li key={row.id}>
          <SidebarAgentTreeRow
            agent={row.agent}
            agentType={row.agentType}
            dragTabId={!row.closed && row.agent?.rowSource !== 'subagent' ? row.tab.id : undefined}
            displayLabel={row.title}
            dotState={row.dotState}
            isUnvisited={tree.unvisitedPaneKeys.has(row.id)}
            timestamp={row.timestamp}
            now={now}
            highlighted={
              !allOpen && (row.agent ? row.id === focusedPane : row.tab.id === activeTabId)
            }
            workspaceName={row.project}
            activationDisabled={row.closed}
            asleep={row.state === 'Asleep' && !row.closed}
            question={sidebarQuestion(row)}
            shortcut={index === -1 ? undefined : index + 3}
            childAgentCount={workers.length}
            childAgentsExpanded={expanded}
            onToggleChildAgents={search ? undefined : () => toggleCollapsed(foldKey)}
            onRetire={row.state === 'Done' ? () => retire(row) : undefined}
            onActivate={() => activate(row)}
          />
          {expanded && workers.length ? (
            <ul className="ra-agent-workers">{workers.map(renderRow)}</ul>
          ) : null}
        </li>
      )
    }
    return <ul>{items.filter((item) => !childIds.has(item.id)).map(renderRow)}</ul>
  }

  const section = (
    id: string,
    label: string,
    count: number,
    content: ReactNode,
    machine?: (typeof hosts)[number]
  ) => {
    const key = `ra:sidebar-group:${id}`
    const open = !!search || !collapsed.has(key)
    const Icon = machine ? (machine.kind === 'local' ? Laptop : Server) : ChevronDown
    return (
      <section key={id} className={machine ? 'ra-machine' : 'ra-company'}>
        <button
          type="button"
          className="ra-group-heading"
          aria-expanded={open}
          aria-disabled={!!search}
          onClick={search ? undefined : () => toggleCollapsed(key)}
        >
          {machine ? <ChevronDown className="ra-fold" size={9} aria-hidden="true" /> : null}
          <Icon size={machine ? 14 : 9} aria-hidden="true" />
          <span className="ra-agent-title">{label}</span>
          {count ? <span className="ra-group-count">{count}</span> : null}
        </button>
        {open ? content : null}
      </section>
    )
  }

  const listedHosts = new Set<string>(hosts.map((host) => host.id))
  const unlisted = matches.filter((row) => !row.hostId || !listedHosts.has(row.hostId))
  const companiesForMachine = (rows: SidebarRow[]) =>
    [...Map.groupBy(rows, (row) => row.companyId)].map(([id, company]) => {
      const key = `ra:sidebar-group:mc:${company[0].hostId ?? ''}:${id}`
      const open = !!search || !collapsed.has(key)
      return (
        <div key={id}>
          <button
            type="button"
            className="ra-company-label"
            aria-expanded={open}
            onClick={search ? undefined : () => toggleCollapsed(key)}
          >
            <ChevronDown className="ra-fold" size={9} aria-hidden="true" />
            {company[0].project}
          </button>
          {open ? renderRows(company, true) : null}
        </div>
      )
    })
  const flatGroups =
    group === 'State' || group === 'Time'
      ? groupSidebarRows(matches, group, now).filter(([, items]) => items.length)
      : null
  const content =
    group === 'Machine' ? (
      <>
        {hosts.map((host) => {
          const items = matches.filter((row) => row.hostId === host.id)
          if (search && !items.length) {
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
                  onClick={() => void pairSidebarMachine(host, setHostDialog)}
                >
                  Pair this machine
                </button>
              ) : null}
              {companiesForMachine(items)}
            </>,
            host
          )
        })}
        {unlisted.length
          ? section(
              'unknown-host',
              'Unknown machine',
              unlisted.length,
              companiesForMachine(unlisted)
            )
          : null}
      </>
    ) : group === 'Company' ? (
      <>
        {matches.some((row) => row.pinned)
          ? section(
              'pinned',
              'Pinned',
              0,
              renderRows(
                matches.filter((row) => row.pinned),
                true
              )
            )
          : null}
        {[
          ...Map.groupBy(
            matches.filter((row) => !row.pinned),
            (row) => row.companyId
          )
        ].map(([id, items]) => {
          const done = items.filter((row) => row.state === 'Done')
          const shown = revealedDone.has(id) || search ? done : done.slice(0, 3)
          const live = items.filter((row) => row.state !== 'Done')
          return section(
            `company:${id}`,
            items[0].project,
            live.filter((row) => row.state !== 'Asleep').length,
            <>
              {renderRows([...live, ...shown], true)}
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
      flatGroups?.map(([label, items]) =>
        section(`${group}:${label}`, label, items.length, renderRows(items, false))
      )
    )

  return (
    <>
      <div className="ra-side-head">
        <button
          type="button"
          className="ra-side-tab"
          aria-pressed={!allOpen}
          onClick={showSidebarProjects}
          title={mac ? '⌘1' : 'Ctrl+1'}
        >
          Projects
        </button>
        <button
          type="button"
          className="ra-side-tab"
          aria-pressed={allOpen}
          onClick={openSidebarBoard}
          title={mac ? '⌘2' : 'Ctrl+2'}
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
          title={mac ? 'New agent (⌘K)' : 'New agent (Ctrl+K)'}
          onClick={() => window.dispatchEvent(new Event('ra:open-new-agent'))}
        >
          <Plus size={14} />
        </button>
      </div>
      <label className="ra-side-search">
        <Search size={13} aria-hidden="true" />
        <input
          ref={searchRef}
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
        <span aria-hidden="true">{mac ? '⌘ F' : 'Ctrl F'}</span>
      </label>
      <div className="ra-side-list worktree-sidebar-scrollbar">
        {children}
        {content}
        {!(flatGroups?.length ?? matches.length) ? (
          <div className="ra-empty">{search ? 'No agents match' : 'No agents'}</div>
        ) : null}
      </div>
      <SidebarToolbar hosts={hosts} hostDialog={hostDialog} onHostDialogChange={setHostDialog} />
    </>
  )
}
