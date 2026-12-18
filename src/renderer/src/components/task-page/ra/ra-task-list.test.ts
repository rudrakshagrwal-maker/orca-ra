import { expect, it } from 'vitest'
import type { OpenTask, Idea } from '../../../../../shared/ra-tasks'
import { taskGroups } from './ra-task-list'

it('separates gates, parked work and personal tasks from ready tasks across projects', () => {
  const ready: OpenTask = {
    id: 'T101',
    company: 'SETUP',
    project: 'Orca',
    task: 'Check backups',
    owner: 'codex',
    state: 'todo',
    blocked_on: '',
    due: '',
    added: '2026-12-16',
    files: []
  }
  const blocked: OpenTask = { ...ready, state: 'blocked', blocked_on: 'RA go for this post' }
  const idea: Idea = {
    id: 'seed',
    company: 'SETUP',
    title: 'Test',
    date: '2026-12-10',
    status: 'open',
    quote: 'Test',
    first_move: 'Try',
    context: '',
    label: null
  }
  const snapshot = {
    open: [
      ready,
      { ...blocked, id: 'T102' },
      { ...blocked, id: 'T103', blocked_on: 'RA 11 Dec: parked for now' },
      { ...ready, id: 'T104', state: 'doing' as const },
      { ...ready, id: 'T105', owner: 'RA' as const },
      { ...blocked, id: 'T106', blocked_on: 'RA picks a supplier' },
      { ...blocked, id: 'T107', blocked_on: 'RA signs in' },
      { ...blocked, id: 'T108', blocked_on: 'You said not now' },
      { ...ready, id: 'T109', company: 'EV' as const, project: 'EcoValley factory' }
    ],
    completed: [
      {
        id: 'T099',
        company: 'SETUP' as const,
        task: 'Verify',
        owner: 'agy' as const,
        completedAt: '12:00'
      }
    ]
  }
  const groups = taskGroups(snapshot, [idea, { ...idea, id: 'other', company: 'EV' }], 'Tools')
  expect(groups.map((g) => [g.heading, g.rows.map((r) => r.id)])).toEqual([
    ['Needs you', ['T106', 'T102', 'T107', 'T105']],
    ['Working', ['T104']],
    ['Ready', ['T101']],
    ['Ideas', ['seed']],
    ['Waiting', ['T108', 'T103']],
    ['Done today', ['T099']]
  ])
  expect(groups[0].rows.map((row) => row.reason)).toEqual([
    'Pick a supplier',
    'Needs your go for this post',
    'Sign in',
    'Only you can do this'
  ])
  expect(
    groups.flatMap((g) =>
      g.rows.flatMap((r) => ('runnable' in r && r.runnable ? [r.runnable.id] : []))
    )
  ).toEqual(['T101'])
})
