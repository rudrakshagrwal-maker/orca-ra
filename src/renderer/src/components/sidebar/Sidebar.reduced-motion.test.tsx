// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import Sidebar from './index'

const { state, listeners } = vi.hoisted(() => ({
  state: {
    sidebarOpen: true,
    sidebarWidth: 250,
    repos: [],
    activeModal: 'none',
    startupWorktreeRefreshCompleted: false
  },
  listeners: new Set<() => void>()
}))
vi.mock('@/store/index', async () => {
  const { useSyncExternalStore } = await import('react')
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  return {
    useAppStore: (select: (s: typeof state) => unknown) =>
      useSyncExternalStore(subscribe, () => select(state))
  }
})
vi.mock('@/components/ui/tooltip', () => ({
  TooltipProvider: ({ children }: { children: React.ReactNode }) => children
}))
vi.mock('@/hooks/useSidebarResize', () => ({
  useSidebarResize: () => ({ containerRef: { current: null } })
}))
vi.mock('@/lib/keyboard/app-keyboard-router', () => ({
  addAppKeyListener: vi.fn(),
  removeAppKeyListener: vi.fn()
}))
vi.mock('@/lib/workspace/activation/worktree-activation', () => ({
  activateAndRevealWorkspace: vi.fn()
}))
vi.mock('@/app-shell/appearance/left-sidebar-appearance', () => ({
  resolveLeftSidebarStyleVariables: () => ({})
}))
vi.mock('./project-admission/drop/useSidebarProjectDrop', () => ({
  useSidebarProjectDrop: () => ({ dropOwnerRef: vi.fn(), affordance: { visible: false } })
}))
vi.mock('./ra-project-rows', () => ({ resolveRaProjectWorkspace: vi.fn() }))
vi.mock('./SidebarAgentSection', () => ({ default: () => <button type="button">Projects</button> }))
vi.mock('./SidebarViews', () => ({
  SidebarViews: ({ children }: { children: React.ReactNode }) => children
}))
vi.mock('./SidebarAgentUsage', () => ({ SidebarAgentUsage: () => null }))
vi.mock('./SidebarToolbar', () => ({ default: () => null }))
vi.mock('./WslMovedProjectsSection', () => ({ default: () => null }))
vi.mock('./SeveredTerminalDaemonBanner', () => ({ SeveredTerminalDaemonBanner: () => null }))
vi.mock('./StalledTerminalDaemonBanner', () => ({ StalledTerminalDaemonBanner: () => null }))
vi.mock('./LocalGitToolchainScanBanner', () => ({ LocalGitToolchainScanBanner: () => null }))
vi.mock('./StartupWorktreeRefreshStatus', () => ({ StartupWorktreeRefreshStatus: () => null }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('makes the collapsed sidebar inert when reduced motion prevents a transition event', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  render(<Sidebar />)
  const sidebar = screen.getByText('Projects').closest('aside')
  expect(sidebar?.inert).toBe(false)
  act(() => {
    state.sidebarOpen = false
    listeners.forEach((listener) => listener())
  })
  expect(sidebar?.inert).toBe(true)
})
