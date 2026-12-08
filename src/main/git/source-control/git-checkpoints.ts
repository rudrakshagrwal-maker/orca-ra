import { randomUUID } from 'node:crypto'
import { copyFile, rm } from 'node:fs/promises'
import { basename, posix, win32 } from 'node:path'
import { runWithGitWorktreeOperationLock } from '../../../shared/git/worktrees/git-worktree-operation-lock'
import {
  resolveGitMetadataPath,
  resolveWorktreeHostPath
} from '../../../shared/git/metadata/git-metadata-path'
import type { GitCheckpoint } from '../../../shared/git/git-checkpoint'
import { gitOptionsForWorktree, type GitRuntimeOptions } from '../git-runtime-options'
import { gitExecFileAsync } from '../runner'
import { getCommitCompare } from './commit-compare'
import { resolveGitCommonDir } from './resolve-git-dir'

const RETAINED_CHECKPOINTS = 50
type Snapshot = { index: string; tree: string; head: string | null; checkout: string }

function checkpointRefs(agentId: string): string {
  // Pane keys contain a colon, which Git ref names cannot contain.
  return `refs/orca/checkpoints/${encodeURIComponent(agentId).replaceAll('.', '%2E')}/`
}

export class GitCheckpoints {
  constructor(
    private readonly cwd: string,
    private readonly options: GitRuntimeOptions = {}
  ) {}

  private async git(args: string[], stdin?: string, index?: string): Promise<string> {
    const { stdout } = await gitExecFileAsync(args, {
      ...gitOptionsForWorktree(this.cwd, this.options),
      ...(stdin === undefined ? {} : { stdin }),
      ...(index === undefined
        ? {}
        : { env: { ...process.env, GIT_INDEX_FILE: index }, terminationBarrier: true })
    })
    return stdout
  }

  async list(agentId: string): Promise<GitCheckpoint[]> {
    const refs = checkpointRefs(agentId)
    const stdout = await this.git([
      'for-each-ref',
      '--format=%(refname)%09%(objectname)%09%(committerdate:unix)%09%(contents:subject)',
      refs
    ])
    return stdout
      .split(/\r?\n/)
      .flatMap((line) => {
        const [ref, oid, seconds, subject] = line.split('\t')
        const number = Number(ref.slice(refs.length))
        const metadata = /^(turn|rewind) (\d+)$/.exec(subject ?? '')
        return Number.isSafeInteger(number) && number > 0 && metadata
          ? [
              {
                number,
                oid,
                time: Number(seconds) * 1000,
                changedFiles: Number(metadata[2]),
                reason: metadata[1] === 'rewind' ? ('rewind' as const) : ('turn' as const)
              }
            ]
          : []
      })
      .sort((a, b) => b.number - a.number)
  }

  private async find(agentId: string, number: number): Promise<GitCheckpoint> {
    const checkpoint = (await this.list(agentId)).find((entry) => entry.number === number)
    if (!checkpoint) {
      throw new Error(`Checkpoint ${number} was not found.`)
    }
    return checkpoint
  }

  async diff(agentId: string, number: number, patch: boolean) {
    const { oid } = await this.find(agentId, number)
    if (patch) {
      return {
        patch: await this.git([
          'diff-tree',
          '--root',
          '--no-commit-id',
          '-r',
          '-p',
          '--binary',
          '--no-color',
          '--no-ext-diff',
          '--no-textconv',
          oid,
          '--'
        ])
      }
    }
    return getCommitCompare(this.cwd, oid, this.options)
  }

  record(agentId: string): Promise<GitCheckpoint> {
    return this.withSnapshot((snapshot) => this.save(agentId, snapshot, 'turn'))
  }

  rewind(agentId: string, number: number): Promise<GitCheckpoint> {
    return this.withSnapshot(async (snapshot) => {
      const target = await this.find(agentId, number)
      const checkout = (await this.git(['show', '-s', '--format=%b', target.oid])).trim()
      if (checkout !== snapshot.checkout) {
        throw new Error('This checkpoint belongs to a different worktree.')
      }
      const backup = await this.save(agentId, snapshot, 'rewind')
      try {
        await this.checkIgnoredPaths(snapshot.index, backup.oid, target.oid)
        // A two-tree merge checks files against the backup index before replacing them.
        await this.git(
          ['read-tree', '-m', '-u', '--no-recurse-submodules', backup.oid, target.oid],
          undefined,
          snapshot.index
        )
      } catch (error) {
        throw new Error(
          `${error instanceof IgnoredCheckpointPathError ? error.message : 'Rewind failed.'} Your previous files are saved in checkpoint ${backup.number}.`,
          {
            cause: error
          }
        )
      }
      return backup
    })
  }

