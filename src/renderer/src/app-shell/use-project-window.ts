// RA: project membership comes from the catalog, never a filtered list of agents.
import { useLayoutEffect, useState } from 'react'
import { useAppStore } from '@/store'
import {
  FOCUS_TERMINAL_PANE_EVENT,
  SYNC_FIT_PANES_EVENT,
  type FocusTerminalPaneDetail
} from '@/constants/terminal'
import type { AppState } from '@/store/types'
import { LOCAL_EXECUTION_HOST_ID, getRepoExecutionHostId } from '../../../shared/execution-host'
import { getFolderWorkspaceHostId } from '../../../shared/folder-workspaces/folder-workspace-host-id'
import { folderWorkspaceKey, getActiveSidebarWorkspaceId } from '../../../shared/workspace-scope'
import { collectLeafIds } from '../../../shared/workspace-layout/terminal-pane-layout-tree'
import { getPtyExecutionHost } from '../../../shared/terminal/pty/lifecycle/terminal-execution-host'
import type { ProjectView } from '../../../shared/project-window'
import { composeActiveTerminalTheme } from '@/components/terminal-pane/appearance/terminal-appearance'
import { resolveEffectiveTerminalAppearance } from '@/lib/terminal/appearance/terminal-theme'
import { subscribeToSystemPrefersDarkChange } from '@/hooks/theme/use-system-prefers-dark'
import { buildFontFamily } from '../../../shared/monospace-font-family'
import {
  DEFAULT_TERMINAL_FONT_SIZE,
  defaultTerminalFontFamily
} from '../../../shared/terminal/appearance/terminal-platform-defaults'
import { resolveTerminalMinimumContrastRatio } from '../../../shared/terminal-themes/terminal-contrast-correction'

// RA: require a complete project at open, then wait out starting or ended tabs.
export function projectView(s: AppState, id: string, detached = false): ProjectView | string {
  const repo = s.repos.find((r) => r.id === id)
  const folder = s.folderWorkspaces.find((f) => folderWorkspaceKey(f.id) === id)
  const host = repo
    ? getRepoExecutionHostId(repo)
    : folder
      ? getFolderWorkspaceHostId(folder, s.projectGroups)
      : null
  if (host !== LOCAL_EXECUTION_HOST_ID) {
    return 'Local projects only'
  }
  const workspaces = folder ? [id] : (s.worktreesByRepo[id] ?? []).map((w) => w.id)
  const tabs: ProjectView['tabs'] = []
  const active = getActiveSidebarWorkspaceId(s.activeWorkspaceKey, s.activeWorktreeId)
  let selected: string | null = null
  for (const worktreeId of workspaces) {
    const unified = s.unifiedTabsByWorktree[worktreeId] ?? []
    const terms = s.tabsByWorktree[worktreeId] ?? []
    if (
      s.openFiles.some((f) => f.worktreeId === worktreeId) ||
      s.browserTabsByWorktree[worktreeId]?.length ||
      unified.some(
        (t) =>
          t.contentType !== 'terminal' ||
          t.viewMode === 'chat' ||
          (t.executionHostId && t.executionHostId !== LOCAL_EXECUTION_HOST_ID)
      )
    ) {
      return 'Contains non-terminal or remote tabs'
    }
    if (!detached && unified.some((t) => !terms.some((tab) => tab.id === t.entityId))) {
      return 'Waiting for live terminals'
    }
    if (terms.some((t) => t.viewMode === 'chat')) {
      return 'Contains a chat tab'
    }
    const order = new Map(unified.map((t) => [t.entityId, t.sortOrder]))
    for (const tab of [...terms].sort(
      (a, b) => (order.get(a.id) ?? a.sortOrder) - (order.get(b.id) ?? b.sortOrder)
    )) {
      const layout = s.terminalLayoutsByTabId[tab.id]
      if (!layout?.root) {
        if (detached) {
          continue
        }
        return 'Waiting for live split layout'
      }
      const leaves = collectLeafIds(layout.root)
      const ptys: Record<string, string> = {}
      for (const leaf of leaves) {
        const pty = layout.ptyIdsByLeafId?.[leaf] ?? (leaves.length === 1 ? tab.ptyId : null)
        const owner = pty && getPtyExecutionHost(pty)
        if (owner && owner !== LOCAL_EXECUTION_HOST_ID) {
          return 'Contains a remote terminal'
        }
        if (pty && s.ptyIdsByTabId[tab.id]?.includes(pty)) {
          ptys[leaf] = pty
        }
      }
      if (Object.keys(ptys).length !== leaves.length) {
        if (detached) {
          continue
        }
        return 'All terminal panes must be live'
      }
      if (worktreeId === active && s.activeTabIdByWorktree[worktreeId] === tab.id) {
        selected = tab.id
      }
      tabs.push({
        id: tab.id,
        title: tab.customTitle || tab.title,
        worktreeId,
        root: layout.root,
        activeLeafId: layout.activeLeafId,
        ptys
      })
    }
  }
  if (!tabs.length) {
    return 'No live terminal tabs'
  }
  const { settings } = s
  const resolved = settings && resolveEffectiveTerminalAppearance(settings)
  const theme = resolved && settings ? composeActiveTerminalTheme(resolved.theme, settings) : null
  return {
    id,
    name: repo?.displayName ?? folder?.name ?? id,
    selected,
    tabs,
    keybindings: s.keybindings,
    appearance: {
      theme,
      fontFamily: buildFontFamily(settings?.terminalFontFamily || defaultTerminalFontFamily()),
      fontSize: settings?.terminalFontSize ?? DEFAULT_TERMINAL_FONT_SIZE,
      minimumContrastRatio: resolveTerminalMinimumContrastRatio(
        theme?.background,
        resolved?.mode ?? 'dark',
        settings?.terminalMinimumContrastRatio
      )
    },
    dark: document.documentElement.classList.contains('dark')
  }
}

