import { ipcRenderer } from 'electron'
import type { RaTasksApi } from '../../shared/ra-tasks'

export const raTasksApi: RaTasksApi = {
  getSnapshot: () => ipcRenderer.invoke('raTasks:getSnapshot'),
  run: (action) => ipcRenderer.invoke('raTasks:run', action),
  onChanged: (callback) => {
    const listener = () => callback()
    ipcRenderer.on('raTasks:changed', listener)
    return () => ipcRenderer.removeListener('raTasks:changed', listener)
  }
}
