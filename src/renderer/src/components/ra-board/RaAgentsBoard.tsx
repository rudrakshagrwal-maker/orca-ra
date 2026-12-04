import { useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { useNow } from '@/hooks/use-now'
import { useWorktreeMap } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { readMountedPaneTails } from '@/lib/pane-manager/pane-manager-registry'
import type { DashboardAgentRow } from '../dashboard/useDashboardData'
import { activateWorktreeAgentPane } from '../sidebar/workspace-card/activity/use-worktree-agent-activation'
import { activateRetainedAgentRow } from '../sidebar/workspace-card/activity/activate-retained-agent-row'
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
type GroupBy = 'Projects' | 'Machines'

export function RaAgentsBoard({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [groupBy, setGroupBy] = useState<GroupBy>('Projects')
  const [parkedBuffers, setParkedBuffers] = useState<ReadonlyMap<string, string>>(new Map())
  const now = useNow(2_000)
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
  const scrollback = readMountedPaneTails(3)
  const parentKeys = new Map(
    [...tree.childrenByParentPaneKey].flatMap(([parent, children]) =>
      children.map((row) => [row.paneKey, parent] as const)
    )
  )

  const parkedRefs = JSON.stringify(
    [
      ...new Set(
        list.flatMap(({ agent, tab }) => {
          const paneKey = agent.activationPaneKey ?? agent.paneKey
          const leaf = parsePaneKey(paneKey)?.leafId
          if (!leaf) {
            return []
          }
          const layout = inputs.terminalLayoutsByTabId[tab.id]
          const ref = layout?.scrollbackRefsByLeafId?.[leaf]
          return ref && !layout?.buffersByLeafId?.[leaf] ? [ref] : []
        })
      )
    ].sort()
  )
  useEffect(() => {
    let current = true
    const refs = JSON.parse(parkedRefs) as string[]
    void Promise.all(
      refs.map(async (ref) => {
        try {
          const content = await window.api.session.readTerminalScrollback({ ref })
          return [ref, content ?? ''] as const
        } catch {
          return [ref, ''] as const
        }
      })
    ).then((values) => {
      if (current) {
        setParkedBuffers(new Map(values))
      }
    })
    return () => {
      current = false
    }
  }, [parkedRefs])

  const agents = list.map(
    ({ agent: row, title, state, timestamp, hostId, companyId, project, dotState }) => {
      const activationKey = row.activationPaneKey ?? row.paneKey
      const leaf = parsePaneKey(activationKey)?.leafId
      const layout = inputs.terminalLayoutsByTabId[row.tab.id]
      const status = dotState ?? 'idle'
      const raw =
        leaf &&
        (layout?.buffersByLeafId?.[leaf] ??
          parkedBuffers.get(layout?.scrollbackRefsByLeafId?.[leaf] ?? ''))
      const lineCount = state === 'Needs you' ? 3 : 2
      const tail =
        scrollback.get(activationKey) ||
        (raw
          ? raw
              .split('\n')
              .slice(-80)
              .map(terminalSafeLine)
              .filter((line) => line.trim() && !/^\s*[─━═]{3,}\s*$/.test(line))
              .join('\n')
          : '')
      const age = now - timestamp
      return {
        row,
        title,
        status,
        state,
        hostId,
        project,
        companyId,
        activationKey,
        timestamp,
        tail: tail
          .split('\n')
          .slice(-lineCount)
          .map((line) => line.slice(0, 160))
          .join('\n'),
        age: age < 60_000 ? 'now' : formatCompactDuration(age)
      }
    }
  )
  const matching = agents.filter((agent) => agent.state !== 'Done')
  const columnId = (agent: (typeof agents)[number]): string =>
    groupBy === 'Projects' ? agent.companyId : (agent.hostId ?? 'unknown')
  const columns = new Map<string, { title: string; rows: typeof agents }>()
  if (groupBy === 'Projects') {
    for (const repo of projectState.repos) {
      columns.set(repo.id, { title: repo.displayName, rows: [] })
    }
    for (const folder of projectState.folders) {
      if (!folder.isArchived) {
        columns.set(folderWorkspaceKey(folder.id), { title: folder.name, rows: [] })
      }
    }
  } else {
    for (const host of pickerExecutionHosts(hostOptions)) {
      columns.set(host.id, { title: sidebarMachineName(host), rows: [] })
    }
  }
  for (const agent of matching) {
    const id = columnId(agent)
    if (!columns.has(id)) {
      columns.set(id, {
        title: groupBy === 'Projects' ? agent.project : (agent.hostId ?? 'Unknown machine'),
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
          <div className="ra-segments" role="group" aria-label="Group agents">
            {(['Projects', 'Machines'] as const).map((group) => (
              <button
                type="button"
                key={group}
                aria-pressed={groupBy === group}
                onClick={() => setGroupBy(group)}
              >
                {group}
              </button>
            ))}
          </div>
        </div>
        <div className="ra-board-columns">
          {[...columns].map(([id, column]) => {
            const ids = new Set(column.rows.map(({ row }) => row.paneKey))
            const roots = column.rows.filter((agent) => !parentIn(agent, ids))
            const rootIds = new Set(roots.map(({ row }) => row.paneKey))
            const allInColumn = agents.filter((agent) => columnId(agent) === id)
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
                    const { row, title, state, status, age, tail } = agent
                    const action = raAgentAction(row.entry, status)
                    const children = allInColumn.filter(
                      (child) => parentIn(child, rootIds) === row.paneKey
                    )
                    return (
                      <article
                        className="ra-board-card"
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
                            <RaAgentTile agent={row.agentType} />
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
                          {tail && state !== 'Asleep' ? (
                            <span className="ra-board-tail">{tail}</span>
                          ) : null}
                        </button>
                        {children.length ? (
                          <div className="ra-board-workers">
                            {children.map((child) => (
                              <button
                                type="button"
                                key={child.row.paneKey}
                                onClick={() => open(child)}
                              >
                                <RaAgentTile agent={child.row.agentType} />
                                <span className="ra-board-agent-title">{child.title}</span>
                                <RaAgentGlyph
                                  state={child.status}
                                  entry={child.row.entry}
                                  asleep={child.state === 'Asleep'}
                                />
                                <span className="ra-board-age">{child.age}</span>
                              </button>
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
