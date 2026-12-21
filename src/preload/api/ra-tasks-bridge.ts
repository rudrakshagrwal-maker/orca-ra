import { ipcRenderer } from 'electron'
import type { RaTasksApi } from '../../shared/ra-tasks'

export const raTasksApi: RaTasksApi = {
  handoff: (id, enabled) => ipcRenderer.invoke('raTasks:handoff', id, enabled),
  getSnapshot: () => ipcRenderer.invoke('raTasks:getSnapshot'),
  getIdeas: () => ipcRenderer.invoke('raTasks:getIdeas'),
  getPage: () => ipcRenderer.invoke('raTasks:getPage'),
  changePage: (action) => ipcRenderer.invoke('raTasks:changePage', action),
  claimStartup: () => ipcRenderer.invoke('raTasks:claimStartup'),
  canStartAgent: () => ipcRenderer.invoke('raTasks:canStartAgent'),
  run: (action) => ipcRenderer.invoke('raTasks:run', action),
  onChanged: (callback) => {
    const listener = () => callback()
    ipcRenderer.on('raTasks:changed', listener)
    return () => {
      ipcRenderer.removeListener('raTasks:changed', listener)
      if (!ipcRenderer.listenerCount('raTasks:changed')) {
        void ipcRenderer.invoke('raTasks:stopWatching')
      }
    }
  }
}