// RA: allow a small overshoot so clicks at the frame never pull a project out.
export function releasedOutside(x: number, y: number, width: number, height: number) {
  return x < -12 || x > width + 12 || y < -12 || y > height + 12
}

// RA: the desktop retains its mounted pane tree and is the only writer.
export function useProjectWindow() {
  const [covered, setCovered] = useState(false)
  useLayoutEffect(() => {
    const api = window.api.projectWindow
    if (!api) {
      return
    }
    let id: string | null = null
    let last = ''
    let previous: string | undefined
    function sync(s: AppState) {
      if (!id) {
        return
      }
      const view = projectView(s, id, true)
      if (typeof view === 'string') {
        api?.update(null)
        return
      }
      const encoded = JSON.stringify(view)
      if (last !== encoded) {
        last = encoded
        api?.update(view)
      }
      const active = getActiveSidebarWorkspaceId(s.activeWorkspaceKey, s.activeWorktreeId)
      const tab =
        view.tabs.find((t) => t.id === view.selected) ??
        view.tabs.find((t) => t.worktreeId === active)
      const selected = tab?.ptys[tab.activeLeafId ?? ''] ?? Object.values(tab?.ptys ?? {})[0]
      setCovered(!!tab)
      if (selected && selected !== previous) {
        api?.focus(selected)
      }
      previous = selected
    }
    const changed = api.onChange((next) => {
      const restore = previous
      id = next
      previous = undefined
      last = ''
      setCovered(false)
      if (id) {
        sync(useAppStore.getState())
      } else {
        requestAnimationFrame(() => {
          window.dispatchEvent(new CustomEvent(SYNC_FIT_PANES_EVENT))
          if (!restore) {
            return
          }
          const state = useAppStore.getState()
          const active = getActiveSidebarWorkspaceId(
            state.activeWorkspaceKey,
            state.activeWorktreeId
          )
          const tabId = active && state.activeTabIdByWorktree[active]
          if (!tabId || !state.ptyIdsByTabId[tabId]?.includes(restore)) {
            return
          }
          const layout = state.terminalLayoutsByTabId[tabId]
          const leafId =
            Object.keys(layout?.ptyIdsByLeafId ?? {}).find(
              (key) => layout?.ptyIdsByLeafId?.[key] === restore
            ) ?? layout?.activeLeafId
          if (leafId) {
            window.dispatchEvent(
              new CustomEvent(FOCUS_TERMINAL_PANE_EVENT, { detail: { tabId, leafId } })
            )
          }
        })
      }
    })
    const stopTheme = subscribeToSystemPrefersDarkChange(() => sync(useAppStore.getState()))
    const unsubscribe = useAppStore.subscribe((s, p) => {
      if (!id) {
        return
      }
      if (
        s.tabsByWorktree === p.tabsByWorktree &&
        s.terminalLayoutsByTabId === p.terminalLayoutsByTabId &&
        s.ptyIdsByTabId === p.ptyIdsByTabId &&
        s.unifiedTabsByWorktree === p.unifiedTabsByWorktree &&
        s.activeTabIdByWorktree === p.activeTabIdByWorktree &&
        s.activeWorkspaceKey === p.activeWorkspaceKey &&
        s.activeWorktreeId === p.activeWorktreeId &&
        s.repos === p.repos &&
        s.worktreesByRepo === p.worktreesByRepo &&
        s.folderWorkspaces === p.folderWorkspaces &&
        s.projectGroups === p.projectGroups &&
        s.openFiles === p.openFiles &&
        s.browserTabsByWorktree === p.browserTabsByWorktree &&
        s.keybindings === p.keybindings &&
        s.settings === p.settings
      ) {
        return
      }
      sync(s)
    })
    function redirect(event: Event) {
      if (!id) {
        return
      }
      const { tabId, leafId } = (event as CustomEvent<FocusTerminalPaneDetail>).detail
      const view = projectView(useAppStore.getState(), id, true)
      if (typeof view === 'string') {
        return
      }
      const tab = view.tabs.find((t) => t.id === tabId)
      const pty = tab?.ptys[leafId ?? tab.activeLeafId ?? ''] ?? Object.values(tab?.ptys ?? {})[0]
      if (pty) {
        event.stopImmediatePropagation()
        api?.focus(pty)
      }
    }
    window.addEventListener(FOCUS_TERMINAL_PANE_EVENT, redirect, true)
    return () => {
      changed()
      stopTheme()
      unsubscribe()
      window.removeEventListener(FOCUS_TERMINAL_PANE_EVENT, redirect, true)
      if (id) {
        api.update(null)
      }
    }
  }, [])
  return covered
}
