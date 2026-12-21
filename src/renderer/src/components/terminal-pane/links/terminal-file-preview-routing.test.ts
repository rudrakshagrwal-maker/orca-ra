import { expect, it, vi } from 'vitest'
import { buildFileLinkActions } from './files/terminal-file-link-actions'
import { openDetectedFilePath } from './files/terminal-file-open-routing'
import { createTerminalLinkTestDoubles } from './terminal-link-handlers-test-fixtures'
import {
  flushAsyncWork,
  installTerminalLinkTestEnvironment,
  setPlatform
} from './terminal-link-handlers-test-harness'

const doubles = createTerminalLinkTestDoubles()
vi.mock('@/store/index', () => ({ useAppStore: { getState: () => doubles.storeState } }))
vi.mock('@/lib/workspace/activation/worktree-activation', () => ({
  activateAndRevealWorkspace: vi.fn(),
  activateAndRevealWorktree: vi.fn()
}))
vi.mock('@/lib/workspace/ownership/connection-context', () => ({
  getConnectionId: vi.fn(() => null)
}))
installTerminalLinkTestEnvironment(doubles)

it('offers only the default app for a chat file and never falls back to a hidden editor', async () => {
  setPlatform('Windows')
  const onOpenFailure = vi.fn()
  const deps = { worktreeId: 'wt-1', worktreePath: 'C:\\repo', onOpenFailure }
  const path = 'C:\\repo\\result.ts'
  const menu = buildFileLinkActions(path, 9, 3, deps, undefined)
  expect(menu.alternate).toBeUndefined()
  doubles.openFilePathMock.mockResolvedValueOnce(false)
  menu.primary.run()
  await flushAsyncWork()
  expect(doubles.openFilePathMock).toHaveBeenCalledWith(path, 'local')
  expect(onOpenFailure).toHaveBeenCalledWith({ verdict: 'unavailable' })
  expect(doubles.openFileMock).not.toHaveBeenCalled()
})

it.each(['note.txt', 'photo.png', 'guide.pdf', 'clip.mp4', 'track.mp3'])(
  'opens %s with the default app when the editor is disabled',
  async (name) => {
    setPlatform('Windows')
    const externalEditor = vi.fn()
    window.api.shell.openInExternalEditor = externalEditor
    openDetectedFilePath(`C:\\Users\\Owner\\Downloads\\${name}`, null, null, {
      worktreeId: 'wt-1',
      worktreePath: 'C:\\repo'
    })
    await flushAsyncWork()
    expect(doubles.openFilePathMock).toHaveBeenCalledWith(
      `C:\\Users\\Owner\\Downloads\\${name}`,
      'local'
    )
    expect(doubles.openFileMock).not.toHaveBeenCalled()
    expect(externalEditor).not.toHaveBeenCalled()
  }
)

it.each(['archive.zip', 'sheet.xlsx', 'program.exe'])(
  'uses the OS association for unsupported %s',
  async (name) => {
    setPlatform('Windows')
    const externalEditor = vi.fn()
    window.api.shell.openInExternalEditor = externalEditor
    openDetectedFilePath(`C:\\Users\\Owner\\Downloads\\${name}`, null, null, {
      worktreeId: 'wt-1',
      worktreePath: 'C:\\repo'
    })
    await flushAsyncWork()
    expect(doubles.openFilePathMock).toHaveBeenCalledWith(
      `C:\\Users\\Owner\\Downloads\\${name}`,
      'local'
    )
    expect(doubles.openFileMock).not.toHaveBeenCalled()
    expect(externalEditor).not.toHaveBeenCalled()
  }
)

it('reports a failed OS association instead of opening unsupported bytes as text', async () => {
  setPlatform('Windows')
  doubles.openFilePathMock.mockResolvedValueOnce(false)
  const onOpenFailure = vi.fn()
  openDetectedFilePath('C:\\Downloads\\archive.zip', null, null, {
    worktreeId: 'wt-1',
    worktreePath: 'C:\\repo',
    onOpenFailure
  })
  await flushAsyncWork()
  expect(onOpenFailure).toHaveBeenCalledWith({ verdict: 'unavailable' })
  expect(doubles.openFileMock).not.toHaveBeenCalled()
})
