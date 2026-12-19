import { tmpdir } from 'node:os'
import { expect, it, vi } from 'vitest'
import { createExistingWorktreeWorkerTerminal, workerStartDirectory } from './worker-topology'
import type { OrcaRuntimeService } from '../../../../orca-runtime'

vi.mock('../structured-workers/orchestration-structured-worker-session', () => ({}))

it('starts an unregistered directory in a fresh terminal under the coordinator workspace', async () => {
  const createTerminal = vi.fn(async () => ({ handle: 'term_worker' }))
  const cwd = await workerStartDirectory({ from: 'term_coord', worktree: `cwd:${tmpdir()}` })
  await createExistingWorktreeWorkerTerminal({
    // oxlint-disable-next-line typescript/consistent-type-assertions -- Only the terminal factory participates in this placement.
    runtime: { createTerminal } as unknown as OrcaRuntimeService,
    worktreeId: 'project',
    taskId: 'task_1',
    agent: 'codex',
    effects: [],
    cwd
  })
  expect(createTerminal).toHaveBeenCalledWith(
    'id:project',
    expect.objectContaining({ cwd: tmpdir(), surfaceOwner: false, startupAgent: 'codex' })
  )
})
it('refuses to repurpose a running terminal for an outside directory', async () => {
  await expect(
    workerStartDirectory({ from: 'term_coord', terminal: 'term_busy', worktree: `cwd:${tmpdir()}` })
  ).rejects.toMatchObject({ code: 'invalid_argument' })
})
