import { SHOW_SESSION_SEARCH, SHOW_SIDEBAR_FILES } from '@/app-shell/fork-surface-visibility'
import { getRendererAppPlatform } from '@/app-shell/platform/renderer-app-platform'
import { getIndexedWorktreeMap } from '@/store/slices/worktrees/listing/worktree-catalog-index'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import { dispatchAppCommand } from '@/lib/app-commands/app-command-dispatch'
import { dispatchWorkspaceTabCommand } from '@/lib/workspace/tabs/workspace-tab-commands'
import {
  resolveActiveAgentProject,
  resolveRaProjectWorkspace
} from '@/components/sidebar/ra-project-rows'
import { activateAndRevealWorkspaceWithOutcome } from '@/lib/workspace/activation/worktree-activation'
import { useAppStore } from '@/store'
import { openProjectBoard } from '@/lib/editor/file-operations/open-project-board'
import { buildSidebarHostOptions } from '@/components/sidebar/worktree-list/controls/sidebar-host-options'
import { setSidebarLiveWidth } from '@/components/sidebar/sidebar-live-width'
import { computerAwakeSettingsForMode } from '../../../../shared/computer-awake-mode'
import { getHostDisplayLabelOverrides } from '../../../../shared/host-setting-overrides'
import { getEffectiveKeybindingsForAction } from '../../../../shared/keybindings/effective'
import {
  isKeybindingActionId,
  KEYBINDING_DEFINITIONS
} from '../../../../shared/keybindings/definitions'
import { folderWorkspaceKey } from '../../../../shared/workspace-scope'
import { OPEN_EXCALIDRAW_ACTION, type DesktopCommand } from '../../../../shared/rpc-contract/desktop-command-params'
import { runTerminalTabCommand } from './terminal-tab-command'

const awakeModes = { off: 'off', 'while-working': 'auto', always: 'on' } as const
const awakeLabels = { off: 'off', auto: 'while-working', on: 'always' } as const

const tabSwitch = {
  'tab.nextSameType': { direction: 1, scope: 'same-type' },
  'tab.previousSameType': { direction: -1, scope: 'same-type' },
  'tab.nextAllTypes': { direction: 1, scope: 'all-types' },
  'tab.previousAllTypes': { direction: -1, scope: 'all-types' },
  'tab.nextTerminal': { direction: 1, scope: 'terminal' },
  'tab.previousTerminal': { direction: -1, scope: 'terminal' }
} as const

function findByName<T extends { id: string; name: string }>(
  items: T[],
  selector: string,
  kind: string
): T {
  const exact = items.find(({ id }) => id === selector)
  if (exact) return exact
  const matches = items.filter(({ name }) => name.toLowerCase() === selector.toLowerCase())
  if (matches.length !== 1) {
    throw new Error(
      matches.length
        ? `Ambiguous ${kind}: ${selector}. Use its ID.`
        : `Unknown ${kind}: ${selector}.`
    )
  }
  return matches[0]!
}

function getProjectWorkspaceId(project: string): string {
  const store = useAppStore.getState()
  const worktrees = [...getIndexedWorktreeMap(selectWorktreesByRepo(store)).values()]
  const projectRepoIds = new Set(store.projects.find(({ id }) => id === project)?.sourceRepoIds)
  const repoCandidates = store.repos.map((repo) => ({
    id: repo.id,
    name: repo.displayName,
    workspaceId: worktrees.find(
      (worktree) => worktree.repoId === repo.id && worktree.isMainWorktree && !worktree.isArchived
    )?.id
  }))
  const projectCandidates = repoCandidates.filter(
    (repo) => projectRepoIds.has(repo.id) && repo.workspaceId
  )
  if (projectCandidates.length > 1)
    throw new Error('The project has several main workspaces. Pass a repository ID.')
  const target = findByName(
    [
      ...repoCandidates,
      ...projectCandidates.map((repo) => ({ ...repo, id: project })),
      ...selectFolderWorkspaces(store)
        .filter((folder) => !folder.isArchived)
        .map((folder) => ({
          id: folderWorkspaceKey(folder.id),
          name: folder.name,
          workspaceId: folderWorkspaceKey(folder.id)
        }))
    ],
    project,
    'project'
  )
  if (!target.workspaceId) {
    throw new Error('The project has no main workspace on this desktop.')
  }
  return target.workspaceId
}

