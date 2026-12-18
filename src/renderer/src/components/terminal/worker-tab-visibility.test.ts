// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { createTestStore, seedStore } from '@/store/testing/app-store-test-fixture'
import { makeTab } from '@/store/terminals/terminal-tab.test-fixture'
import { createGlobalSettingsFixture } from '../../../../shared/global-settings-test-fixture'
import { makePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { isWorkerTabHidden, revealWorkerTab } from './worker-tab-visibility'

describe('worker terminal visibility', () => {
  it('starts hidden, opens on demand and closes even with a worker title', () => {
    const store = createTestStore()
    seedStore(store, {
      tabsByWorktree: {
        project: [
          makeTab({ id: 'parent', worktreeId: 'project' }),
          makeTab({
            id: 'worker',
            worktreeId: 'project',
            customTitle: 'worker-task_123',
            ptyId: 'live-worker-pty'
          })
        ]
      },
      ptyIdsByTabId: { worker: ['live-worker-pty'] }
    })
    expect(isWorkerTabHidden(store.getState(), 'project', 'worker')).toBe(true)
    revealWorkerTab('worker')
    expect(isWorkerTabHidden(store.getState(), 'project', 'worker')).toBe(false)
    store.getState().closeTab('worker')
    expect(store.getState().tabsByWorktree.project?.map((tab) => tab.id)).toEqual(['parent'])
  })

  it.each(['completed', 'failed', 'circuit_broken'] as const)(
    'retires %s and exited workers',
    (dispatchStatus) => {
      const store = createTestStore()
      const paneKey = makePaneKey('settled', '11111111-1111-4111-8111-111111111111')
      seedStore(store, {
        tabsByWorktree: {
          project: [
            makeTab({ id: 'settled', worktreeId: 'project', ptyId: 'still-running' }),
            makeTab({
              id: 'exited',
              worktreeId: 'project',
              ptyId: 'old',
              customTitle: 'worker-task_exited'
            })
          ]
        },
        ptyIdsByTabId: { settled: ['still-running'] },
        runtimeAgentOrchestrationByPaneKey: {
          [paneKey]: { dispatchId: 'dispatch-settled', dispatchStatus }
        }
      })
      store.getState().closeTab('settled')
      expect(store.getState().tabsByWorktree.project?.map((tab) => tab.id)).toEqual(['exited'])
      store.getState().closeTab('exited')
      expect(store.getState().tabsByWorktree.project ?? []).toEqual([])
    }
  )

  it('keeps shown mode available and leaves ordinary terminals alone', () => {
    const store = createTestStore()
    seedStore(store, {
      tabsByWorktree: {
        project: [
          makeTab({ id: 'ordinary', worktreeId: 'project' }),
          makeTab({ id: 'shown', worktreeId: 'project', customTitle: 'worker-task_456' })
        ]
      }
    })
    expect(isWorkerTabHidden(store.getState(), 'project', 'ordinary')).toBe(false)
    store.setState({ settings: createGlobalSettingsFixture({ workerTabsShown: true }) })
    expect(isWorkerTabHidden(store.getState(), 'project', 'shown')).toBe(false)
  })
})
