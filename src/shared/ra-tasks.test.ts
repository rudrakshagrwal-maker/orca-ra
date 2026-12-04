import { expect, it } from 'vitest'
import { isWaitingOnRa } from './ra-tasks'

it('shows only blocked tasks explicitly waiting on RA', () => {
  const tasks = [
    { id: 'T001', state: 'blocked', blocked_on: 'RA' },
    { id: 'T002', state: 'blocked', blocked_on: ' RA: approve images ' },
    { id: 'T003', state: 'doing', blocked_on: 'RA' },
    { id: 'T004', state: 'todo', blocked_on: 'RA' },
    { id: 'T005', state: 'blocked', blocked_on: 'Amazon case' },
    { id: 'T006', state: 'blocked', blocked_on: '' },
    { id: 'T007', state: 'blocked', blocked_on: 'rate limit' }
  ] as const
  expect(tasks.filter(isWaitingOnRa).map((task) => task.id)).toEqual(['T001', 'T002'])
})
