import { it, expect, vi } from 'vitest'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RuntimeClient } from '../../runtime-client'
import { okFixture } from '../../test-fixtures'
import { COMMAND_SPECS } from '../../specs'
import { parseArgs, validateCommandAndFlags } from '../../args'
import { dispatch } from '../../dispatch'

it('launches with the last 20 messages, source Git state and the same brief saved in the run', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orca-handoff-'))
  try {
    const client = new RuntimeClient(dir, 60_000, null, null)
    vi.stubEnv('ORCA_AGENT_SESSION_ID', undefined)
    vi.stubEnv('ORCA_TERMINAL_HANDLE', 'term_source')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const call = vi.spyOn(client, 'call').mockImplementation(async (method, params) => {
      if (method === 'terminal.resolveIdentity') {
        return okFixture('source', { identity: { live: true } })
      }
      if (method === 'terminal.show') {
        return okFixture('source', { terminal: { worktreeId: 'repo1', worktreePath: '/src' } })
      }
      if (method === 'terminal.readChat') {
        return okFixture('chat', {
          chat: {
            handle: 'term_source',
            messages: Array.from({ length: 21 }, (_, i) => ({
              role: 'user',
              text: `question-${i} token=private`
            })),
            touchedFiles: ['done.ts'],
            hasMore: false
          }
        })
      }
      if (method === 'git.status') {
        return okFixture('git', {
          entries: [{ path: 'app.ts', area: 'unstaged', status: 'modified', added: 2, removed: 1 }]
        })
      }
      if (method === 'orchestration.workerStart') {
        return okFixture('start', {
          runId: 'run_abc',
          dispatchId: 'ctx_abc',
          taskId: 't1',
          state: 'ready',
          effects: [{ kind: 'terminal', role: 'agent', id: 'term_new' }]
        })
      }
      throw new Error(`Unexpected ${method}${String(params)}`)
    })
    const parsed = parseArgs([
      'handoff',
      '--to',
      'claude',
      '--goal',
      'Finish parser',
      '--task',
      'T927',
      '--worktree',
      'id:other'
    ])
    validateCommandAndFlags(COMMAND_SPECS, parsed)
    await dispatch(parsed.commandPath, { flags: parsed.flags, client, cwd: dir, json: false })
    const spec = await readFile(join(dir, 'orchestration', 'runs', 'run_abc', 'ctx_abc.md'), 'utf8')
    expect(call).toHaveBeenCalledWith('git.status', {
      worktree: 'id:repo1',
      includeLineStats: true
    })
    expect(call).toHaveBeenCalledWith(
      'orchestration.workerStart',
      expect.objectContaining({
        spec,
        agent: 'claude',
        from: 'term_source',
        worktree: 'id:other',
        task: undefined
      })
    )
    for (const part of [
      'Finish parser',
      'T927',
      'app.ts +2 -1',
      'done.ts',
      'question-1 ',
      'question-20 '
    ]) {
      expect(spec).toContain(part)
    }
    expect(spec).not.toMatch(/private|question-0 /)
    expect(log).toHaveBeenCalledWith(expect.stringContaining('orchestration check --run run_abc'))
  } finally {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    await rm(dir, { recursive: true, force: true })
  }
})
