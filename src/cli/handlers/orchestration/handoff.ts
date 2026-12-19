import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { packAgentHandoff } from '../../../shared/terminal/agent-handoff'
import type { CommandHandler } from '../../dispatch'
import { getRequiredStringFlag, getOptionalStringFlag } from '../../flags'
import { RuntimeClientError } from '../../runtime-client'
import { resolveCoordinatorTerminalHandle } from './terminal-identity'
import { launchWorker } from './worker-launch-handler'

export const handoff: CommandHandler = async (ctx) => {
  const { flags, client, cwd } = ctx
  const agent = getRequiredStringFlag(flags, 'to')
  const goal = getRequiredStringFlag(flags, 'goal').trim()
  if ((agent !== 'codex' && agent !== 'claude') || !goal || goal.length > 6000) {
    throw new RuntimeClientError(
      'invalid_argument',
      'Use --to codex or --to claude and a goal of 1 to 6000 characters.'
    )
  }
  const from = await resolveCoordinatorTerminalHandle(flags, cwd, client)
  if (!from) {
    throw new RuntimeClientError('invalid_argument', 'Choose a source terminal with --from.')
  }
  const brief = await packAgentHandoff(
    async <T>(method: string, params: Record<string, unknown>) =>
      (await client.call<T>(method, params)).result,
    from,
    goal,
    getOptionalStringFlag(flags, 'task')
  )
  const launch = new Map(flags)
  for (const key of ['goal', 'to', 'task']) {
    launch.delete(key)
  }
  launch.set('from', from)
  launch.set('agent', agent)
  launch.set('spec', brief)
  launch.set('task-title', brief.split('\n')[2]!.slice(0, 100))
  await launchWorker({ ...ctx, flags: launch }, async (run, dispatch) => {
    if (![run, dispatch].every((id) => /^[a-zA-Z0-9_-]+$/.test(id))) {
      throw new Error('Invalid run or dispatch ID.')
    }
    const directory = join(client.userDataPath, 'orchestration', 'runs', run)
    await mkdir(directory, { recursive: true, mode: 0o700 })
    const path = join(directory, `${dispatch}.md`)
    await writeFile(path, brief, { flag: 'wx', mode: 0o600 })
    return path
  })
}
