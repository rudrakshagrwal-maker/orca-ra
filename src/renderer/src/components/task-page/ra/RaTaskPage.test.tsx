// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { PlanTask, PlanIdea, PlansPage } from '../../../../../shared/ra-tasks'
import { RaTaskPage } from './RaTaskPage'

const mocks = vi.hoisted(() => ({
  run: vi.fn(),
  jump: vi.fn(),
  error: vi.fn(),
  toast:
    vi.fn<
      (
        message: string,
        options: { action?: { onClick: () => void }; onAutoClose: () => void }
      ) => void
    >()
}))
vi.mock('sonner', () => ({ toast: { success: mocks.toast, error: mocks.error, dismiss: vi.fn() } }))
vi.mock('@/components/ra-new-agent/ra-task-start', () => ({
  startRaTask: mocks.run,
  liveTaskId: () => 'T403'
}))
vi.mock('@/components/sidebar/ra-project-rows', () => ({
  selectLiveSidebarAgents: () => [
    { tab: { id: 'live', worktreeId: 'work' }, entry: {}, paneKey: 'pane' }
  ]
}))
vi.mock('@/components/sidebar/use-sidebar-agent-rows', () => ({ useSidebarAgentRows: () => [] }))
vi.mock('@/components/sidebar/workspace-card/activity/use-worktree-agent-activation', () => ({
  activateWorktreeAgentPane: mocks.jump
}))
vi.mock('@/components/ra-board/RaAgentMark', () => ({ RaAgentTile: () => null }))
vi.mock('@/components/ShortcutKeyCombo', () => ({ ShortcutKeyCombo: () => null }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})
function task(id: string, lane = 'today'): PlanTask {
  return {
    id,
    lane,
    task: `Check ${id}`,
    owner: 'codex',
    state: 'todo',
    tags: [],
    added: '2026-12-20',
    blocked_on: '',
    company: 'EV',
    due: '',
    due_soon: false,
    files: [],
    last_note: '',
    label: null
  }
}
function idea(id: string, lane = 'i-top'): PlanIdea {
  return {
    id,
    lane,
    title: `Idea ${id}`,
    company: 'EV',
    date: '2026-12-20',
    status: lane === 'i-park' ? 'parked' : 'open',
    quote: '',
    context: '',
    first_move: '',
    revisit: '',
    label: null
  }
}
function setup(tasks: PlanTask[] = [], ideas: PlanIdea[] = []) {
  const page: PlansPage = { tasks, ideas, completed: [] }
  const api = {
    getPage: vi.fn().mockResolvedValue(page),
    changePage: vi.fn().mockResolvedValue({ undo: 'receipt' }),
    onChanged: vi.fn((_callback: () => void) => vi.fn())
  }
  vi.stubGlobal('api', { raTasks: api })
  return { ...api, changed: () => act(() => api.onChanged.mock.calls[0][0]()) }
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

it('recovers from a failed page read without showing empty lanes', async () => {
  const api = setup([task('T101')])
  api.getPage.mockRejectedValueOnce(new Error('Python failed'))
  render(<RaTaskPage />)
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(screen.queryByRole('textbox')).toBeNull()
  click('Try again')
  expect(await screen.findByText('Check T101')).toBeTruthy()
})

it('renders only the selected fold, expands in eights and opens the Ctrl+K target', async () => {
  const tasks = Array.from({ length: 350 }, (_, n) => task(`T${n + 100}`, 'EV'))
  setup([...tasks, task('T900', 'soon'), task('T901', 'old'), task('T902', 'old')])
  render(<RaTaskPage initialId="T115" />)
  expect(await screen.findByText('Check T115')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Run' })).toBeTruthy()
  expect(screen.queryByText('Check T116')).toBeNull()
  click('Show 8 more')
  expect(screen.getByText('Check T123')).toBeTruthy()
  click(/Coming up/)
  expect(screen.queryByText('Check T100')).toBeNull()
  expect(screen.getByText('Check T900')).toBeTruthy()
  act(() => {
    window.dispatchEvent(new CustomEvent('ra:open-tasks', { detail: 'T902' }))
  })
  expect(await screen.findByText('Check T902')).toBeTruthy()
  expect(screen.queryByText('Check T901')).toBeNull()
  expect(screen.queryByText('Check T900')).toBeNull()
  expect(screen.getByRole('button', { name: 'Run' })).toBeTruthy()
})

it.each(['Tasks', 'Ideas'])('adds through %s and undoes by token', async (view) => {
  const api = setup()
  render(<RaTaskPage />)
  await screen.findByRole('textbox')
  click(view)
  const input = screen.getByRole('textbox')
  fireEvent.change(input, { target: { value: ' Sample lamp ' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() =>
    expect(api.changePage).toHaveBeenCalledWith({
      route: view === 'Ideas' ? 'seed/add' : 'task/quick',
      text: 'Sample lamp'
    })
  )
  await act(async () => mocks.toast.mock.calls[0][1].action!.onClick())
  expect(api.changePage).toHaveBeenLastCalledWith({ route: 'undo', token: 'receipt' })
})

it('retains a failed draft on retry and defers watched changes while typing, reading and undoing', async () => {
  const api = setup([task('T201')])
  const mounted = render(<RaTaskPage />)
  const input = await screen.findByRole('textbox')
  api.getPage.mockResolvedValue({ tasks: [task('T202')], ideas: [], completed: [] })
  fireEvent.change(input, { target: { value: 'Check stock' } })
  await api.changed()
  expect(screen.getByText('Check T201')).toBeTruthy()
  api.changePage.mockRejectedValueOnce(new Error('No file'))
  fireEvent.keyDown(input, { key: 'Enter' })
  await screen.findByText('Check T202')
  expect(mocks.error.mock.calls[0][0]).toBe('No file')
  const retry = screen.getByRole('textbox')
  expect(retry).toBe(input)
  expect((retry as HTMLInputElement).value).toBe('Check stock')
  fireEvent.keyDown(retry, { key: 'Enter' })
  await waitFor(() => expect(mocks.toast).toHaveBeenCalled())
  api.getPage.mockResolvedValue({ tasks: [task('T203')], ideas: [], completed: [] })
  await api.changed()
  expect(screen.getByText('Check T202')).toBeTruthy()
  click('Check T202')
  act(() => mocks.toast.mock.calls[0][1].onAutoClose())
  await api.changed()
  expect(screen.getByText('Check T202')).toBeTruthy()
  fireEvent.blur(retry)
  click('Check T202')
  expect(await screen.findByText('Check T203')).toBeTruthy()
  mounted.unmount()
  expect(api.onChanged.mock.results[0].value).toHaveBeenCalled()
})

it('keeps a tagged task out of Run and sends the displayed row when given away', async () => {
  const api = setup([{ ...task('T301'), owner: 'RA', tags: ['Gate'] }])
  render(<RaTaskPage />)
  await screen.findByText('Check T301')
  click('Check T301')
  expect(screen.queryByRole('button', { name: 'Run' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy()
  click('Give to an agent')
  expect(api.changePage).toHaveBeenCalledWith({
    route: 'page/agent',
    id: 'T301',
    review: ['Check T301', 'EcoValley', 'RA', 'todo', '', ['Gate'], '', '']
  })
  await waitFor(() => expect(mocks.toast).toHaveBeenCalled())
  expect(mocks.run).not.toHaveBeenCalled()
})

it.each(['today', 'run', 'old'])(
  'deletes only the selected %s task without offering Undo',
  async (lane) => {
    const selected: PlanTask = { ...task('T402', lane), state: lane === 'run' ? 'doing' : 'todo' }
    const other = task('T401')
    const api = setup([other, selected])
    render(<RaTaskPage initialId="T402" />)
    fireEvent.contextMenu(await screen.findByText('Check T402'))
    api.getPage.mockResolvedValue({ tasks: [other], ideas: [], completed: [] })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    expect(api.changePage).toHaveBeenCalledWith({
      route: 'task/drop',
      id: 'T402',
      review: ['Check T402', 'EcoValley', 'codex', selected.state, '', [], '', '']
    })
    await waitFor(() => expect(screen.queryByText('Check T402')).toBeNull())
    expect(screen.getByText('Check T401')).toBeTruthy()
    expect(mocks.toast).not.toHaveBeenCalled()
  }
)

it('jumps to a working agent without starting another', async () => {
  setup([{ ...task('T403', 'run'), state: 'doing' }])
  render(<RaTaskPage initialId="T403" />)
  await screen.findByText('Open agent')
  click('Open agent')
  expect(mocks.jump).toHaveBeenCalledWith('work', 'live', 'pane')
  expect(mocks.run).not.toHaveBeenCalled()
})

it.each([
  ['Tasks', 'ArrowRight', { route: 'page/keep', id: 'T401' }],
  ['Tasks', 'ArrowLeft', { route: 'page/drop', id: 'T401' }],
  ['Ideas', 'ArrowRight', { route: 'idea/label', id: 'i1', bucket: 'valuable' }],
  ['Ideas', 'ArrowLeft', { route: 'seed/kill', id: 'i1' }]
] as const)('reviews one item in %s with %s', async (view, key, expected) => {
  const api = setup(
    [task('T401', 'old'), task('T402', 'old')],
    [idea('i1', 'i-old'), idea('i2', 'i-old')]
  )
  render(<RaTaskPage />)
  await screen.findByRole('textbox')
  click(view)
  click(view === 'Tasks' ? /Old or messy/ : /Probably covered/)
  expect(screen.queryByText(view === 'Tasks' ? 'Check T402' : 'Idea i2')).toBeNull()
  fireEvent.keyDown(screen.getByRole('textbox'), { key })
  expect(api.changePage).not.toHaveBeenCalled()
  fireEvent.keyDown(window, { key })
  await waitFor(() =>
    expect(api.changePage).toHaveBeenCalledWith(
      view === 'Tasks'
        ? { ...expected, review: ['Check T401', 'EcoValley', 'codex', 'todo', '', [], '', ''] }
        : expected
    )
  )
})

it.each([
  ['Mark done', 'page/done', 'today'],
  ['Do today', 'page/today', 'mine'],
  ['Not today', 'page/later', 'today'],
  ['Drop', 'page/drop', 'today'],
  ['Approve', 'page/approve', 'mine'],
  ['Block', 'page/block', 'today'],
  ['Give to an agent', 'page/agent', 'mine'],
  ['Park', 'seed/park', 'i-top'],
  ['Make it a task', 'seed/make-task', 'i-top'],
  ['Kill', 'seed/kill', 'i-top'],
  ['Reopen', 'seed/reopen', 'i-park']
])('routes %s through the page and supports Undo', async (name, route, lane) => {
  const isIdea = lane.startsWith('i-')
  const id = isIdea ? 'a'.repeat(24) : 'T512'
  const row = { ...task(id, lane), due: '2026-12-21', notes: 'First\nSecond' }
  if (name === 'Approve') {
    row.tags = ['gate']
  }
  const api = setup(isIdea ? [] : [row], isIdea ? [idea(id, lane)] : [])
  render(<RaTaskPage />)
  await screen.findByRole('textbox')
  if (isIdea) {
    click('Ideas')
  }
  if (lane === 'mine') {
    click(/More for you/)
  }
  if (lane === 'i-park') {
    click(/Parked/)
  }
  click(isIdea ? /Idea a+/ : /Check T512/)
  click(name)
  if (name === 'Block') {
    const reason = screen.getByRole('textbox', { name: 'Reason to block' })
    fireEvent.change(reason, { target: { value: 'Waiting for the sample' } })
    fireEvent.keyDown(reason, { key: 'Enter' })
  }
  await waitFor(() => expect(mocks.toast).toHaveBeenCalled())
  expect(api.changePage).toHaveBeenCalledWith(
    expect.objectContaining(
      isIdea
        ? { route, id }
        : {
            route,
            id,
            review: [
              'Check T512',
              'EcoValley',
              'codex',
              'todo',
              '',
              name === 'Approve' ? ['gate'] : [],
              '2026-12-21',
              'First\nSecond'
            ]
          }
    )
  )
  await act(async () => mocks.toast.mock.calls[0][1].action!.onClick())
  expect(api.changePage).toHaveBeenLastCalledWith({ route: 'undo', token: 'receipt' })
  expect(mocks.run).not.toHaveBeenCalled()
})

it('keeps the page and reason when a save conflicts with an agent edit', async () => {
  const api = setup([task('T204')])
  const { container } = render(<RaTaskPage initialId="T204" />)
  await screen.findByText('Block')
  click('Block')
  const reason = screen.getByRole('textbox', { name: 'Reason to block' })
  fireEvent.change(reason, { target: { value: 'Need the sample' } })
  const pane = container.firstElementChild!
  pane.scrollTop = 135
  api.changePage.mockRejectedValueOnce(
    new Error("Error invoking remote method 'raTasks:changePage': Error: Task changed. Look again.")
  )
  api.getPage.mockResolvedValue({
    tasks: [{ ...task('T204', 'mine'), task: 'Check a new order' }],
    ideas: [],
    completed: []
  })
  fireEvent.keyDown(reason, { key: 'Enter' })
  await screen.findByText('Check a new order')
  expect(mocks.error.mock.calls[0][0]).toBe('Task changed. Look again.')
  expect(pane.scrollTop).toBe(135)
  expect((screen.getByRole('textbox', { name: 'Reason to block' }) as HTMLInputElement).value).toBe(
    'Need the sample'
  )
})

it.each(['click', 'Enter'])('ignores a second %s while saving', async (method) => {
  const api = setup([task('T222')])
  render(<RaTaskPage />)
  const input = await screen.findByRole('textbox')
  fireEvent.change(input, { target: { value: 'Check orders' } })
  for (let i = 0; i < 2; i++) {
    if (method === 'click') {
      click('Mark done')
    } else {
      fireEvent.keyDown(input, { key: 'Enter' })
    }
  }
  await waitFor(() => expect(mocks.toast).toHaveBeenCalled())
  expect(api.changePage).toHaveBeenCalledTimes(1)
})

it('does not apply the second click of a double click to the next review', async () => {
  const api = setup([task('T801', 'old'), task('T802', 'old')])
  render(<RaTaskPage />)
  await screen.findByRole('textbox')
  click(/Old or messy/)
  api.getPage.mockResolvedValue({ tasks: [task('T802', 'old')], ideas: [], completed: [] })
  fireEvent.click(screen.getByRole('button', { name: /Keep/ }), { detail: 1 })
  await screen.findByText('Check T802')
  fireEvent.click(screen.getByRole('button', { name: /Keep/ }), { detail: 2 })
  expect(api.changePage).toHaveBeenCalledTimes(1)
})

it('keeps the page and a failed draft if the refresh also fails', async () => {
  const api = setup([task('T700')])
  render(<RaTaskPage />)
  const input = await screen.findByRole('textbox')
  api.changePage.mockRejectedValueOnce(new Error('This task changed. Look again.'))
  api.getPage.mockRejectedValueOnce(new Error('Refresh failed'))
  fireEvent.change(input, { target: { value: 'Fix the order' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() =>
    expect(mocks.error.mock.calls.map((c) => c[0])).toEqual([
      'This task changed. Look again.',
      'Refresh failed'
    ])
  )
  expect(screen.getByRole('textbox')).toBe(input)
  expect(screen.getByText('Check T700')).toBeTruthy()
  expect((input as HTMLInputElement).value).toBe('Fix the order')
})
