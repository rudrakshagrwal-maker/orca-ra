import { expect, it, vi } from 'vitest'
import { startRaTask, liveTaskId } from './ra-task-start'
import { launchInWorkspace } from '@/components/ra-new-agent/launch-in-workspace'
import type { OpenTask } from '../../../../shared/ra-tasks'

vi.mock('@/components/ra-new-agent/launch-in-workspace', () => ({ launchInWorkspace: vi.fn() }))
vi.mock('@/store', () => ({
  useAppStore: {
    getState: () => ({
      repos: [],
      projectGroups: [],
      folderWorkspaces: [{ id: 'farm', name: 'EcoValley', folderPath: 'C:/Projects/EcoValley' }]
    })
  }
}))

it('checks the current task before submitting the brief to the chosen project', async () => {
  const ready: OpenTask = {
    id: 'T201',
    company: 'EV',
    owner: 'codex',
    task: 'Inspect samples',
    state: 'todo',
    blocked_on: '',
    due: '',
    added: '2026-12-16',
    files: []
  }
  const run = vi.fn()
  const getSnapshot = vi
    .fn()
    .mockResolvedValueOnce({ open: [{ ...ready, state: 'blocked', blocked_on: 'RA' }] })
    .mockResolvedValue({ open: [ready] })
  vi.stubGlobal('window', { api: { raTasks: { run, getSnapshot } }, dispatchEvent: vi.fn() })
  try {
    await expect(startRaTask(ready, 'agy')).rejects.toThrow('Task changed')
    expect(run).not.toHaveBeenCalled()
    expect(launchInWorkspace).not.toHaveBeenCalled()
    await startRaTask(ready, 'agy')
    expect(run).toHaveBeenCalledWith({ command: 'start', id: 'T201' })
    expect(launchInWorkspace).toHaveBeenCalledWith(
      'folder:farm',
      'antigravity',
      'local',
      expect.objectContaining({ prompt: expect.stringContaining('RA Tasks T201\nInspect samples') })
    )
  } finally {
    vi.unstubAllGlobals()
  }
})

it('links only explicit task labels and briefs to live agents', () => {
  expect(liveTaskId('T104 Check backups')).toBe('T104')
  expect(liveTaskId(null, 'RA Tasks T104\r\nCheck backups')).toBe('T104')
  expect(liveTaskId(null, 'Depends on T104')).toBeUndefined()
})
