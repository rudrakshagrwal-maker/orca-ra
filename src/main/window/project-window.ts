// RA: keep the desktop's singleton renderer, daemon attachment and session writer intact.
import {
  app,
  BrowserWindow,
  clipboard,
  ipcMain,
  Menu,
  screen,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type WebContents
} from 'electron'
import { join } from 'node:path'
import { CLIPBOARD_TEXT_READ_MAX_BYTES } from '../../shared/clipboard-text'
import { publishClipboardText } from './clipboard-text-publisher'
import type { ProjectView } from '../../shared/project-window'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { getDaemonProvider } from '../daemon/providers/lifecycle/daemon-provider-state'
import { localProvider, resolvePtyExecutionHost } from '../ipc/pty/provider/registry'
import { isTrustedUIRenderer } from '../ipc/ui'
import { isBackgroundLaunch } from './foreground-activation-policy'
import {
  acceptsProjectInput,
  allowsPane,
  liveProjectView,
  projectPanes,
  setProjectControl,
  watchProjectWindow
} from './project-window-control'

type Sender = IpcMainEvent | IpcMainInvokeEvent
type Project = {
  win: BrowserWindow
  owner: WebContents
  view: ProjectView
  panes: ReturnType<typeof projectPanes>
  ready: boolean
  active: string | null
}
let child: Project | undefined

function top(event: Sender, contents: WebContents) {
  return (
    event.sender === contents &&
    !contents.isDestroyed() &&
    !!event.senderFrame &&
    event.senderFrame === contents.mainFrame
  )
}
function allowed(runtime: OrcaRuntimeService, panes: Project['panes'], id: string) {
  return (
    resolvePtyExecutionHost(id) === LOCAL_EXECUTION_HOST_ID &&
    localProvider.canProvideAuthoritativeBufferSnapshot?.(id) === true &&
    getDaemonProvider() === localProvider &&
    allowsPane(panes, id, runtime)
  )
}
export function isProjectPreview(event: Sender, id: string, runtime: OrcaRuntimeService) {
  if (!child || !top(event, child.win.webContents) || !child.panes.has(id)) {
    return false
  }
  if (allowed(runtime, child.panes, id)) {
    return true
  }
  // RA: a shell can exit before the desktop sends its next layout.
  const current = child
  if (![...current.panes.keys()].some((key) => allowed(runtime, current.panes, key))) {
    current.win.destroy()
  }
  return false
}

export function projectInputAllowed(event: Sender, id: string) {
  return (
    !!child &&
    top(event, child.win.webContents) &&
    acceptsProjectInput(id, child.active, child.win.isFocused())
  )
}

