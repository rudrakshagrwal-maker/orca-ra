import { useState } from 'react'
import { toast } from 'sonner'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command'
import { SHOW_SESSION_SEARCH } from '@/app-shell/fork-surface-visibility'
import { dispatchAppCommand } from '@/lib/app-commands/app-command-dispatch'
import { useAppStore } from '@/store'
import { openProjectBoardFromUi } from '@/lib/editor/file-operations/open-project-board'
import { getIndexedWorktreeMap } from '@/store/slices/worktrees/listing/worktree-catalog-index'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import {
  activateWorkspaceTabPaletteResult,
  paletteLeafExists
} from '@/lib/workspace/search/tabs/workspace-tab-palette-activation'
import { isWorkerTab } from './terminal/worker-tab-visibility'
import {
  commandResults,
  paletteTab,
  paletteTitle,
  type PaletteRow
} from '@/lib/workspace/search/palette/ra-command-results'
import { parsePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import { resolveUnifiedTabLabel } from '../../../shared/tab-title-resolution'
import { buildSidebarAgentList, buildSidebarProjects } from './sidebar/sidebar-agent-list'
import { readSidebarAgentRows } from './sidebar/use-sidebar-agent-rows'
import { buildSidebarAgentTree } from './sidebar/sidebar-agent-tree'
import { selectLiveSidebarAgents, selectRaProjectState } from './sidebar/ra-project-rows'
import { activateWorktreeAgentPane } from './sidebar/workspace-card/activity/use-worktree-agent-activation'
import { addRaTask, useRaTaskData } from '@/hooks/use-ra-task-data'
import { startRaTask, liveTaskId } from './ra-new-agent/ra-task-start'
import type { OpenTask, CompletedTask } from '../../../shared/ra-tasks'

// RA: freeze destinations on open so live title changes cannot move the keyboard selection.
function destinations() {
  const state = useAppStore.getState()
  const projectState = selectRaProjectState(state)
  const worktrees = getIndexedWorktreeMap(selectWorktreesByRepo(state))
  const sidebarProjects = buildSidebarProjects(projectState, worktrees, [])
  const projectNames = new Map(sidebarProjects.map(({ id, label }) => [id, label]))
  const projects = sidebarProjects.flatMap((project) => {
    const target = project.target
    if (!target) {
      return []
    }
    return [
      {
        id: project.hostId + project.id,
        title: project.label,
        select: () => activateAndRevealWorkspace(target, { executionHostId: project.hostId })
      }
    ]
  })
  const { inputs, rows } = readSidebarAgentRows(state)
  const live = new Set(selectLiveSidebarAgents({ inputs, rows }).map((row) => row.paneKey))
  const tree = buildSidebarAgentTree(
    rows,
    { ...inputs, acknowledgedAgentsByPaneKey: state.acknowledgedAgentsByPaneKey },
    inputs.runtimeAgentOrchestrationByPaneKey
  )
  const sidebar = buildSidebarAgentList(
    tree,
    inputs,
    projectState,
    worktrees,
    [],
    state.sleepingAgentSessionsByPaneKey
  )
  const agents = sidebar.flatMap(({ agent, closed, title, companyId }) => {
    if (!agent || closed || !live.has(agent.paneKey)) {
      return []
    }
    return [
      {
        id: agent.paneKey,
        taskId: liveTaskId(agent.tab.quickCommandLabel, agent.entry.prompt),
        title: paletteTitle(title),
        hint: projectNames.get(companyId),
        keywords: [agent.agentType],
        select: () =>
          activateWorktreeAgentPane(
            agent.tab.worktreeId,
            agent.tab.id,
            agent.activationPaneKey ?? agent.paneKey
          )
      }
    ]
  })
  const byTab = new Map<string, (typeof sidebar)[number]>()
  const key = (worktree: string, id: string) => `${worktree}\0${id}`
  for (const row of sidebar) {
    const pane = row.agent && parsePaneKey(row.agent.activationPaneKey ?? row.agent.paneKey)
    if (pane && !paletteLeafExists(state, row.tab.id, pane.leafId)) {
      continue
    }
    const id = key(row.tab.worktreeId, row.tab.id)
    if (!row.closed && row.agent?.rowSource !== 'subagent' && !byTab.has(id)) {
      byTab.set(id, row)
    }
  }
  const tabs = Object.values(state.unifiedTabsByWorktree)
    .flatMap((items) => items ?? [])
    .sort((a, b) => (b.lastFocusedAt ?? b.createdAt) - (a.lastFocusedAt ?? a.createdAt))
    .map((tab) => {
      const terminal = tab.contentType === 'terminal' || tab.contentType === 'agent-session'
      const row = terminal
        ? (byTab.get(key(tab.worktreeId, tab.entityId)) ?? byTab.get(key(tab.worktreeId, tab.id)))
        : undefined
      const leafId =
        row?.agent && parsePaneKey(row.agent.activationPaneKey ?? row.agent.paneKey)?.leafId
      const worktree = state.getKnownWorktreeById(tab.worktreeId, tab.executionHostId)
      const label = resolveUnifiedTabLabel(
        tab,
        state.settings?.tabAutoGenerateTitle === true,
        'Untitled tab'
      )
      return {
        id: [tab.executionHostId, tab.worktreeId, tab.groupId, tab.id].join(':'),
        ...(terminal
          ? paletteTab(label, isWorkerTab(state, tab.worktreeId, tab.id), row)
          : { title: label }),
        hint:
          projectNames.get(worktree?.repoId ?? tab.worktreeId) ?? projectNames.get(tab.worktreeId),
        select: () => {
          const current = useAppStore.getState()
          const { contentType, worktreeId, executionHostId } = tab
          if (contentType === 'browser' || contentType === 'simulator') {
            if (activateAndRevealWorkspace(worktreeId, { executionHostId })) {
              current.focusGroup(worktreeId, tab.groupId)
              current.activateTab(tab.id, { worktreeId })
              current.setActiveTabType(contentType, worktreeId)
            }
          } else if (
            activateWorkspaceTabPaletteResult({ ...tab, tabId: tab.id, contentType, leafId })
              .status === 'failed'
          ) {
            toast.error('Tab no longer available.')
          }
        }
      }
    })
  const commands: PaletteRow[] = [
    {
      id: 'new',
      title: 'New agent',
      select: () => dispatchAppCommand('app.newAgentBar', 'palette')
    },
    { id: 'project', title: 'Add project', select: () => state.openModal('add-repo') }
  ]
  if (state.activeWorktreeId) {
    commands.push(
      { id: 'file', title: 'Go to File', select: () => state.openModal('quick-open') },
      {
        id: 'board',
        title: 'Open Excalidraw board',
        keywords: ['drawing', 'diagram', 'whiteboard'],
        select: () => openProjectBoardFromUi()
      }
    )
  }
  if (SHOW_SESSION_SEARCH) {
    commands.push({
      id: 'history',
      title: 'Search agent chats',
      keywords: ['sessions', 'history', 'claude', 'codex'],
      select: () => dispatchAppCommand('sidebar.sessionSearch', 'palette')
    })
  }
  const openTask = (task: OpenTask | CompletedTask) => {
    const agent = agents.find((item) => item.taskId === task.id)
    if (agent) {
      agent.select()
      return
    }
    window.dispatchEvent(new CustomEvent('ra:open-tasks', { detail: task.id }))
  }
  return {
    places: [
      {
        id: 'tasks',
        title: 'Tasks',
        select: () => window.dispatchEvent(new Event('ra:open-tasks'))
      },
      {
        id: 'all',
        title: 'All agents',
        select: () => window.dispatchEvent(new Event('ra:open-all-agents'))
      },
      { id: 'settings', title: 'Settings', select: () => state.openSettingsPage() }
    ],
    commands,
    projects,
    agents,
    tabs,
    openTask,
    run: startRaTask,
    add: async (text: string) => {
      await addRaTask(text)
      toast.success('Task added')
    }
  }
}

export default function CommandPalette(): React.JSX.Element {
  const close = useAppStore((s) => s.closeModal)
  const [query, setQuery] = useState('')
  const [sources] = useState(destinations)
  const { snapshot, error } = useRaTaskData()
  const groups = commandResults(query, { ...sources, snapshot })
  const select = (row: PaletteRow) => {
    close()
    window.dispatchEvent(new Event('ra:close-all-agents'))
    useAppStore.getState().setActiveView('terminal')
    requestAnimationFrame(() => {
      void Promise.resolve()
        .then(row.select)
        .catch((reason: Error) => toast.error(reason.message))
    })
  }
  return (
    <CommandDialog
      open
      shouldFilter={false}
      commandProps={{ loop: true }}
      contentClassName="ra-command-palette"
      overlayClassName="ra-command-palette-scrim"
      onOpenChange={(open) => {
        if (!open) {
          close()
        }
      }}
    >
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder="Find a task, agent, tab, project or command…"
      />
      <CommandList>
        <CommandEmpty>{error || (snapshot ? 'No matches' : 'Loading tasks…')}</CommandEmpty>
        {groups.map(({ heading, rows }) => (
          <CommandGroup key={heading} heading={heading}>
            {rows.map((row) => (
              <CommandItem key={row.id} value={`${heading}:${row.id}`} onSelect={() => select(row)}>
                <span className="truncate">{row.title}</span>
                {row.hint && (
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">{row.hint}</span>
                )}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </CommandDialog>
  )
}
