// RA: a lost renderer must never leave the project stranded or close its owner.
import { EventEmitter } from 'node:events'
import type { BrowserWindow, WebContents } from 'electron'
import { expect, it, vi } from 'vitest'
import { watchProjectWindow } from './project-window-control'

it('returns exactly once on a viewer crash and stops watching the original document', () => {
  const owner = new EventEmitter()
  const contents = new EventEmitter()
  const events = new EventEmitter()
  const win = Object.assign(events, {
    webContents: contents,
    isDestroyed: () => false,
    destroy: vi.fn(() => events.emit('closed'))
  })
  const returned = vi.fn()
  watchProjectWindow(
    win as unknown as BrowserWindow,
    owner as unknown as WebContents,
    () => true,
    returned
  )
  contents.emit('render-process-gone')
  owner.emit('did-navigate')
  expect(returned).toHaveBeenCalledTimes(1)
  expect(win.destroy).toHaveBeenCalledTimes(1)
})
