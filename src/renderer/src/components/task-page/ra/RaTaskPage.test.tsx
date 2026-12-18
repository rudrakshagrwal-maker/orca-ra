// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { RaTaskPage } from './RaTaskPage'

vi.mock('./use-ra-task-data', async () => ({
  useLiveTaskAgents: () => new Map(),
  useRaTaskData: (await import('@/hooks/use-ra-task-data')).useRaTaskData
}))
vi.mock('@/components/ra-new-agent/ra-task-start', () => ({ startRaTask: vi.fn() }))
vi.mock('@/components/ra-board/RaAgentMark', () => ({ RaAgentTile: () => null }))
vi.mock('@/components/ShortcutKeyCombo', () => ({ ShortcutKeyCombo: () => null }))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
function setup() {
  const api = {
    getSnapshot: vi.fn().mockResolvedValue({ open: [], completed: [] }),
    getIdeas: vi.fn().mockResolvedValue([]),
    onChanged: vi.fn((_callback: () => void) => vi.fn()),
    run: vi.fn().mockResolvedValue(undefined),
    changeIdea: vi.fn().mockResolvedValue(undefined)
  }
  vi.stubGlobal('api', { raTasks: api })
  return api
}

it.each(['getSnapshot', 'getIdeas'] as const)(
  'shows a failed %s read with a retry instead of empty sections',
  async (key) => {
    const api = setup()
    api[key].mockRejectedValueOnce(new Error('Permission denied'))
    render(<RaTaskPage />)
    expect((await screen.findByRole('alert')).textContent).toContain('Permission denied')
    expect(screen.queryByRole('textbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('textbox')).toBeTruthy()
  }
)

it('uses the same project for Enter and Shift Enter without starting anything', async () => {
  const api = setup()
  render(<RaTaskPage />)
  const input = await screen.findByRole('textbox')
  fireEvent.click(screen.getByRole('button', { name: /EcoValley/ }))
  fireEvent.change(input, { target: { value: 'Try a  new lamp' } })
  fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
  await waitFor(() =>
    expect(api.changeIdea).toHaveBeenCalledWith({
      command: 'add',
      project: 'EcoValley',
      text: 'Try a  new lamp'
    })
  )
  expect(api.run).not.toHaveBeenCalled()
  fireEvent.change(input, { target: { value: 'Check the samples' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() =>
    expect(api.run).toHaveBeenCalledWith({
      command: 'add',
      project: 'EcoValley',
      task: 'Check the samples'
    })
  )
})

it('only shows Run for a ready task, and unblocks an answer without launching', async () => {
  const api = setup()
  const blocked = {
    id: 'T234',
    company: 'EV',
    owner: 'claude',
    task: 'Review the labels',
    state: 'blocked',
    blocked_on: 'RA picks the colour',
    added: '2026-12-12',
    due: '',
    files: []
  }
  api.getSnapshot.mockResolvedValue({ open: [blocked], completed: [] })
  render(<RaTaskPage />)
  fireEvent.click(await screen.findByRole('button', { name: 'Answer' }))
  expect(screen.queryByRole('button', { name: 'Run' })).toBeNull()
  const reply = screen.getByPlaceholderText('Your answer')
  fireEvent.change(reply, { target: { value: 'Use green' } })
  fireEvent.keyDown(reply, { key: 'Enter' })
  expect(api.run).toHaveBeenCalledWith({
    command: 'unblock',
    id: 'T234',
    expect: ['Review the labels', 'EcoValley', 'claude', 'blocked', 'RA picks the colour'],
    answer: 'Use green'
  })
})

it('caps ideas in both views, refreshes on change and releases the subscription on close', async () => {
  const api = setup()
  const ideas = Array.from({ length: 10 }, (_, i) => ({
    id: String(i),
    date: '2026-12-16',
    title: `Sample ${i}`,
    company: 'EV',
    status: 'open',
    first_move: '',
    quote: '',
    context: '',
    label: null
  }))
  api.getIdeas.mockResolvedValue(ideas)
  const page = render(<RaTaskPage />)
  expect(await screen.findByText('Sample 7')).toBeTruthy()
  expect(screen.queryByText('Sample 8')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Board' }))
  expect(screen.queryByText('Sample 8')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
  expect(screen.getByText('Sample 9')).toBeTruthy()
  api.getIdeas.mockResolvedValue([{ ...ideas[0], title: 'Changed in the vault' }])
  await act(async () => api.onChanged.mock.calls[0][0]())
  expect(await screen.findByText('Changed in the vault')).toBeTruthy()
  expect(screen.queryByText('Sample 9')).toBeNull()
  page.unmount()
  expect(api.onChanged.mock.results[0].value).toHaveBeenCalled()
})
