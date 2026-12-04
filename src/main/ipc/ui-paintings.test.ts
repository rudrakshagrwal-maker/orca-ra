import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import type { Store } from '../persistence/loading-store/store'
import { registerUIHandlers, setTrustedUIRendererWebContentsId } from './ui'

const { getPath, handlers } = vi.hoisted(() => ({
  getPath: vi.fn(),
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => Promise<unknown>>()
}))

vi.mock('electron', () => ({
  app: { getPath },
  ipcMain: {
    handle: (
      channel: string,
      handler: (event: unknown, ...args: unknown[]) => Promise<unknown>
    ) => {
      handlers.set(channel, handler)
    },
    on: vi.fn(),
    removeAllListeners: vi.fn()
  }
}))

async function withPaintings(
  run: (originals: string, blurred: string, event: unknown) => Promise<void>
): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), 'orca-painting-sync-'))
  const originals = join(root, 'Orca-RA', 'backgrounds')
  const blurred = join(originals, 'blurred')
  getPath.mockImplementation((name: string) => (name === 'appData' ? root : join(root, 'Orca-RA')))
  const mainFrame = {}
  const event = {
    senderFrame: mainFrame,
    sender: { id: 1, mainFrame, getType: () => 'window', isDestroyed: () => false }
  }
  setTrustedUIRendererWebContentsId(1)
  registerUIHandlers({ onUIChanged: vi.fn() } as unknown as Store)

  try {
    await mkdir(blurred, { recursive: true })
    await run(originals, blurred, event)
  } finally {
    setTrustedUIRendererWebContentsId(null)
    await rm(root, { recursive: true, force: true })
  }
}

it('only queues supported originals without a baked JPEG', () =>
  withPaintings(async (originals, blurred, event) => {
    await Promise.all([
      writeFile(join(originals, 'coast.png'), ''),
      writeFile(join(originals, 'field.WEBP'), ''),
      writeFile(join(originals, 'valley.jpg'), ''),
      writeFile(join(originals, 'notes.txt'), ''),
      writeFile(join(blurred, 'coast.jpg'), ''),
      writeFile(join(blurred, 'field.png'), '')
    ])
    const pending = handlers.get('ui:windowPaintings:pending')!
    expect(await pending(event)).toEqual(['field.WEBP', 'valley.jpg'])

    await writeFile(join(blurred, 'field.jpg'), '')
    expect(await pending(event)).toEqual(['valley.jpg'])
  }))

it('removes the recorded PNG source and keeps a manually added same-stem JPEG', () =>
  withPaintings(async (originals, blurred, event) => {
    await writeFile(join(originals, 'photo.png'), '')
    const write = handlers.get('ui:windowPaintings:write')!
    const remove = handlers.get('ui:windowPaintings:remove')!
    const jpeg = Uint8Array.of(0xff, 0xd8, 0xff).buffer
    expect(await write(event, 'photo.png', jpeg)).toBe(true)
    await writeFile(join(originals, 'photo.jpg'), '')

    expect(await remove(event, 'photo.jpg')).toBe(true)
    expect(await readdir(originals)).toEqual(['blurred', 'photo.jpg'])
    expect(await readdir(blurred)).toEqual([])
    expect(await handlers.get('ui:windowPaintings:pending')!(event)).toEqual(['photo.jpg'])
  }))

it('preserves originals when removing a legacy JPEG with unknown provenance', () =>
  withPaintings(async (originals, blurred, event) => {
    await Promise.all([
      writeFile(join(originals, 'photo.jpg'), ''),
      writeFile(join(originals, 'photo.png'), ''),
      writeFile(join(blurred, 'photo.jpg'), '')
    ])

    expect(await handlers.get('ui:windowPaintings:remove')!(event, 'photo.jpg')).toBe(true)
    expect(await readdir(originals)).toEqual(['blurred', 'photo.jpg', 'photo.png'])
    expect(await handlers.get('ui:windowPaintings:pending')!(event)).toEqual([])
  }))
