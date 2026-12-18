// RA: one revocable grant per live project, keyed by the trusted renderer's pane list.
import type { BrowserWindow, WebContents } from 'electron'
import { abortWhenRendererGone } from '../ipc/renderer-lifetime-abort'
import type { ProjectView } from '../../shared/project-window'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { makePaneKey } from '../../shared/workspace-layout/stable-pane-id'
import {
  collectLeafIds,
  pruneLeaves
} from '../../shared/workspace-layout/terminal-pane-layout-tree'

// RA: transfer human input and viewport claims only. Keep protocol replies and dispatches flowing.
const controlled = new Set<string>()
export function setProjectControl(ids: Iterable<string>) {
  controlled.clear()
  for (const id of ids) {
    controlled.add(id)
  }
}
export function projectControls(id: string, kind: string = 'driving') {
  return kind === 'driving' && controlled.has(id)
}
export function acceptsProjectInput(id: string, active: string | null, focused: boolean) {
  return focused && active === id && projectControls(id)
}

// RA: crash, owner reload and a failed first paint all use the normal return path.
export function watchProjectWindow(
  win: BrowserWindow,
  owner: WebContents,
  ready: () => boolean,
  returned: () => void
) {
  const lifetime = abortWhenRendererGone(owner)
  const close = () => {
    if (!win.isDestroyed()) {
      win.destroy()
    }
  }
  const deadline = setTimeout(() => {
    if (!ready()) {
      close()
    }
  }, 15000)
  lifetime.signal.addEventListener('abort', close, { once: true })
  win.webContents.once('render-process-gone', close)
  win.webContents.once('preload-error', close)
  win.webContents.once('unresponsive', close)
  win.webContents.once('did-fail-load', close)
  win.webContents.once('did-finish-load', () => win.webContents.once('did-start-navigation', close))
  win.once('closed', () => {
    clearTimeout(deadline)
    lifetime.dispose()
    returned()
  })
}

export function projectPanes(view: ProjectView) {
  const panes = new Map<string, { key: string; worktree: string }>()
  for (const tab of view.tabs) {
    for (const leaf of collectLeafIds(tab.root)) {
      const id = tab.ptys[leaf]
      if (!id || panes.has(id)) {
        throw new Error('Unbound or duplicate project pane')
      }
      panes.set(id, { key: makePaneKey(tab.id, leaf), worktree: tab.worktreeId })
    }
  }
  return panes
}

// RA: a shell exit can race a complete desktop layout. Retain its live siblings.
export function liveProjectView(
  view: ProjectView,
  panes: ReturnType<typeof projectPanes>
): ProjectView {
  const tabs: ProjectView['tabs'] = []
  for (const tab of view.tabs) {
    const entries = Object.entries(tab.ptys)
    const kept = entries.filter(([, id]) => panes.has(id))
    const first = kept[0]?.[0]
    if (!first) {
      continue
    }
    if (kept.length === entries.length) {
      tabs.push(tab)
      continue
    }
    const removed = new Map(
      entries.filter(([, id]) => !panes.has(id)).map(([leaf]) => [leaf, first] as const)
    )
    const root = pruneLeaves(tab.root, removed, new Set())
    if (root) {
      tabs.push({ ...tab, root, ptys: Object.fromEntries(kept) })
    }
  }
  return { ...view, tabs }
}

export function allowsPane(
  panes: ReturnType<typeof projectPanes>,
  id: string,
  runtime: Pick<OrcaRuntimeService, 'resolveTerminalPane'>
) {
  const pane = panes.get(id)
  if (!pane) {
    return false
  }
  try {
    const live = runtime.resolveTerminalPane(pane.key, pane.worktree)
    return live.connected === true && live.ptyId === id && live.worktreeId === pane.worktree
  } catch {
    return false
  }
}
