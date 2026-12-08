import { describe, expect, it } from 'vitest'
import type { OpenTask } from '../../../shared/ra-tasks'
import { selectStartupTaskAgents } from './select-startup-task-agents'

const projects = [
  { id: 'workspace', path: 'C:\\Workspace' },
  { id: 'site', path: 'C:\\Workspace\\Site' },
  { id: 'site-redesign', path: 'D:\\Worktrees\\Site Redesign' }
]

function task(id: string, overrides: Partial<OpenTask> = {}): OpenTask {
  return {
    id,
    owner: 'codex',
    company: 'SIDE',
    task: 'Fix search',
    state: 'todo',
    files: ['c:/workspace/site/source.ts'],
    blocked_on: '',
    due: '',
    added: '2026-12-08',
    ...overrides
  }
}

describe('selectStartupTaskAgents', () => {
  it('uses the most specific claimed project and preserves the task order and agent kind', () => {
    expect(
      selectStartupTaskAgents(
        [
          task('T001'),
          task('T002', {
            owner: 'claude',
            state: 'doing',
            files: ['D:/Worktrees/Site Redesign/app.ts']
          }),
          task('T003', { files: ['C:/Workspace/site-tool/config.ts'] })
        ],
        projects,
        [],
        3
      )
    ).toEqual([
      { id: 'T001', agent: 'codex', text: 'Fix search', worktreeId: 'site' },
      { id: 'T002', agent: 'claude', text: 'Fix search', worktreeId: 'site-redesign' },
      { id: 'T003', agent: 'codex', text: 'Fix search', worktreeId: 'workspace' }
    ])
  })

  it('skips unsupported owners, blocked tasks, and missing or unmatched claims', () => {
    expect(
      selectStartupTaskAgents(
        [
          task('T001', { owner: 'RA' }),
          task('T002', { state: 'blocked' }),
          task('T003', { files: [] }),
          task('T004', { files: ['C:/Workspace-old/Site/source.ts'] }),
          task('T005', { owner: 'claude' })
        ],
        projects,
        [],
        2
      )
    ).toEqual([{ id: 'T005', agent: 'claude', text: 'Fix search', worktreeId: 'site' }])
  })

  it('skips exact task IDs already in running titles and respects the cap', () => {
    const tasks = [task('T001'), task('T002'), task('T003'), task('T004')]
    const titles = ['Claude working on T001', 'Codex T0020']
    expect(selectStartupTaskAgents(tasks, projects, titles, 2).map(({ id }) => id)).toEqual([
      'T002',
      'T003'
    ])
    expect(selectStartupTaskAgents(tasks, projects, titles, 0)).toEqual([])
  })
})
