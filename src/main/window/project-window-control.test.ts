// RA: moving input cannot block automation, steal other projects or deliver a duplicate.
import { it, expect } from 'vitest'
import { setProjectControl, projectControls, acceptsProjectInput } from './project-window-control'
it('only the focused leaf takes typing while replies and orchestration stay live', () => {
  setProjectControl(['a', 'b'])
  try {
    expect(acceptsProjectInput('a', 'a', true)).toBe(true)
    expect(acceptsProjectInput('b', 'a', true)).toBe(false)
    expect(acceptsProjectInput('a', 'a', false)).toBe(false)
    expect(projectControls('a', 'driving')).toBe(true)
    expect(projectControls('a', 'query-reply')).toBe(false)
    expect(projectControls('a', 'orchestration')).toBe(false)
    expect(projectControls('other')).toBe(false)
  } finally {
    setProjectControl([])
  }
  expect(acceptsProjectInput('a', 'a', true)).toBe(false)
})
