import { readFile, stat } from 'node:fs/promises'
import { basename, extname, resolve } from 'node:path'
import type { RuntimeRepoList, RuntimeRepoSearchRefs } from '../../shared/runtime-types'
import type { Repo } from '../../shared/repo-types'
import { normalizeRepoBadgeColor } from '../../shared/repo-badge-color'
import { MAX_REPO_ICON_UPLOAD_BYTES, sanitizeRepoIcon } from '../../shared/repo-icon'
import { buildImageDataUri } from '../../shared/file-preview/image-data-uri'
import type { CommandHandler } from '../dispatch'
import { formatRepoList, formatRepoRefs, formatRepoShow, printResult } from '../format'
import {
  getOptionalPositiveIntegerFlag,
  getOptionalRepoKind,
  getRequiredStringFlag
} from '../flags'
import { resolveRepoPathArgument } from '../repo-path-arguments'
import { RuntimeClientError } from '../runtime/types'
import { attachCliErrorData } from './worktree-setup-decision-recovery'

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

// The CLI bundle cannot load main-process modules, so it reads the PNG itself.
async function readPngIcon(filePath: string): Promise<{ dataUrl: string; fileName: string }> {
  const fail = (message: string): never => {
    throw new RuntimeClientError('invalid_argument', message)
  }
  if (extname(filePath).toLowerCase() !== '.png') fail('Project icon must be a PNG file.')
  const size = (await stat(filePath).catch(() => fail('Could not read the project icon PNG.'))).size
  if (size > MAX_REPO_ICON_UPLOAD_BYTES) fail('Project icon PNG is too large.')
  const bytes = await readFile(filePath)
  if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) fail('Project icon must be a PNG file.')
  const dataUrl = buildImageDataUri('image/png', bytes.toString('base64'))
  return dataUrl
    ? { dataUrl, fileName: basename(filePath) }
    : fail('Project icon PNG is too large.')
}

const REPO_EMOJI_PATTERN = new RegExp('^(?:\\p{RGI_Emoji}|\\p{Extended_Pictographic})$', 'v')

type RepoAppearance = Partial<Pick<Repo, 'displayName' | 'badgeColor' | 'repoIcon'>>

function setAppearance(
  flag: string,
  update: (value: string, cwd: string) => RepoAppearance | Promise<RepoAppearance>,
  format: (repo: Repo) => string
): CommandHandler {
  return async ({ flags, client, cwd, json }) => {
    const repo = getRequiredStringFlag(flags, 'repo')
    const value = getRequiredStringFlag(flags, flag)
    const updates = await update(value, cwd)
    const result = await client.call<{ repo: Repo }>('repo.update', { repo, updates })
    printResult(result, json, (data) => format(data.repo))
  }
}

export const REPO_HANDLERS: Record<string, CommandHandler> = {
  'repo list': async ({ client, flags, json }) => {
    const result = await client.call<RuntimeRepoList>('repo.list')
    printResult(
      result,
      json,
      flags.has('quiet') ? ({ repos }) => repos.map(({ id }) => id).join('\n') : formatRepoList
    )
  },
  'repo add': async ({ flags, client, cwd, json }) => {
    const repoPath = getRequiredStringFlag(flags, 'path')
    const kind = getOptionalRepoKind(flags)
    const result = await client
      .call<{ repo: Record<string, unknown> }>('repo.add', {
        path: resolveRepoPathArgument(repoPath, cwd, client.isRemote, 'Remote repo add'),
        ...(kind === undefined ? {} : { kind })
      })
      .catch((error: unknown) => {
        if (
          error instanceof RuntimeClientError &&
          kind !== 'folder' &&
          error.message.startsWith('Not a valid git repository:')
        ) {
          throw attachCliErrorData(error, {
            ...(error.data && typeof error.data === 'object' ? error.data : {}),
            nextSteps: [
              'This directory is not itself a Git repository (for example, a parent folder of separate Git repositories). To open it as a folder workspace without Git worktrees or source control, rerun this command with --kind folder.'
            ]
          })
        }
        throw error
      })
    printResult(result, json, formatRepoShow)
  },
  'repo show': async ({ flags, client, json }) => {
    const result = await client.call<{ repo: Record<string, unknown> }>('repo.show', {
      repo: getRequiredStringFlag(flags, 'repo')
    })
    printResult(result, json, formatRepoShow)
  },
  'repo set': async ({ flags, client, json }) => {
    const repo = getRequiredStringFlag(flags, 'repo')
    const visibility = getRequiredStringFlag(flags, 'external-worktree-visibility')
    if (visibility !== 'show' && visibility !== 'hide' && visibility !== 'inherit') {
      throw new RuntimeClientError(
        'invalid_argument',
        '--external-worktree-visibility must be show, hide, or inherit.'
      )
    }
    const result = await client.call<{ repo: Record<string, unknown> }>('repo.update', {
      repo,
      updates: { externalWorktreeVisibility: visibility === 'inherit' ? null : visibility }
    })
    printResult(result, json, formatRepoShow)
  },
  'repo set-base-ref': async ({ flags, client, json }) => {
    const result = await client.call<{ repo: Record<string, unknown> }>('repo.setBaseRef', {
      repo: getRequiredStringFlag(flags, 'repo'),
      ref: getRequiredStringFlag(flags, 'ref')
    })
    printResult(result, json, formatRepoShow)
  },
  'repo set-icon': setAppearance(
    'icon',
    async (value, cwd) => {
      if (value === 'clear') {
        return { repoIcon: null }
      }
      if (REPO_EMOJI_PATTERN.test(value)) {
        const repoIcon = sanitizeRepoIcon({ type: 'emoji', emoji: value })
        if (!repoIcon) {
          throw new RuntimeClientError('invalid_argument', 'Project emoji is too long.')
        }
        return { repoIcon }
      }
      const result = await readPngIcon(resolve(cwd, value))
      return {
        repoIcon: { type: 'image', src: result.dataUrl, source: 'upload', label: result.fileName }
      }
    },
    (repo) => {
      const icon = repo.repoIcon
      if (icon?.type === 'emoji') {
        return `${repo.displayName}: ${icon.emoji}`
      }
      const label = icon?.type === 'image' ? (icon.label ?? 'image') : 'default icon'
      return `${repo.displayName}: ${label}`
    }
  ),
  'repo set-name': setAppearance(
    'name',
    (value) => {
      const displayName = value.trim()
      if (!displayName) {
        throw new RuntimeClientError('invalid_argument', 'Project name must not be blank.')
      }
      return { displayName }
    },
    (repo) => repo.displayName
  ),
  'repo set-color': setAppearance(
    'color',
    (value) => {
      const badgeColor = normalizeRepoBadgeColor(value)
      if (!badgeColor) {
        throw new RuntimeClientError(
          'invalid_argument',
          'Project color must be a 3- or 6-digit hex color.'
        )
      }
      return { badgeColor }
    },
    (repo) => `${repo.displayName}: ${repo.badgeColor}`
  ),
  'repo search-refs': async ({ flags, client, json }) => {
    const result = await client.call<RuntimeRepoSearchRefs>('repo.searchRefs', {
      repo: getRequiredStringFlag(flags, 'repo'),
      query: getRequiredStringFlag(flags, 'query'),
      limit: getOptionalPositiveIntegerFlag(flags, 'limit')
    })
    printResult(result, json, formatRepoRefs)
  }
}
