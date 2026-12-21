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
    for (const edit of [{ notes: 'Changed' }, { due: 'tomorrow' }, { tags: ['mine'] }]) {
      getSnapshot.mockResolvedValueOnce({ open: [{ ...ready, ...edit }] })
      await expect(startRaTask(ready, 'agy')).rejects.toThrow('changed')
    }
    await startRaTask(ready, 'agy')
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({ command: 'start', id: 'T201', agent: 'agy', approve: false })
    )
    expect(launchInWorkspace).toHaveBeenCalledWith(
      'folder:farm',
      'antigravity',
      'local',
      expect.objectContaining({ prompt: expect.stringContaining('RA Tasks T201\nInspect samples') })
    )
    const blocked: OpenTask = {
      ...ready,
      state: 'blocked',
      blocked_on: 'RA go on the green sample only'
    }
    await expect(startRaTask(blocked, 'codex')).rejects.toThrow('not ready')
    await expect(startRaTask(blocked, 'codex', true)).rejects.toThrow('Task changed')
    getSnapshot.mockResolvedValue({ open: [blocked] })
    await startRaTask(blocked, 'codex', true)
    expect(run).toHaveBeenLastCalledWith(
      expect.objectContaining({
        approve: true,
        expect: [
          'Inspect samples',
          'EcoValley',
          'codex',
          'blocked',
          'RA go on the green sample only',
          [],
          '',
          ''
        ]
      })
    )
    const brief = vi.mocked(launchInWorkspace).mock.calls.at(-1)?.[3]?.prompt
    expect(brief).toContain('T201 only. Original gate: RA go on the green sample only')
    expect(brief).toContain('Posting, spending, deploying and deleting still follow AGENTS.md.')
  } finally {
    vi.unstubAllGlobals()
  }
})

it('links only explicit task labels and briefs to live agents', () => {
  expect(liveTaskId('T104 Check backups')).toBe('T104')
  expect(liveTaskId(null, 'RA Tasks T104\r\nCheck backups')).toBe('T104')
  expect(liveTaskId(null, 'Depends on T104')).toBeUndefined()
})
