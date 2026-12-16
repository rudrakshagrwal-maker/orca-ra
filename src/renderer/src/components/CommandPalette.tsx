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
import { activateWorkspaceTabPaletteResult } from '@/lib/workspace/search/tabs/workspace-tab-palette-activation'
import { commandResults, type PaletteRow } from '@/lib/workspace/search/palette/ra-command-results'
import { resolveUnifiedTabLabel } from '../../../shared/tab-title-resolution'
import { buildSidebarAgentList, buildSidebarProjects } from './sidebar/sidebar-agent-list'
import { readSidebarAgentRows } from './sidebar/use-sidebar-agent-rows'
import { buildSidebarAgentTree } from './sidebar/sidebar-agent-tree'
import { selectLiveSidebarAgents, selectRaProjectState } from './sidebar/ra-project-rows'
import { activateWorktreeAgentPane } from './sidebar/workspace-card/activity/use-worktree-agent-activation'
import { addRaTask, useRaTaskData } from '@/hooks/use-ra-task-data'
import { startRaTask, liveTaskId } from './ra-new-agent/ra-task-start'
import { taskProject, type OpenTask, type CompletedTask } from '../../../shared/ra-tasks'

// RA: freeze destinations on open so live title changes cannot move the keyboard selection.
function destinations() {
  const state = useAppStore.getState()
  const projectState = selectRaProjectState(state)
  const worktrees = getIndexedWorktreeMap(selectWorktreesByRepo(state))
  const projects = buildSidebarProjects(projectState, worktrees, []).flatMap((project) => {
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
  const agents = buildSidebarAgentList(
    tree,
    inputs,
    projectState,
    worktrees,
    [],
    state.sleepingAgentSessionsByPaneKey
  ).flatMap(({ agent, closed, title, project }) => {
    if (!agent || closed || !live.has(agent.paneKey)) {
      return []
    }
    return [
      {
        id: agent.paneKey,
        taskId: liveTaskId(agent.tab.quickCommandLabel, agent.entry.prompt),
        title,
        hint: project,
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
  const tabs = Object.values(state.unifiedTabsByWorktree)
    .flatMap((items) => items ?? [])
    .sort((a, b) => (b.lastFocusedAt ?? b.createdAt) - (a.lastFocusedAt ?? a.createdAt))
    .map((tab) => ({
      id: [tab.executionHostId, tab.worktreeId, tab.groupId, tab.id].join(':'),
      title: resolveUnifiedTabLabel(
        tab,
        state.settings?.tabAutoGenerateTitle === true,
        'Untitled tab'
      ),
      hint: state.getKnownWorktreeById(tab.worktreeId, tab.executionHostId)?.displayName,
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
          activateWorkspaceTabPaletteResult({ ...tab, tabId: tab.id, contentType }).status ===
          'failed'
        ) {
          toast.error('Tab no longer available.')
        }
      }
    }))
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
    const status =
      'completedAt' in task
        ? 'Done today'
        : task.blocked_on || (task.state === 'todo' ? 'Ready' : 'Working')
    toast(task.task, { description: [taskProject(task), task.owner, status].join(' · ') })
  }
  return {
    places: [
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
