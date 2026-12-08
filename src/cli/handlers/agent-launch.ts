import type { CommandHandler } from '../dispatch'
import {
  callAgentLaunch,
  formatAgentLaunch,
  getAgentLaunchCapabilities,
  parseCliAgent,
  readCliAgentLaunch
} from '../agent-launch-request'
import { getPresentStringFlag, getRequiredStringFlag } from '../flags'
import { printResult } from '../format'
import { RuntimeClientError } from '../runtime-client'
import { getRequiredWorktreeSelector, resolveCurrentWorktreeSelector } from '../selectors'
import { resolveProjectCreateTarget } from '../worktree-project-target'
import type { RuntimeWorktreeListResult } from '../../shared/runtime-worktree-contracts'

export const AGENT_LAUNCH_HANDLERS: Record<string, CommandHandler> = {
  'agent launch': async ({ flags, client, cwd, json, rawArgs }) => {
    const launch = readCliAgentLaunch(flags, parseCliAgent(getRequiredStringFlag(flags, 'agent')), {
      createsWorktree: false
    })
    const project = getPresentStringFlag(flags, 'project')
    if (project && flags.has('worktree')) {
      throw new RuntimeClientError('invalid_argument', 'Choose either --project or --worktree.')
    }
    if (!project && flags.has('host')) {
      throw new RuntimeClientError('invalid_argument', '--host requires --project.')
    }
    if (client.isRemote && !project && !flags.has('worktree')) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Remote agent launch requires --worktree or --project because the client cwd cannot identify a server worktree.'
      )
    }
    const selector = flags.get('worktree')
    const current = selector === undefined || selector === 'active' || selector === 'current'
    const worktree = project
      ? await resolveLaunchProject(flags, client)
      : current
        ? await resolveCurrentWorktreeSelector(cwd, client, { agent: launch.agent })
        : await getRequiredWorktreeSelector(flags, 'worktree', cwd, client)
    const result = await launchAgentInWorkspace(
      client,
      launch,
      worktree,
      flags.get('focus') === true ? 'focused' : 'background',
      rawArgs
    )
    printResult(result, json, formatAgentLaunch)
  }
}

export async function launchAgentInWorkspace(
  client: Parameters<typeof callAgentLaunch>[0],
  launch: Parameters<typeof callAgentLaunch>[1],
  worktree: string,
  presentation: 'focused' | 'background',
  rawArgs?: readonly string[]
) {
  const capabilities = await getAgentLaunchCapabilities(client)
  if (!capabilities) {
    if (launch.operationId) {
      throw new RuntimeClientError(
        'agent_session_operation_unknown',
        'This host cannot replay the earlier launch. Return to the original execution host; do not retry without --retry-launch.'
      )
    }
    throw new RuntimeClientError(
      'incompatible_runtime',
      'This Orca host cannot start agents from the CLI. Update Orca on the execution host.'
    )
  }
  return callAgentLaunch(
    client,
    launch,
    { target: { kind: 'existing', worktree }, presentation },
    capabilities,
    rawArgs
  )
}

export async function resolveLaunchProject(
  flags: Map<string, string | boolean>,
  client: Parameters<typeof resolveProjectCreateTarget>[1]
): Promise<string> {
  const setup = await resolveProjectCreateTarget(flags, client)
  const { result } = await client.call<RuntimeWorktreeListResult>('worktree.list', {
    limit: Number.MAX_SAFE_INTEGER
  })
  const mains = result.worktrees.filter(
    (worktree) =>
      worktree.isMainWorktree && !worktree.isArchived && worktree.repoId === setup?.setup.repoId
  )
  const main =
    mains.find((worktree) => worktree.projectHostSetupId === setup?.setup.id) ??
    mains.find((worktree) => (worktree.hostId ?? 'local') === setup?.repoHostId) ??
    (mains.length === 1 && client.isRemote && !mains[0]?.hostId ? mains[0] : undefined)
  if (!main) {
    throw new RuntimeClientError(
      'invalid_argument',
      'The project has no main workspace on that host. Pass --worktree to choose a workspace directly.'
    )
  }
  return main.identity ? `identity:${main.identity.key}` : `id:${main.id}`
}
