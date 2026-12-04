import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject
} from 'react'
import { ChevronLeft, ChevronRight, Folder, SquareTerminal } from 'lucide-react'
import { AgentStateDot } from '@/components/AgentStateDot'
import type { RepoIcon } from '../../../../shared/repo-icon'
import { DEFAULT_REPO_BADGE_COLOR } from '../../../../shared/repo-badge-color'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { useWorktreeMap } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'
import { resolveAgentRowPaneLiveTitle } from '@/components/dashboard/agent-row-pane-live-title'
import { useNow } from '@/hooks/use-now'
import { SCROLL_TO_CURRENT_WORKSPACE_REVEAL_REQUEST_EVENT } from '@/lib/workspace/navigation/scroll-to-current-workspace-status'
import { meaningfulAgentSessionTitle, resolveAgentSessionTitle } from '../../../../shared/tab-title-resolution'
import { parsePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { getActiveSidebarWorkspaceId } from '../../../../shared/workspace-scope'
import { activateAndRevealWorkspace, activateAndRevealWorktree } from '@/lib/workspace/activation/worktree-activation'
import { activateTabAndFocusPane } from '@/lib/workspace/tabs/activate-tab-and-focus-pane'
import { formatCompactDuration } from '../../../../shared/agent-status/presentation/agent-row-decay-state'
import { SidebarHeaderActions } from './sidebar-header-actions'
import { buildRaProjects, selectRaProjectState } from './ra-project-rows'
import { useSidebarAgentRows } from './use-sidebar-agent-rows'
import { getAgentDotState } from './workspace-card/activity/worktree-card-agent-summary'
import { activateWorktreeAgentPane } from './workspace-card/activity/use-worktree-agent-activation'
import { getFocusedAgentPaneKeyForWorktree } from './workspace-card/activity/focused-agent-row-highlight'

// Two-letter tile: capitals and digits first (EcoValley -> EV, A2Z -> A2), else the first two letters.

/** RA 3 Dec: every project is a folder in its own colour, the morning look; logos read amateur. */
export function ProjectTile({ color }: { name?: string; icon?: RepoIcon | null; color?: string }): React.JSX.Element {
  return <Folder className="ra-folder" strokeWidth={1.75} style={color && color !== DEFAULT_REPO_BADGE_COLOR ? { color } : undefined} aria-hidden />
}

export function projectInitials(name: string): string {
  const marks = name.match(/[A-Z0-9]/g) ?? []
  return (marks.length >= 2 ? marks.slice(0, 2).join('') : name.slice(0, 2)).toUpperCase()
}

function ProjectCardSection({
  id,
  cards,
  open,
  children
}: {
  id: string
  cards: RefObject<Map<string, HTMLElement>>
  open: boolean
  children: ReactNode
}): React.JSX.Element {
  const register = useCallback((node: HTMLElement | null) => {
    if (node) cards.current.set(id, node)
    else cards.current.delete(id)
  }, [cards, id])
  return <section ref={register} className="ra-project" data-open={open}>{children}</section>
}

export function RaProjectCards(): React.JSX.Element {
  // Why: agent titles and status tick many times a second; deferring lets scroll and typing win.
  const agentRows = useSidebarAgentRows()
  const rows = useDeferredValue(agentRows.rows)
  const inputs = useDeferredValue(agentRows.inputs)
  const worktrees = useWorktreeMap()
  const state = useAppStore(useShallow(selectRaProjectState))
  const focused = useAppStore((s) => s.activeWorktreeId ? getFocusedAgentPaneKeyForWorktree(s, s.activeWorktreeId) : null)
  const now = useNow(60_000)
  const activeTabId = useAppStore((s) => s.activeTabId)
  const open = useAppStore((s) => s.openProjectCards)
  const setOpen = useAppStore((s) => s.setProjectCardOpen)
  const cards = useRef(new Map<string, HTMLElement>())
  const projects = useMemo(
    () => buildRaProjects(state, worktrees, { rows, inputs }),
    [state, rows, worktrees, inputs]
  )
  const latestProjects = useRef(projects)
  useLayoutEffect(() => {
    latestProjects.current = projects
  }, [projects])

  useEffect(() => {
    const reveal = () => {
      const store = useAppStore.getState()
      const active = getActiveSidebarWorkspaceId(store.activeWorkspaceKey, store.activeWorktreeId)
      const project = latestProjects.current.find((candidate) => active && candidate.owns(active))
      if (project) {
        setOpen(project.id, true)
        cards.current.get(project.id)?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
      }
    }
    window.addEventListener(SCROLL_TO_CURRENT_WORKSPACE_REVEAL_REQUEST_EVENT, reveal)
    return () => window.removeEventListener(SCROLL_TO_CURRENT_WORKSPACE_REVEAL_REQUEST_EVENT, reveal)
  }, [setOpen])

  // RA: a parent's worker rows fold under a ‹ arrow; open by default.
  const [foldedWorkers, setFoldedWorkers] = useState<ReadonlySet<string>>(new Set())
  const toggleWorkers = (paneKey: string): void => setFoldedWorkers((prev) => {
    const next = new Set(prev)
    if (!next.delete(paneKey)) next.add(paneKey)
    return next
  })

  return <>
    <div className="ra-head">
      <span>Projects</span>
      <SidebarHeaderActions />
    </div>
    {projects.map((project) => <ProjectCardSection
      key={project.id}
      id={project.id}
      cards={cards}
      open={open.has(project.id)}
    >
      <button
        type="button"
        className="ra-row ra-project-heading"
        aria-expanded={open.has(project.id)}
        onClick={() => {
          // RA 3 Dec: the heading always folds; an idle project also opens its workspace, since it has no agent row to click.
          setOpen(project.id)
          if (!project.agents.length && project.target) activateAndRevealWorkspace(project.target)
        }}
      >
        <ProjectTile name={project.name} icon={project.icon} color={project.color} />
        <span className="ra-label ra-project-name">{project.name}</span>
        {project.agents.length ? <span className="ra-count">{project.agents.length}</span> : null}
        <ChevronRight className="ra-chevron" />
      </button>
      <div className="ra-fold" inert={!open.has(project.id)}>
        <div>
          {project.agents.length || project.shells.length ? null : <div className="ra-empty">Nothing running</div>}
          <div className="ra-agent-box">
            {project.agents.filter((row) => !foldedWorkers.has(row.lineage.parentPaneKey ?? '')).map((row) => {
              const activationKey = row.activationPaneKey ?? row.paneKey
              const paneTitle = resolveAgentRowPaneLiveTitle(inputs.terminalLayoutsByTabId[row.tab.id], inputs.runtimePaneTitlesByTabId[row.tab.id], parsePaneKey(activationKey)?.leafId, row.runtimePaneId)
              // A worker's dispatch name ("codex: orca fixes") beats its generated terminal title.
              const named = row.entry.orchestration?.displayName ?? row.entry.orchestration?.taskTitle
              const title = named ? named : paneTitle === undefined
                ? resolveAgentSessionTitle(row.tab, row.entry.terminalTitle, 'Untitled session', row.entry.providerSession?.id)
                : meaningfulAgentSessionTitle(paneTitle ?? '') || 'Untitled session'
              const age = Math.max(0, now - row.entry.updatedAt)
              const dotState = getAgentDotState(row)
              return <button
                key={row.paneKey}
                type="button"
                className="ra-row ra-agent"
                data-state={dotState}
                data-child={project.agents.some((parent) => parent.paneKey === row.lineage.parentPaneKey) || undefined}
                data-current={focused === row.paneKey || (row.rowSource !== 'subagent' && focused === activationKey) || undefined}
                title={title}
                onClick={() => activateWorktreeAgentPane(row.tab.worktreeId, row.tab.id, activationKey)}
              >
                <AgentTypeIcon agentType={row.agentType} size={14} />
                <span className="ra-label">{title}</span>
                <AgentStateDot state={dotState} size="sm" />
                <span className="ra-age">{age < 60_000 ? 'now' : formatCompactDuration(age)}</span>
                {(() => {
                  // RA: a parent shows how many workers hang under it, like the 1 Dec sidebar.
                  const workers = project.agents.filter((child) => child.lineage.parentPaneKey === row.paneKey).length
                  if (!workers) return null
                  const shown = !foldedWorkers.has(row.paneKey)
                  // A span, not a button: it sits inside the row button.
                  return <span
                    role="button"
                    tabIndex={0}
                    className="ra-workers"
                    aria-expanded={shown}
                    aria-label={`${shown ? 'Hide' : 'Show'} ${workers} worker${workers === 1 ? '' : 's'}`}
                    onClick={(event) => { event.stopPropagation(); toggleWorkers(row.paneKey) }}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter' && event.key !== ' ') return
                      event.preventDefault(); event.stopPropagation(); toggleWorkers(row.paneKey)
                    }}
                  ><ChevronLeft /></span>
                })()}
              </button>
            })}
          </div>
          {project.shells.map((tab) => <button
            key={tab.id}
            type="button"
            className="ra-row ra-agent"
            data-current={activeTabId === tab.id || undefined}
            title={tab.customTitle ?? tab.title}
            onClick={() => { activateAndRevealWorktree(tab.worktreeId); activateTabAndFocusPane(tab.id, null) }}
          >
            <SquareTerminal size={14} className="ra-shell-icon" />
            <span className="ra-label">{tab.customTitle ?? tab.title}</span>
          </button>)}
        </div>
      </div>
    </ProjectCardSection>)}
    {/* RA: Bots come back with the bot system; no dead + button until then. */}
  </>
}