function openNewAgent(project?: string): { opened: true; workspaceId?: string } {
  const store = useAppStore.getState()
  if (!project) {
    if (!dispatchAppCommand('app.newAgentBar', 'cli'))
      throw new Error('The new-agent bar is unavailable in the current view.')
    return { opened: true }
  }
  const workspaceId = getProjectWorkspaceId(project)
  if (store.activeView !== 'terminal' || store.activeModal !== 'none') {
    throw new Error('The new-agent bar is unavailable in the current view.')
  }
  window.dispatchEvent(new CustomEvent('ra:open-new-agent', { detail: { workspaceId } }))
  return { opened: true, workspaceId }
}

async function runRegisteredAction(id: string, args: Record<string, string>): Promise<unknown> {
  if (
    id === OPEN_EXCALIDRAW_ACTION &&
    (Object.keys(args).length === 0 || (args.project && Object.keys(args).length === 1))
  ) {
    return openProjectBoard(args.project ? getProjectWorkspaceId(args.project) : undefined)
  }
  if (
    id === 'tab.selectByIndex' &&
    Object.keys(args).length === 1 &&
    /^[1-9]$/.test(args.index ?? '')
  ) {
    return runTerminalTabCommand({ action: 'focus-tab', index: Number(args.index) })
  }
  if (id === 'app.newAgentBar' && args.project && Object.keys(args).length === 1) {
    return openNewAgent(args.project)
  }
  if (
    id === 'workspace.selectByIndex' &&
    Object.keys(args).length === 1 &&
    /^[1-9]$/.test(args.index ?? '')
  ) {
    return focusProject(Number(args.index) - 1)
  }
  if (Object.keys(args).length) throw new Error(`Invalid arguments for ${id}. See orca do --list.`)
  if (id === 'worktree.navigateUp' || id === 'worktree.navigateDown') {
    return focusProject(id === 'worktree.navigateUp' ? 'up' : 'down')
  }
  if (id === 'tab.reopenClosed') return runTerminalTabCommand({ action: 'reopen-tab' })
  if (id === 'app.settings') {
    useAppStore.getState().openSettingsPage()
    return { id, applied: true }
  }
  const switchTab = Object.hasOwn(tabSwitch, id) ? tabSwitch[id as keyof typeof tabSwitch] : null
  const applied = switchTab
    ? dispatchWorkspaceTabCommand({ type: 'switch', ...switchTab, floatingPanelOwned: false })
    : id === 'tab.previousRecent'
      ? dispatchWorkspaceTabCommand({ type: 'previous-recent', floatingPanelOwned: false })
      : id === 'tab.close'
        ? dispatchWorkspaceTabCommand({ type: 'close', context: 'app', keepWorkspaceOpen: true })
        : dispatchAppCommand(id, 'cli')
  if (!applied) {
    throw new Error(`Action ${id} is unavailable in the current view. See orca do --list.`)
  }
  return { id, applied: true }
}

function focusProject(selection: number | 'up' | 'down'): { workspaceId: string } {
  const state = useAppStore.getState()
  const target =
    typeof selection === 'number'
      ? { workspaceId: resolveRaProjectWorkspace(state, selection), executionHostId: undefined }
      : resolveActiveAgentProject(state, selection)
  const workspaceId = target?.workspaceId
  if (
    !workspaceId ||
    !(
      'opened' in
      activateAndRevealWorkspaceWithOutcome(workspaceId, {
        executionHostId: target?.executionHostId,
        navigationIntent: 'user-open'
      })
    )
  ) {
    throw new Error('No workspace is available at that position.')
  }
  return { workspaceId }
}

