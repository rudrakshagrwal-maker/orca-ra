import { useAppStore } from '@/store'
import { toast } from 'sonner'
import { getIndexedWorktreeMap } from '@/store/slices/worktrees/listing/worktree-catalog-index'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { activateAndRevealWorkspaceWithOutcome } from '@/lib/workspace/activation/worktree-activation'
import { runtimePathExists } from '@/runtime/files/metadata/runtime-file-metadata-client'
import {
  createRuntimePath,
  writeRuntimeFile
} from '@/runtime/files/mutations/runtime-file-mutation-client'
import { getDiskBaselineSignature } from '../../../../../shared/file-write/disk-baseline-signature'
import { joinPath } from '../../path'
import { getEditorFileOperationContext } from './editor-file-operation-owner'
import {
  assertEditorFileOperationCurrent,
  captureEditorFileOperationProvenance
} from './editor-file-operation-provenance'

const BOARD_FILE = 'board.excalidraw'
const EMPTY_BOARD = JSON.stringify({
  type: 'excalidraw',
  version: 2,
  elements: [],
  appState: {},
  files: {}
})

export function openProjectBoardFromUi(workspaceId?: string): void {
  void openProjectBoard(workspaceId).catch((error: unknown) =>
    toast.error(error instanceof Error ? error.message : 'Could not open the board')
  )
}

async function createBoardPathIfMissing(
  context: ReturnType<typeof getEditorFileOperationContext>,
  path: string,
  kind: 'directory' | 'file',
  assertCurrent: () => void
): Promise<boolean> {
  if (await runtimePathExists(context, path)) {
    return false
  }
  assertCurrent()
  try {
    await createRuntimePath(context, path, kind)
    return true
  } catch (error) {
    // Another window may have created the path after the probe.
    if (await runtimePathExists(context, path)) {
      return false
    }
    throw error
  }
}

export async function openProjectBoard(workspaceId = useAppStore.getState().activeWorktreeId) {
  if (!workspaceId) {
    throw new Error('Open a project first.')
  }
  const state = useAppStore.getState()
  const worktrees = getIndexedWorktreeMap(selectWorktreesByRepo(state))
  const current = worktrees.get(workspaceId)
  const main =
    current &&
    [...worktrees.values()].find(
      (worktree) =>
        worktree.repoId === current.repoId &&
        worktree.hostId === current.hostId &&
        worktree.isMainWorktree &&
        !worktree.isArchived
    )
  const worktreeId = main?.id ?? workspaceId
  const operationProvenance = captureEditorFileOperationProvenance(
    state,
    worktreeId,
    undefined,
    false
  )
  const context = getEditorFileOperationContext(
    state,
    { worktreeId, operationProvenance },
    main?.path ?? current?.path ?? null
  )
  if (!context.worktreePath) {
    throw new Error('The project folder is unavailable.')
  }
  const directory = joinPath(context.worktreePath, 'diagrams')
  const filePath = joinPath(directory, BOARD_FILE)
  const assertCurrent = () =>
    assertEditorFileOperationCurrent(useAppStore.getState(), worktreeId, operationProvenance)

  if (!(await runtimePathExists(context, filePath))) {
    await createBoardPathIfMissing(context, directory, 'directory', assertCurrent)
    if (await createBoardPathIfMissing(context, filePath, 'file', assertCurrent)) {
      assertCurrent()
      await writeRuntimeFile(context, filePath, EMPTY_BOARD, undefined, {
        expectedSignature: getDiskBaselineSignature('')
      })
    }
  }

  assertCurrent()
  if (
    !(
      'opened' in
      activateAndRevealWorkspaceWithOutcome(worktreeId, {
        navigationIntent: 'user-open',
        providesInitialSurface: true,
        executionHostId: operationProvenance.generation.route.executionHostId ?? undefined
      })
    )
  ) {
    throw new Error('Could not open the project.')
  }
  useAppStore.getState().openFile(
    {
      filePath,
      relativePath: `diagrams/${BOARD_FILE}`,
      worktreeId,
      language: 'json',
      mode: 'edit',
      operationProvenance
    },
    { preview: false, focusEditor: true }
  )
  return { opened: true, workspaceId: worktreeId, filePath }
}