  private async checkIgnoredPaths(index: string, before: string, after: string): Promise<void> {
    const [changes, ignored] = await Promise.all([
      this.git(['diff', '--name-only', '--no-renames', '-z', before, after, '--']),
      this.git(
        ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'],
        undefined,
        index
      )
    ])
    const fold = (path: string): string =>
      process.platform === 'linux' ? path : path.normalize().toLowerCase()
    const paths = new Set(changes.split('\0').filter(Boolean).map(fold))
    const directories = new Set([...paths].flatMap(parentPaths))
    for (const entry of ignored.split('\0').filter(Boolean)) {
      const path = fold(entry.replace(/\/$/, ''))
      if (
        paths.has(path) ||
        directories.has(path) ||
        parentPaths(path).some((part) => paths.has(part))
      ) {
        throw new IgnoredCheckpointPathError(`Rewind would overwrite an ignored file at ${entry}.`)
      }
    }
  }

  private withSnapshot<T>(operation: (snapshot: Snapshot) => Promise<T>): Promise<T> {
    return runWithGitWorktreeOperationLock(this.cwd, this.options.signal, async () => {
      const gitDir = (await this.git(['rev-parse', '--absolute-git-dir'])).replace(/\r?\n$/, '')
      const gitPath = /^[A-Za-z]:|^\\\\/.test(gitDir) ? win32 : posix
      const index = gitPath.join(gitDir, `orca-checkpoint-${randomUUID()}.index`)
      const hostWorktree = resolveWorktreeHostPath(this.cwd, this.options) ?? this.cwd
      const hostPath = (path: string): string =>
        resolveGitMetadataPath(hostWorktree, path, this.options) ?? path
      const hostIndex = hostPath(index)
      const hostGitDir = hostPath(gitDir)
      const commonDir = await resolveGitCommonDir(hostGitDir)
      const checkout =
        hostGitDir === commonDir ? 'main' : `linked:${encodeURIComponent(basename(hostGitDir))}`
      try {
        // Copy the index so staged additions remain tracked even if an ignore rule now matches them.
        const source = await this.git(['rev-parse', '--git-path', 'index'])
        await copyFile(hostPath(source), hostIndex).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') {
            throw error
          }
        })
        const head = await this.git(['rev-parse', '--verify', '--quiet', 'HEAD']).then(
          (oid) => oid.trim(),
          (error: { code?: number }) => {
            if (error.code !== 1) {
              throw error
            }
            return null
          }
        )
        await this.git(['-c', 'core.splitIndex=false', 'add', '-A', '--', '.'], undefined, index)
        const tree = (await this.git(['write-tree'], undefined, index)).trim()
        return await operation({ index, tree, head, checkout })
      } finally {
        await rm(hostIndex, { force: true })
        await rm(`${hostIndex}.lock`, { force: true })
      }
    })
  }

  private async save(
    agentId: string,
    { tree, head, checkout }: Snapshot,
    reason: GitCheckpoint['reason']
  ): Promise<GitCheckpoint> {
    const paths = await this.git(
      head
        ? ['diff', '--name-only', '-z', '-M', head, tree, '--']
        : ['ls-tree', '-r', '--name-only', '-z', tree]
    )
    const changedFiles = paths ? paths.split('\0').length - 1 : 0
    const oid = (
      await this.git([
        '-c',
        'user.name=Orca',
        '-c',
        'user.email=checkpoint@orca.local',
        'commit-tree',
        tree,
        '--no-gpg-sign',
        ...(head ? ['-p', head] : []),
        '-m',
        `${reason} ${changedFiles}`,
        '-m',
        checkout
      ])
    ).trim()
    const refs = checkpointRefs(agentId)
    const existing = await this.list(agentId)
    const number = (existing[0]?.number ?? 0) + 1
    const updates = [
      `create ${refs}${number} ${oid}`,
      ...existing
        .slice(RETAINED_CHECKPOINTS - 1)
        .map((entry) => `delete ${refs}${entry.number} ${entry.oid}`)
    ]
    // Creation and pruning are one ref transaction, so a concurrent writer cannot overwrite either.
    await this.git(['update-ref', '--stdin'], `${updates.join('\n')}\n`)
    return { number, oid, time: Date.now(), changedFiles, reason }
  }
}

class IgnoredCheckpointPathError extends Error {}

function parentPaths(path: string): string[] {
  const parts: string[] = []
  for (let slash = path.lastIndexOf('/'); slash > 0; slash = path.lastIndexOf('/', slash - 1)) {
    parts.push(path.slice(0, slash))
  }
  return parts
}
