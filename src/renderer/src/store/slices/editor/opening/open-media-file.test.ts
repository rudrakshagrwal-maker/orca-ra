import { afterEach, expect, it, vi } from 'vitest'
import { createEditorStore } from '../editor-slice-test-harness'

afterEach(() => vi.unstubAllGlobals())

it('hands image, video and PDF opens to the OS without creating a tab', () => {
  const openFilePath = vi.fn(async () => true)
  vi.stubGlobal('window', { api: { shell: { openFilePath } } })
  const store = createEditorStore()
  const file = { worktreeId: 'wt-1', language: 'plaintext', mode: 'edit' } as const
  for (const ext of [
    'PNG',
    'jpg',
    'jpeg',
    'gif',
    'webp',
    'bmp',
    'svg',
    'ico',
    'avif',
    'HEIC',
    'mp4',
    'pdf'
  ]) {
    const relativePath = `example.${ext}`
    const filePath = `/repo/${relativePath}`
    store.getState().openFile({ ...file, filePath, relativePath }, { preview: true })
    expect(openFilePath).toHaveBeenLastCalledWith(filePath, 'local')
  }
  expect(store.getState().openFiles).toEqual([])
  store.getState().openFile({ ...file, filePath: '/repo/note.txt', relativePath: 'note.txt' })
  expect(store.getState().openFiles[0]?.filePath).toBe('/repo/note.txt')
})
