import { ipcRenderer } from 'electron'
import type { RaRoutinesApi } from '../../shared/ra-routines'

export const raRoutinesApi: RaRoutinesApi = {
  list: () => ipcRenderer.invoke('raRoutines:list'),
  setEnabled: (name, enabled) => ipcRenderer.invoke('raRoutines:setEnabled', { name, enabled })
}
