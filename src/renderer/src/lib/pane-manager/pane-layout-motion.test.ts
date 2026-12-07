// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { PaneManager } from './pane-manager'

vi.mock('./pane-lifecycle', async (importOriginal) => {
  const actual: object = await importOriginal()
  return { ...actual, openTerminal: vi.fn() }
})

it('publishes the split and close immediately while fitting the surviving terminal after motion', async () => {
  const root = document.createElement('div')
  document.body.append(root)
  const divPrototype: HTMLDivElement = Object.getPrototypeOf(root)
  let animation = Promise.withResolvers<Animation>()
  vi.spyOn(divPrototype, 'animate').mockImplementation(
    () =>
      ({
        finished: animation.promise,
        cancel: () => {}
      }) as Animation
  )
  vi.spyOn(divPrototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const second = this.parentElement?.firstElementChild !== this
    if (this.classList.contains('pane-divider')) {
      return new DOMRect(400, 0, 4, 400)
    }
    if (this.parentElement?.classList.contains('pane-split')) {
      return new DOMRect(second ? 404 : 0, 0, 400, 400)
    }
    return new DOMRect(0, 0, 804, 400)
  })
  const manager = new PaneManager(root, { linkOpenHint: () => '' })

  try {
    const first = manager.createInitialPane({ focus: false })
    first.terminal.resize(80, 24)
    const grid = () => ({ cols: first.container.parentElement === root ? 80 : 40, rows: 24 })
    vi.spyOn(first.fitAddon, 'proposeDimensions').mockImplementation(grid)
    vi.spyOn(first.fitAddon, 'fit').mockImplementation(() => {
      const { cols, rows } = grid()
      first.terminal.resize(cols, rows)
    })

    const second = manager.splitPane(first.id, 'vertical')!
    expect(manager.getActivePane()?.id).toBe(second.id)
    manager.fitAllPanes()
    expect(first.terminal.cols).toBe(80)
    animation.resolve({} as Animation)
    await animation.promise
    await Promise.resolve()
    expect(first.terminal.cols).toBe(40)

    animation = Promise.withResolvers<Animation>()
    manager.closePane(second.id)
    expect(manager.getPanes().map((pane) => pane.id)).toEqual([first.id])
    expect(root.firstElementChild).toBe(first.container)
    expect(first.terminal.cols).toBe(40)
    animation.resolve({} as Animation)
    await animation.promise
    await Promise.resolve()
    expect(first.terminal.cols).toBe(80)
    expect(second.container.isConnected).toBe(false)
  } finally {
    manager.destroy()
    root.remove()
    vi.restoreAllMocks()
  }
})
