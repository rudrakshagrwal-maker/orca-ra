import { createContext } from 'react'
import { useAppStore } from '@/store'

export const WorkspaceTabCreateTarget = createContext<HTMLDivElement | null>(null)

export function toggleWorkspaceTabsLayout(): void {
  const state = useAppStore.getState()
  const workspaceTabsLayout = state.settings?.workspaceTabsLayout === 'above' ? 'left' : 'above'
  void state.updateSettings({ workspaceTabsLayout })
}

export function showWorkspaceTabsInSidebar(): void {
  const state = useAppStore.getState()
  state.setSidebarOpen(true)
  if (state.settings?.workspaceTabsLayout === 'above') {
    void state.updateSettings({ workspaceTabsLayout: 'left' })
  }
}
