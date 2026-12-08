import type { GitCheckpoint } from '../../shared/git/git-checkpoint'
import type { CommandHandler, HandlerContext } from '../dispatch'
import { getRequiredStringFlag } from '../flags'
import { printResult } from '../format'
import { RuntimeClientError } from '../runtime/types'
import { getRequiredWorktreeSelector } from '../selectors'

async function checkpointTarget({ flags, cwd, client }: HandlerContext) {
  const agent = getRequiredStringFlag(flags, 'pane')
  const selection = flags.has('worktree') ? flags : new Map(flags).set('worktree', 'current')
  const worktree = await getRequiredWorktreeSelector(selection, 'worktree', cwd, client)
  return { worktree, agent }
}

function checkpointNumber({ flags }: HandlerContext): number {
  const number = Number(getRequiredStringFlag(flags, 'number'))
  if (!Number.isSafeInteger(number) || number <= 0) {
    throw new RuntimeClientError('invalid_argument', 'Enter a positive checkpoint number.')
  }
  return number
}

export const CHECKPOINT_HANDLERS: Record<string, CommandHandler> = {
  'checkpoint list': async (context) => {
    const result = await context.client.call<GitCheckpoint[]>(
      'checkpoint.list',
      await checkpointTarget(context)
    )
    printResult(result, context.json, (entries) =>
      entries.length
        ? entries
            .map(
              ({ number, time, changedFiles, reason }) =>
                `${number}\t${new Date(time).toISOString()}\t${changedFiles} files${reason === 'rewind' ? '\tBefore rewind' : ''}`
            )
            .join('\n')
        : 'No checkpoints yet.'
    )
  },
  'checkpoint diff': async (context) => {
    const number = checkpointNumber(context)
    const result = await context.client.call<{ patch: string }>('checkpoint.diff', {
      ...(await checkpointTarget(context)),
      number,
      patch: true
    })
    printResult(
      result,
      context.json,
      ({ patch }) => patch.replace(/\r?\n$/, '') || 'No changes in this checkpoint.'
    )
  },
  'checkpoint rewind': async (context) => {
    const number = checkpointNumber(context)
    if (context.flags.get('yes') !== true) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Pass --yes to confirm restoring the checkpoint.'
      )
    }
    const result = await context.client.call<GitCheckpoint>(
      'checkpoint.rewind',
      {
        ...(await checkpointTarget(context)),
        number
      },
      { timeoutMs: 60_000 }
    )
    printResult(
      result,
      context.json,
      (backup) =>
        `Restored checkpoint ${number}. Your previous files are saved in checkpoint ${backup.number}.`
    )
  }
}