export function registerProjectWindow(
  runtime: OrcaRuntimeService,
  releasePreview: (contentsId: number, ptyId: string) => void
) {
  function validate(view: ProjectView) {
    const panes = projectPanes(view)
    if (!panes.size || ![...panes.keys()].every((id) => allowed(runtime, panes, id))) {
      throw new Error('Project terminals unavailable')
    }
    return panes
  }
  // RA: revoke only stale grants and their streams and size claims.
  function update(current: Project, view: ProjectView) {
    const panes = projectPanes(view)
    for (const id of panes.keys()) {
      if (!allowed(runtime, panes, id)) {
        panes.delete(id)
      }
    }
    if (!panes.size) {
      current.win.destroy()
      return
    }
    const next = liveProjectView(view, panes)
    for (const id of current.panes.keys()) {
      if (!panes.has(id)) {
        releasePreview(current.win.webContents.id, id)
      }
    }
    current.panes = panes
    if (current.ready) {
      setProjectControl(panes.keys())
    }
    current.view = next
    current.win.webContents.send('project:view', next)
  }
  // RA: keep clipboard permissions off for the session. Only the focused viewer can use text.
  function focusedViewer(event: Sender) {
    return child?.ready && top(event, child.win.webContents) && child.win.isFocused()
  }
  ipcMain.handle('project:readClipboardText', (event, maxBytes: number) => {
    if (!focusedViewer(event) || !Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
      return ''
    }
    const text = clipboard.readText()
    return Buffer.byteLength(text) <= Math.min(maxBytes, CLIPBOARD_TEXT_READ_MAX_BYTES) ? text : ''
  })
  ipcMain.handle('project:writeClipboardText', (event, text: unknown) => {
    return focusedViewer(event) && typeof text === 'string' ? publishClipboardText(text) : undefined
  })
  // RA: use the native menu so unavailable projects can explain why without taking focus.
  ipcMain.handle('project:menu', (event, view: ProjectView | string) => {
    if (!top(event, event.sender) || !isTrustedUIRenderer(event.sender) || isBackgroundLaunch()) {
      return null
    }
    const owner = BrowserWindow.fromWebContents(event.sender)
    if (!owner) {
      return null
    }
    let reason = ''
    if (typeof view === 'string') {
      reason = view
    } else if (child && child.view.id !== view.id) {
      reason = 'Bring the other project back first'
    } else {
      try {
        validate(view)
      } catch {
        reason = 'All panes need a live local daemon'
      }
    }
    return new Promise((resolve) => {
      const menu = Menu.buildFromTemplate([
        {
          label: reason ? `Open in new window (${reason})` : 'Open in new window',
          enabled: !reason,
          click: () => resolve('open')
        },
        { label: 'Project settings', click: () => resolve('settings') }
      ])
      // RA: Windows can dismiss the popup before delivering the item click.
      menu.popup({ window: owner, callback: () => setTimeout(() => resolve(null), 100) })
    })
  })
  ipcMain.handle('project:open', async (event, view: ProjectView, drag: boolean) => {
    if (!top(event, event.sender) || !isTrustedUIRenderer(event.sender) || isBackgroundLaunch()) {
      return false
    }
    if (child) {
      if (child.view.id !== view.id) {
        return false
      }
      if (child.win.isMinimized()) {
        child.win.restore()
      }
      if (child.ready) {
        child.win.focus()
      }
      return true
    }
    let created: Project | undefined
    try {
      const panes = validate(view)
      const cursor = screen.getCursorScreenPoint()
      const area = screen.getDisplayNearestPoint(cursor).workArea
      const width = Math.min(960, area.width)
      const height = Math.min(700, area.height)
      const x = Math.max(
        area.x,
        Math.min(cursor.x - Math.floor(width / 2), area.x + area.width - width)
      )
      const y = Math.max(area.y, Math.min(cursor.y - 24, area.y + area.height - height))
      const win = new BrowserWindow({
        show: false,
        width,
        height,
        ...(drag ? { x, y } : {}),
        title: view.name,
        autoHideMenuBar: true,
        webPreferences: {
          preload: join(__dirname, 'project-window-preload.js'),
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false
        }
      })
      const current: Project = { win, view, owner: event.sender, panes, ready: false, active: null }
      const viewerId = win.webContents.id
      child = created = current
      watchProjectWindow(
        win,
        current.owner,
        () => current.ready,
        () => {
          if (child !== current) {
            return
          }
          setProjectControl([])
          child = undefined
          for (const id of current.panes.keys()) {
            releasePreview(viewerId, id)
          }
          if (!current.owner.isDestroyed() && !current.owner.isCrashed()) {
            current.owner.send('project:changed', null)
          }
        }
      )
      win.setMenu(null)
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      win.webContents.on('will-navigate', (e) => e.preventDefault())
      const url = process.env.ELECTRON_RENDERER_URL
      await (!app.isPackaged && url
        ? win.loadURL(new URL('project-window.html', url).href)
        : win.loadFile(join(__dirname, '../renderer/project-window.html')))
      if (child !== current) {
        return false
      }
      update(current, current.view)
      return child === current
    } catch {
      if (created && child === created) {
        created.win.destroy()
      }
      return false
    }
  })
  ipcMain.on('project:update', (event, view: ProjectView | null) => {
    if (!child || !top(event, child.owner)) {
      return
    }
    const current = child
    try {
      if (!view || view.id !== current.view.id) {
        return current.win.destroy()
      }
      update(current, view)
    } catch {
      current.win.destroy()
    }
  })
  ipcMain.on('project:active', (event, id: unknown) => {
    if (child && typeof id === 'string' && isProjectPreview(event, id, runtime)) {
      child.active = id
    }
  })
  ipcMain.on('project:ready', (event) => {
    if (!child || child.ready || !top(event, child.win.webContents)) {
      return
    }
    const current = child
    try {
      if (current.owner.isDestroyed() || !isTrustedUIRenderer(current.owner)) {
        return current.win.destroy()
      }
      current.ready = true
      setProjectControl(current.panes.keys())
      current.owner.send('project:changed', current.view.id)
      current.win.show()
    } catch {
      current.win.destroy()
    }
  })
  ipcMain.on('project:focus', (event, id?: string) => {
    if (!child?.ready || !top(event, child.owner)) {
      return
    }
    if (id && child.panes.has(id)) {
      child.win.webContents.send('project:select', id)
    }
    // RA: an agent opening a tab must not pull this window over the app he is typing in.
    if (!BrowserWindow.fromWebContents(child.owner)?.isFocused()) {
      return
    }
    if (child.win.isMinimized()) {
      child.win.restore()
    }
    child.win.focus()
  })
  ipcMain.on('project:close', (event) => {
    if (child && top(event, child.win.webContents)) {
      child.win.destroy()
    }
  })
}
