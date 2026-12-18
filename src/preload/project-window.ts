// RA: sandboxed preload must be self-contained. No shared require() chunks or general IPC.
import { contextBridge, ipcRenderer } from 'electron'
import { terminalPreviewApi as preview } from './api/terminal-preview-bridge'
import type { ProjectViewer } from './api-types'
import type { ProjectView } from '../shared/project-window'

const viewer: ProjectViewer = {
  preview,
  onView: (callback: (view: ProjectView) => void) => {
    ipcRenderer.on('project:view', (_, view: ProjectView) => callback(view))
  },
  onFocus: (callback: (ptyId: string) => void) => {
    ipcRenderer.on('project:select', (_, ptyId: string) => callback(ptyId))
  },
  active: (ptyId: string) => ipcRenderer.send('project:active', ptyId),
  ready: () => ipcRenderer.send('project:ready'),
  close: () => ipcRenderer.send('project:close')
}
// RA: clipboard denial or a native clipboard failure must not tear down the viewer.
contextBridge.exposeInMainWorld('api', {
  ui: {
    readClipboardText: ({ maxBytes }: { maxBytes: number }) =>
      ipcRenderer.invoke('project:readClipboardText', maxBytes).catch(() => ''),
    writeTerminalClipboardText: (text: string) =>
      ipcRenderer.invoke('project:writeClipboardText', text).catch(() => undefined)
  }
})
contextBridge.exposeInMainWorld('viewer', viewer)
