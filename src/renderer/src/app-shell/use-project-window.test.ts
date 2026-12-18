// RA: mixed projects stay docked even when search hides the non-terminal tab.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AppState } from '@/store/types'
import { projectView, releasedOutside } from './use-project-window'
vi.mock('@/store', () => ({ useAppStore: {} }))
beforeEach(() => {
  vi.stubGlobal('document', { documentElement: { classList: { contains: () => false } } })
})
afterEach(() => {
  vi.unstubAllGlobals()
})
function project() {
  return {
    repos: [{ id: 'a' }],
    folderWorkspaces: [],
    worktreesByRepo: { a: [{ id: 'one' }, { id: 'two' }] },
    tabsByWorktree: { one: [{ id: 'tab', title: 'Shell', worktreeId: 'one' }] },
    terminalLayoutsByTabId: {
      tab: {
        root: {
          type: 'split',
          direction: 'vertical',
          first: { type: 'leaf', leafId: 'left' },
          second: { type: 'leaf', leafId: 'right' }
        },
        ptyIdsByLeafId: { left: 'p1', right: 'p2' }
      }
    },
    ptyIdsByTabId: { tab: ['p1', 'p2'] },
    openFiles: [],
    browserTabsByWorktree: {},
    unifiedTabsByWorktree: {}
  }
}

it('detaches only beyond the frame and returns a mixed project on another worktree', () => {
  expect(releasedOutside(-3, 40, 800, 600)).toBe(false)
  expect(releasedOutside(-80, 40, 800, 600)).toBe(true)
  const state = {
    ...project(),
    unifiedTabsByWorktree: { two: [{ contentType: 'editor' }] }
  } as unknown as AppState
  expect(typeof projectView(state, 'a')).toBe('string')
  expect(typeof projectView(state, 'a', true)).toBe('string')
})

// RA: follow a second tab through launch, a split exit and the last shell exit.
it('keeps complete tabs while another starts and returns when the last tab ends', () => {
  const base = project()
  const state = {
    ...base,
    unifiedTabsByWorktree: { two: [{ contentType: 'terminal', entityId: 'new' }] },
    settings: { theme: 'dark', terminalFontFamily: 'Consolas', terminalFontSize: 17 }
  } as unknown as AppState
  const sync = () => projectView(state, 'a', true)
  expect(typeof projectView(state, 'a')).toBe('string')
  expect(sync()).toMatchObject({
    tabs: [{ id: 'tab', ptys: { left: 'p1', right: 'p2' } }],
    appearance: {
      theme: { foreground: expect.any(String) },
      fontFamily: expect.stringContaining('Consolas'),
      fontSize: 17
    }
  })
  state.tabsByWorktree.two = [{ ...state.tabsByWorktree.one![0]!, id: 'new', worktreeId: 'two' }]
  expect(sync()).toMatchObject({ tabs: [{ id: 'tab' }] })
  state.terminalLayoutsByTabId.new = {
    ...state.terminalLayoutsByTabId.tab!,
    root: { type: 'leaf', leafId: 'third' },
    ptyIdsByLeafId: { third: 'p3' }
  }
  expect(sync()).toMatchObject({ tabs: [{ id: 'tab' }] })
  state.ptyIdsByTabId.new = ['p3']
  expect(sync()).toMatchObject({ tabs: [{ id: 'tab' }, { id: 'new' }] })
  state.ptyIdsByTabId.tab = ['p1']
  expect(sync()).toMatchObject({ tabs: [{ id: 'new' }] })
  state.ptyIdsByTabId.new = []
  expect(typeof sync()).toBe('string')
})
