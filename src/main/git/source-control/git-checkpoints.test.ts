import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runProcess } from '@orca/process-host'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GitCheckpoints } from './git-checkpoints'

const AGENT = 'tab:agent'

describe('Git checkpoints', () => {
  let root: string
  let repo: string
  let store: GitCheckpoints

  async function git(args: string[], stdin?: string): Promise<string> {
    const result = await runProcess({ program: 'git', args, cwd: repo, input: stdin })
    expect(result.code, result.stderr).toBe(0)
    return result.stdout
  }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'orca-git-checkpoints-'))
    repo = join(root, 'main')
    await mkdir(repo)
    store = new GitCheckpoints(repo)
    await git(['init'])
    await git(['config', 'core.autocrlf', 'false'])
    await writeFile(join(repo, '.gitignore'), 'secret.txt\n')
    await writeFile(join(repo, 'tracked.txt'), 'initial\n')
    await git(['add', '--all'])
    await git([
      '-c',
      'user.name=Orca Test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'core.hooksPath=.git/no-hooks',
      'commit',
      '--no-gpg-sign',
      '-m',
      'Initial'
    ])
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('saves a patch and restores working files both ways while preserving HEAD, the index and the stash', async () => {
    const head = await git(['rev-parse', 'HEAD'])
    await writeFile(join(repo, 'tracked.txt'), 'in the user index\n')
    await git(['add', 'tracked.txt'])
    await git(['stash', 'push', '-m', 'user stash'])
    const stash = await git(['rev-parse', 'refs/stash'])
    await writeFile(join(repo, 'tracked.txt'), 'staged separately\n')
    await git(['add', 'tracked.txt'])
    const index = await readFile(join(repo, '.git', 'index'))
    await writeFile(join(repo, 'tracked.txt'), 'at checkpoint\n')
    await writeFile(join(repo, 'turn.txt'), 'new file\n')
    await writeFile(join(repo, 'secret.txt'), 'ignored\n')

    expect(await store.record(AGENT)).toMatchObject({ number: 1, changedFiles: 2, reason: 'turn' })
    expect(await readFile(join(repo, '.git', 'index'))).toEqual(index)
    expect(await store.diff(AGENT, 1, true)).toMatchObject({
      patch: expect.stringContaining('-initial\n+at checkpoint\n')
    })
    expect(await store.diff(AGENT, 1, false)).toMatchObject({
      entries: [
        { path: 'tracked.txt', status: 'modified' },
        { path: 'turn.txt', status: 'added' }
      ].map((entry) => expect.objectContaining(entry))
    })

    await rm(join(repo, 'turn.txt'))
    await writeFile(join(repo, 'tracked.txt'), 'later change\n')
    await writeFile(join(repo, 'later.txt'), 'recoverable\n')
    expect(await store.rewind(AGENT, 1)).toMatchObject({ number: 2, reason: 'rewind' })
    expect(await readFile(join(repo, 'tracked.txt'), 'utf8')).toBe('at checkpoint\n')
    expect(await readFile(join(repo, 'turn.txt'), 'utf8')).toBe('new file\n')
    await expect(readFile(join(repo, 'later.txt'))).rejects.toMatchObject({ code: 'ENOENT' })

    await store.rewind(AGENT, 2)
    expect(await readFile(join(repo, 'tracked.txt'), 'utf8')).toBe('later change\n')
    expect(await readFile(join(repo, 'later.txt'), 'utf8')).toBe('recoverable\n')
    await expect(readFile(join(repo, 'turn.txt'))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await readFile(join(repo, 'secret.txt'), 'utf8')).toBe('ignored\n')
    expect(await readFile(join(repo, '.git', 'index'))).toEqual(index)
    expect(await git(['rev-parse', 'HEAD'])).toBe(head)
    expect(await git(['rev-parse', 'refs/stash'])).toBe(stash)
  })

  it('keeps the last 50 checkpoints for each agent independently', async () => {
    const first = await store.record(AGENT)
    await git(
      ['update-ref', '--stdin'],
      Array.from(
        { length: 49 },
        (_, index) => `create refs/orca/checkpoints/tab%3Aagent/${index + 2} ${first.oid}\n`
      ).join('')
    )
    await store.record('tab:other')
    await store.record(AGENT)

    const checkpoints = await store.list(AGENT)
    expect(checkpoints).toHaveLength(50)
    expect(checkpoints[0].number).toBe(51)
    expect(checkpoints.at(-1)?.number).toBe(2)
    expect(await store.list('tab:other')).toMatchObject([{ number: 1 }])
    await expect(store.diff(AGENT, 1, true)).rejects.toThrow('Checkpoint 1 was not found.')
  })

  it('protects an ignored file where a checkpoint would write another file', async () => {
    await writeFile(join(repo, 'saved.txt'), 'at checkpoint\n')
    await store.record(AGENT)
    await writeFile(join(repo, '.gitignore'), 'secret.txt\nsaved.txt\n')
    await writeFile(join(repo, 'saved.txt'), 'ignored now\n')

    await expect(store.rewind(AGENT, 1)).rejects.toThrow('saved in checkpoint 2')
    expect(await readFile(join(repo, 'saved.txt'), 'utf8')).toBe('ignored now\n')
    expect(await readFile(join(repo, '.gitignore'), 'utf8')).toBe('secret.txt\nsaved.txt\n')
  })

  it('restores a linked worktree only from its own checkout', async () => {
    const path = join(root, 'linked')
    await git(['worktree', 'add', '--detach', path])
    const linked = new GitCheckpoints(path)
    await writeFile(join(path, 'tracked.txt'), 'linked checkpoint\n')
    await linked.record(AGENT)
    await writeFile(join(path, 'tracked.txt'), 'linked later\n')

    await expect(store.rewind(AGENT, 1)).rejects.toThrow('belongs to a different worktree')
    expect(await readFile(join(repo, 'tracked.txt'), 'utf8')).toBe('initial\n')
    await linked.rewind(AGENT, 1)
    expect(await readFile(join(path, 'tracked.txt'), 'utf8')).toBe('linked checkpoint\n')
  })
})
