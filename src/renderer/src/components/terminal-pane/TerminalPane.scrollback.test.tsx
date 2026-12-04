// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { TerminalLayoutSnapshot } from '../../../../shared/workspace-layout/terminal-tab-types'
import { applyTerminalScrollbackRefs } from './snapshots/terminal-scrollback-ref-hydration'
import TerminalPane from './TerminalPane'

const { layout, loaded } = vi.hoisted(() => ({
  loaded: { buffers: undefined as ReadonlyMap<string, string> | undefined },
  layout: {
    root: null,
    activeLeafId: 'disk-leaf',
    expandedLeafId: null,
    scrollbackRefsByLeafId: { 'disk-leaf': 'saved', 'inline-leaf': 'obsolete', 'lost-leaf': 'lost' },
    buffersByLeafId: { 'inline-leaf': 'inline history' }
  } satisfies TerminalLayoutSnapshot
}))

vi.mock('@/store/index', () => ({
  useAppStore: { getState: () => ({ terminalLayoutsByTabId: { tab: layout } }) }
}))
vi.mock('../terminal/use-worker-tab-visibility', () => ({ useWorkerTabHidden: () => false }))
vi.mock('./snapshots/use-host-terminal-scrollback-hold', () => ({
  useHostTerminalScrollbackHold: () => false
}))
vi.mock('./mounting/TerminalRestoringPlaceholder', () => ({
  TerminalRestoringPlaceholder: () => <div role="status">Restoring terminal</div>
}))
vi.mock('./controller/use-terminal-pane-controller', async () => {
  const { useState } = await import('react')
  return {
    useTerminalPaneController: (_props: unknown, buffers: ReadonlyMap<string, string> | undefined) =>
      useState(() => {
        loaded.buffers = buffers
        return applyTerminalScrollbackRefs(layout, buffers).buffersByLeafId
      })[0]
  }
})
vi.mock('./controller/TerminalPaneSurface', () => ({
  TerminalPaneSurface: ({ controller }: { controller: Record<string, string> }) => (
    <pre>{Object.values(controller).join('\n')}</pre>
  )
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('mounts with disk and inline history after saved reads settle, despite a missing snapshot', async () => {
  const snapshot = Promise.withResolvers<string>()
  vi.stubGlobal('api', {
    session: {
      readTerminalScrollback: ({ ref }: { ref: string }) =>
        ref === 'saved' ? snapshot.promise : Promise.reject(new Error('missing snapshot'))
    }
  })
  render(
    <TerminalPane
      tabId="tab"
      worktreeId="workspace"
      isActive
      onPtyExit={() => {}}
      onCloseTab={() => {}}
    />
  )
  expect(screen.getByRole('status')).toBeTruthy()
  expect(screen.queryByText('inline history')).toBeNull()

  await act(async () => snapshot.resolve('disk history'))
  expect(screen.queryByRole('status')).toBeNull()
  expect(screen.getByText('inline history disk history')).toBeTruthy()
  expect(loaded.buffers?.get('saved')).toBe('disk history')
})