function setSidebarDisplay(detail: object): void {
  if (
    window.dispatchEvent(new CustomEvent('orca:set-sidebar-display', { detail, cancelable: true }))
  ) {
    throw new Error('The sidebar is unavailable in the current view.')
  }
}

export async function runDesktopCommand(command: DesktopCommand): Promise<unknown> {
  const store = useAppStore.getState()
  switch (command.action) {
    case 'run':
      return runRegisteredAction(command.id, command.args)
    case 'activity':
      setSidebarDisplay(command)
      return { enabled: command.enabled, grouping: command.grouping }
    case 'sidebar-group':
      setSidebarDisplay(command)
      return { group: command.group }
    case 'sidebar-resize':
      store.setSidebarWidth(command.width)
      setSidebarLiveWidth(command.width)
      return { width: command.width }
    case 'sidebar-sort':
      if (command.projects) {
        if (command.sort === 'name') throw new Error('Projects support manual or recent sort.')
        store.setProjectOrderBy(command.sort)
      } else {
        store.setSortBy(command.sort)
      }
      return { sort: command.sort, projects: command.projects }
    case 'sidebar-view':
      if (
        (command.view === 'files' && !SHOW_SIDEBAR_FILES) ||
        (command.view === 'search' && !SHOW_SESSION_SEARCH)
      ) {
        throw new Error(`The ${command.view} view is unavailable in this Orca build.`)
      }
      store.setSidebarView(command.view)
      return { view: command.view }
    case 'sidebar-host': {
      const options = buildSidebarHostOptions({
        ...store,
        hostLabelOverrides: getHostDisplayLabelOverrides(store.settings)
      })
      const host =
        command.host === 'all' || command.host === 'local'
          ? command.host
          : findByName(
              options.map((option) => ({ ...option, name: option.label })),
              command.host,
              'host'
            ).id
      store.setWorkspaceHostScope(host)
      return { host }
    }
    case 'new-agent':
      return openNewAgent(command.project)
    case 'painting': {
      const library = window.api.ui.windowPaintings
      if (!library) throw new Error('Window paintings are unavailable on this desktop.')
      const name = command.name
      if (!name) {
        const [paintings, pending] = await Promise.all([library.thumbnails(), library.pending()])
        return { paintings: paintings.map((painting) => painting.name), pending }
      }
      if (
        name !== 'none' &&
        name !== 'rotate' &&
        !(await library.thumbnails()).some((painting) => painting.name === name)
      ) {
        throw new Error(`Unknown painting: ${name}.`)
      }
      await store.updateSettingsOrThrow(
        name === 'none'
          ? { paintedBackground: false }
          : {
              paintedBackground: true,
              windowPainting: name === 'rotate' ? null : name
            }
      )
      return { painting: name }
    }
    case 'keep-awake': {
      if (command.mode)
        await store.updateSettingsOrThrow(computerAwakeSettingsForMode(awakeModes[command.mode]))
      const status = await window.api.agentAwake.getStatus()
      return { ...status, mode: awakeLabels[status.mode] }
    }
    case 'keybindings-set': {
      if (!isKeybindingActionId(command.id)) throw new Error(`Unknown action: ${command.id}.`)
      if (command.bindings === null) await store.resetKeybindingOverride(command.id)
      else await store.setKeybindingOverride(command.id, command.bindings)
      return readKeybindings(command.id)
    }
    case 'keybindings-get':
      return readKeybindings(command.id)
  }
}

function readKeybindings(id?: string) {
  const { keybindings } = useAppStore.getState()
  const platform = getRendererAppPlatform()
  if (id && !isKeybindingActionId(id)) throw new Error(`Unknown action: ${id}.`)
  const ids =
    id && isKeybindingActionId(id)
      ? [id]
      : KEYBINDING_DEFINITIONS.map((definition) => definition.id)
  return {
    keybindings: ids.map((action) => ({
      id: action,
      override: keybindings[action] ?? null,
      bindings: getEffectiveKeybindingsForAction(action, platform, keybindings)
    }))
  }
}
