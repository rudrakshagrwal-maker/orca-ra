import { Button } from '@/components/ui/button'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { closeAgentRow } from './sidebar-agent-close'
import { formatAgentToolPreview } from '@/lib/agent-status/presentation/agent-row-tool-preview'
import { raProgramName } from '@/components/ra-board/RaAgentMark'
import { SidebarAgentTreeRow } from './SidebarAgentTreeRow'
import { sidebarActivityDetails, sidebarQuestion, type SidebarRow } from './sidebar-agent-list'
import { projectSidebarAgentTree } from './sidebar-agent-tree'
import { splitWorktreeId } from '../../../../shared/worktree/id'

export function sidebarAgentRowMatchesSearch(row: SidebarRow, search: string): boolean {
  return (
    !search ||
    [
      row.title,
      row.agentType ? raProgramName(row.agentType) : null,
      row.shellName,
      row.project,
      row.worktreeName,
      row.path,
      sidebarQuestion(row)
    ].some((text) => text?.toLowerCase().includes(search))
  )
}

export function SidebarAgentRows({
  items,
  allFinished,
  byId,
  parents,
  byPriority,
  statusOpen,
  search,
  now,
  collapsed,
  toggleCollapsed,
  hasUnread,
  isHighlighted,
  onActivate
}: {
  items: SidebarRow[]
  allFinished?: SidebarRow[]
  byId: ReadonlyMap<string, SidebarRow>
  parents: ReadonlyMap<string, string>
  byPriority: boolean
  statusOpen: boolean
  search: string
  now: number
  collapsed: ReadonlySet<string>
  toggleCollapsed: (id: string) => void
  hasUnread: (row: SidebarRow) => boolean
  isHighlighted: (row: SidebarRow) => boolean
  onActivate: (row: SidebarRow) => void
}): React.JSX.Element {
  const [showOlder, setShowOlder] = useState(false)
  const finished = items.filter((row) => row.state === 'Done')
  const older = new Set(
    finished.filter(
      (row) =>
        (parents.has(row.id) || row.agent?.entry.orchestration?.dispatchId) &&
        !isHighlighted(row) &&
        now - (row.agent?.entry.stateStartedAt || row.timestamp) >= 3_600_000
    )
  )
  const visible = search || showOlder ? items : items.filter((row) => !older.has(row))
  const { roots, workersByParent } = byPriority
    ? { roots: visible, workersByParent: new Map<string, SidebarRow[]>() }
    : projectSidebarAgentTree(visible, byId, parents)
  const matchesHere = new Set(items.map((row) => row.id))
  const renderRow = (row: SidebarRow, depth: number): ReactNode => {
    const workers = workersByParent.get(row.id) ?? []
    const foldKey = `ra:sidebar-agent:${row.id}`
    const expanded = !!search || !collapsed.has(foldKey)
    const entry = row.agent?.entry
    const message =
      byPriority && entry
        ? (
            sidebarQuestion(row) ||
            formatAgentToolPreview(entry, row.state === 'Needs you' ? 'waiting' : 'working') ||
            (!entry.lastAssistantMessageIsToolOutput ? entry.lastAssistantMessage : undefined)
          )
            ?.split(/\r?\n/)
            .find((line) => line.trim())
            ?.trim()
        : undefined
    return (
      <li
        key={row.id}
        data-sidebar-agent-id={row.id}
        style={{ '--ra-agent-depth': depth } as CSSProperties}
      >
        <SidebarAgentTreeRow
          agentType={row.agentType}
          dragTabId={!row.closed && row.agent?.rowSource !== 'subagent' ? row.tab.id : undefined}
          paneKey={row.agent?.activationPaneKey ?? row.agent?.paneKey}
          cachePaneKey={row.agent?.rowSource !== 'subagent' ? row.agent?.paneKey : undefined}
          checkpointWorktreeId={
            splitWorktreeId(row.tab.worktreeId) ? row.tab.worktreeId : undefined
          }
          checkpointHostId={row.ownerHostId ?? undefined}
          displayLabel={
            row.agentType && row.agentType !== 'shell'
              ? raProgramName(row.agentType)
              : (row.shellName ?? 'Terminal')
          }
          terminalTitle={row.title}
          dotState={row.dotState}
          isUnvisited={hasUnread(row)}
          highlighted={isHighlighted(row)}
          workspaceName={row.project}
          worktreeName={depth > 0 ? row.worktreeName : undefined}
          path={row.path}
          activity={
            statusOpen
              ? {
                  ...sidebarActivityDetails(row, now),
                  session: byPriority ? (row.sessionName ?? row.project) : undefined,
                  message
                }
              : undefined
          }
          activationDisabled={row.closed}
          asleep={row.state === 'Asleep' && !row.closed}
          question={sidebarQuestion(row)}
          childAgentCount={workers.length}
          childAgentsExpanded={expanded}
          onToggleChildAgents={search ? undefined : () => toggleCollapsed(foldKey)}
          onRetire={
            matchesHere.has(row.id) && row.state === 'Done' ? () => closeAgentRow(row) : undefined
          }
          onActivate={() => onActivate(row)}
          dismissOnly={row.dismissOnly}
          onClose={() => closeAgentRow(row)}
        />
        {expanded && workers.length ? (
          <ul className="ra-agent-workers">
            {workers.map((worker) => renderRow(worker, depth + 1))}
          </ul>
        ) : null}
      </li>
    )
  }
  return (
    <>
      <ul>{roots.map((row) => renderRow(row, 0))}</ul>
      {finished.length ? (
        <div className="flex flex-wrap gap-1">
          {!search && older.size ? (
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={showOlder}
              onClick={() => setShowOlder(!showOlder)}
            >
              {showOlder ? 'Hide' : 'Show'} older workers ({older.size})
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              const busy = new Set(
                [...byId.values()]
                  .filter((row) => row.state !== 'Done' && !row.dismissOnly)
                  .map((row) => row.tab.id)
              )
              for (const row of allFinished ?? finished) {
                closeAgentRow({
                  ...row,
                  clearFinished: true,
                  onlySettledPane: busy.has(row.tab.id)
                })
                if (!row.dismissOnly) {
                  busy.add(row.tab.id)
                }
              }
            }}
          >
            Clear finished
          </Button>
        </div>
      ) : null}
    </>
  )
}
