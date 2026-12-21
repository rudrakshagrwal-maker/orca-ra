import { expect, it } from 'vitest'
import { canRunTask, type PlanTask } from '../../../../../shared/ra-tasks'
import { groupPage } from './ra-task-list'

it('keeps Python order even if tasks arrive with other lanes between them', () => {
  const tasks = [
    { id: 'T102', lane: 'today' },
    { id: 'T103', lane: 'old' },
    { id: 'T101', lane: 'today' }
  ] as PlanTask[]
  const lanes = groupPage({ tasks, ideas: [], completed: [] })
  expect(lanes.get('today')?.map((row) => row.id)).toEqual(['T102', 'T101'])
  expect(lanes.get('old')?.map((row) => row.id)).toEqual(['T103'])
})

it('excludes a tag-only gate from the same Run predicate used by Ctrl+K', () => {
  const task = { owner: 'codex', state: 'todo', blocked_on: '', tags: ['Gate'] } as PlanTask
  expect(canRunTask(task)).toBe(false)
  expect(canRunTask({ ...task, tags: [] })).toBe(true)
})
