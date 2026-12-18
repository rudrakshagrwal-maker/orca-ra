import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { useNow } from '@/hooks/use-now'
import { useWorktreeMap } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { findRegisteredTerminalTab } from '@/runtime/hosted-terminals/mounted-surfaces/mounted-terminal-tab-registry'
import { isWindowVisible } from '@/lib/window-activity/window-visibility-interval'
import type { DashboardAgentRow } from '../dashboard/useDashboardData'
import { activateWorktreeAgentPane } from '../sidebar/workspace-card/activity/use-worktree-agent-activation'
import { activateRetainedAgentRow } from '../sidebar/workspace-card/activity/activate-retained-agent-row'
import { AgentRowCloseButton } from '../sidebar/AgentRowCloseButton'
import { useSidebarAgentRows } from '../sidebar/use-sidebar-agent-rows'
import { selectRaProjectState } from '../sidebar/ra-project-rows'
import { buildSidebarAgentList } from '../sidebar/sidebar-agent-list'
import { buildSidebarAgentTree } from '../sidebar/sidebar-agent-tree'
import { useSidebarHostScopeOptions } from '../sidebar/worktree-list/controls/use-sidebar-host-scope-options'
import { sidebarMachineName } from '../sidebar/SidebarToolbar'
import { RaAgentGlyph, RaAgentTile, raAgentAction } from './RaAgentMark'
import { folderWorkspaceKey } from '../../../../shared/workspace-scope'
import { pickerExecutionHosts } from '../../../../shared/execution-host/managed-orcad-execution-host'
import { parsePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { terminalSafeLine } from '../../../../shared/terminal/output/terminal-safe-text'
import { formatCompactDuration } from '../../../../shared/agent-status/presentation/agent-row-decay-state'

// RA 4 Dec: no state filter on the board; needs-you boxes already sort first.
const ORDER = ['Needs you', 'Working', 'Asleep', 'Done']

const terminalLine = (line: string): boolean => !!line.trim() && !/^\s*[─━═]{3,}\s*$/.test(line)

const visibleTailCards = new WeakMap<Element, (visible: boolean) => void>()
let tailObserver: IntersectionObserver | undefined

const BoardTerminalTail = memo(function BoardTerminalTail({
  tabId,
  worktreeId,
  paneKey,
  lineCount
}: {
  tabId: string
  worktreeId: string
  paneKey: string
  lineCount: number
}) {
  const [visible, setVisible] = useState(false)
  const [tail, setTail] = useState('')
  const clock = useNow(2_000, visible)
  const parked = useRef<{ ref: string; until: number; tail: Promise<string> } | null>(null)
  const leafId = parsePaneKey(paneKey)?.leafId
  const watch = useCallback((node: HTMLSpanElement | null) => {
    const card = node?.closest('.ra-board-card-main')
    if (!card) {
      return
    }
    tailObserver ??= new IntersectionObserver((entries) => {
      for (const entry of entries) {
        visibleTailCards.get(entry.target)?.(entry.isIntersecting)
      }
    })
    const observer = tailObserver
    visibleTailCards.set(card, setVisible)
    observer.observe(card)
    return () => {
      observer.unobserve(card)
      visibleTailCards.delete(card)
    }
  }, [])

  useEffect(() => {
    if (!visible || !leafId || !isWindowVisible()) {
      return undefined
    }
    const manager = findRegisteredTerminalTab(tabId, worktreeId)?.tab.getManager()
    const pane = manager?.getPanes().find((item) => item.leafId === leafId)
    const buffer = pane?.terminal.buffer.active
    if (buffer) {
      const lines: string[] = []
      const last = Math.min(buffer.length - 1, buffer.baseY + buffer.cursorY)
      for (let index = last; index >= Math.max(0, last - 100) && lines.length < 3; index--) {
        const line = buffer.getLine(index)?.translateToString(true)
        if (line && terminalLine(line)) {
          lines.unshift(line.slice(0, 160))
        }
      }
      if (lines.length) {
        parked.current = null
        setTail(lines.join('\n'))
        return undefined
      }
    }

    const formatTail = (raw: string): string =>
      raw
        .slice(-8192)
        .split('\n')
        .map(terminalSafeLine)
        .filter(terminalLine)
        .slice(-3)
        .map((line) => line.slice(0, 160))
        .join('\n')
    const layout = useAppStore.getState().terminalLayoutsByTabId[tabId]
    const inline = layout?.buffersByLeafId?.[leafId]
    const ref = layout?.scrollbackRefsByLeafId?.[leafId]
    if (inline || !ref) {
      parked.current = null
      setTail(inline ? formatTail(inline) : '')
      return undefined
    }
    if (parked.current?.ref !== ref || parked.current.until <= clock) {
      parked.current = {
        ref,
        until: clock + 30_000,
        tail: window.api.session
          .readTerminalScrollback({ ref, tail: true })
          .then((raw) => (raw ? formatTail(raw) : ''))
          .catch(() => '')
      }
    }
    let current = true
    void parked.current.tail.then((text) => {
      if (current && isWindowVisible()) {
        setTail(text)
      }
    })
    return () => {
      current = false
    }
  }, [clock, leafId, tabId, visible, worktreeId])

  return (
    <span className="ra-board-tail" ref={watch}>
      {tail.split('\n').slice(-lineCount).join('\n')}
    </span>
  )
})

export function RaAgentsBoard({ onClose }: { onClose: () => void }): React.JSX.Element {
  // RA 4 Dec: columns are always projects; a machine dropdown picks whose agents fill them.
  const [machine, setMachine] = useState<string>('all')
  const now = useNow(30_000)
  const worktrees = useWorktreeMap()
  const projectState = useAppStore(useShallow(selectRaProjectState))
  const sleeping = useAppStore((s) => s.sleepingAgentSessionsByPaneKey)
  const acknowledged = useAppStore((s) => s.acknowledgedAgentsByPaneKey)
  const { hostOptions } = useSidebarHostScopeOptions()
  const { rows, inputs } = useSidebarAgentRows()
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
      buildSidebarAgentList(tree, inputs, projectState, worktrees, hostOptions, sleeping).filter(
        (row): row is typeof row & { agent: DashboardAgentRow } => !!row.agent && !row.closed
      ),
    [tree, inputs, projectState, worktrees, hostOptions, sleeping]
  )
  const parentKeys = new Map(
    [...tree.childrenByParentPaneKey].flatMap(([parent, children]) =>
      children.map((row) => [row.paneKey, parent] as const)
    )
  )

  const agents = list.map((session) => {
    const { agent: row, title, state, timestamp, hostId, companyId, project, dotState } = session
    const activationKey = row.activationPaneKey ?? row.paneKey
    const status = dotState ?? 'idle'
    const age = now - timestamp
    return {
      row,
      session,
      title,
      status,
      state,
      hostId,
      project,
      companyId,
      activationKey,
      timestamp,
      age: age < 60_000 ? 'now' : formatCompactDuration(age)
    }
  })
  const machines = pickerExecutionHosts(hostOptions)
  const matching = agents.filter(
    (agent) => agent.state !== 'Done' && (machine === 'all' || agent.hostId === machine)
  )
  const columnId = (agent: (typeof agents)[number]): string => agent.companyId
  const columns = new Map<string, { title: string; rows: typeof agents }>()
  for (const repo of projectState.repos) {
    columns.set(repo.id, { title: repo.displayName, rows: [] })
  }
  for (const folder of projectState.folders) {
    if (!folder.isArchived) {
      columns.set(folderWorkspaceKey(folder.id), { title: folder.name, rows: [] })
    }
  }
  for (const agent of matching) {
    const id = columnId(agent)
    if (!columns.has(id)) {
      columns.set(id, {
        title: agent.project,
        rows: []
      })
    }
    columns.get(id)?.rows.push(agent)
  }
  const open = (agent: (typeof agents)[number]): void => {
    onClose()
    const activate =
      agent.row.rowSource === 'retained' && agent.state !== 'Asleep'
        ? activateRetainedAgentRow
        : activateWorktreeAgentPane
    activate(agent.row.tab.worktreeId, agent.row.tab.id, agent.activationKey)
  }
  const parentKey = (agent: (typeof agents)[number]) => parentKeys.get(agent.row.paneKey)
  function parentIn(agent: (typeof agents)[number], keys: ReadonlySet<string>): string | undefined {
    let parent = parentKey(agent)
    while (parent && !keys.has(parent)) {
      parent = parentKeys.get(parent)
    }
    return parent
  }

  return (
    <section className="ra-all-agents" aria-labelledby="ra-board-title">
      <h2 className="ra-board-title" id="ra-board-title">
        All agents
      </h2>
      <div className="ra-board-scroll scrollbar-sleek">
        <div className="ra-board-filters">
          <select
            className="ra-machine-select"
            aria-label="Machine"
            value={machine}
            onChange={(event) => setMachine(event.target.value)}
          >
            <option value="all">All machines</option>
            {machines.map((host) => (
              <option key={host.id} value={host.id}>
                {sidebarMachineName(host)}
              </option>
            ))}
          </select>
        </div>
        <div className="ra-board-columns">
          {[...columns].map(([id, column]) => {
            const ids = new Set(column.rows.map(({ row }) => row.paneKey))
            const roots = column.rows.filter((agent) => !parentIn(agent, ids))
            const rootIds = new Set(roots.map(({ row }) => row.paneKey))
            const allInColumn = agents.filter(
              (agent) => columnId(agent) === id && (machine === 'all' || agent.hostId === machine)
            )
            roots.sort(
              (a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || b.timestamp - a.timestamp
            )
            return (
              <section className="ra-board-column" key={id} aria-label={column.title}>
                <h3>
                  {column.title}
                  {column.rows.length ? (
                    <span className="ra-board-count">{column.rows.length}</span>
                  ) : null}
                </h3>
                {roots.length ? (
                  roots.map((agent) => {
                    const { row, title, state, status, age, activationKey } = agent
                    const action = raAgentAction(row.entry, status)
                    const children = allInColumn.filter(
                      (child) => parentIn(child, rootIds) === row.paneKey
                    )
                    return (
                      <article
                        className="ra-board-card relative"
                        key={row.paneKey}
                        data-needs={state === 'Needs you'}
                        data-asleep={state === 'Asleep'}
                      >
                        <button
                          className="ra-board-card-main"
                          type="button"
                          onClick={() => open(agent)}
                        >
                          <span className="ra-board-card-head">
                            <RaAgentTile agent={row.agentType} size={16} />
                            <span className="ra-board-agent-title">{title}</span>
                            <RaAgentGlyph
                              state={status}
                              entry={row.entry}
                              asleep={state === 'Asleep'}
                            />
                            <span className="ra-board-age">{age}</span>
                          </span>
                          {action ? (
                            <span className="ra-board-action">
                              <span>{action}</span>
                            </span>
                          ) : null}
                          {state !== 'Asleep' ? (
                            <BoardTerminalTail
                              tabId={row.tab.id}
                              worktreeId={row.tab.worktreeId}
                              paneKey={activationKey}
                              lineCount={state === 'Needs you' ? 3 : 2}
                            />
                          ) : null}
                        </button>
                        <div className="absolute right-2 top-2">
                          <AgentRowCloseButton row={agent.session} title={title} />
                        </div>
                        {children.length ? (
                          <div className="ra-board-workers">
                            {children.map((child) => (
                              <div key={child.row.paneKey} className="flex min-w-0 items-center">
                                <button
                                  type="button"
                                  className="min-w-0"
                                  onClick={() => open(child)}
                                >
                                  <RaAgentTile agent={child.row.agentType} size={13} />
                                  <span className="ra-board-agent-title">{child.title}</span>
                                  <RaAgentGlyph
                                    state={child.status}
                                    entry={child.row.entry}
                                    asleep={child.state === 'Asleep'}
                                  />
                                  <span className="ra-board-age">{child.age}</span>
                                </button>
                                <AgentRowCloseButton row={child.session} title={child.title} />
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </article>
                    )
                  })
                ) : (
                  <div className="ra-board-empty">Nothing here</div>
                )}
              </section>
            )
          })}
          {columns.size === 0 ? <div className="ra-board-empty">No agents</div> : null}
        </div>
      </div>
    </section>
  )
}
