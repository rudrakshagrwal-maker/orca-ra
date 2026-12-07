import { setTimeout as delay } from 'node:timers/promises'
import type {
  RuntimeTerminalAgentStatus,
  RuntimeTerminalRead,
  RuntimeTerminalShow
} from '../../shared/runtime-terminal-contracts'
import type { RuntimeWorktreePsResult } from '../../shared/runtime-worktree-contracts'
import type { CommandHandler, HandlerContext } from '../dispatch'
import {
  getOptionalPositiveIntegerFlag,
  getPresentStringFlag,
  getRequiredStringFlag
} from '../flags'
import { printResult } from '../format'
import { RuntimeClientError, type RuntimeRpcSuccess } from '../runtime/types'
import { getTerminalHandle } from '../selectors'

type AgentInspection = RuntimeRpcSuccess<{ agent: { state: string | null; reason: string } }>

async function poll<T>(
  timeoutMs: number,
  read: (remainingMs: number) => Promise<T>,
  done: (sample: T) => boolean
): Promise<T> {
  const limit = performance.now() + timeoutMs
  let remaining = timeoutMs
  while (true) {
    const sample = await read(remaining)
    remaining = Math.ceil(limit - performance.now())
    if (done(sample) || remaining <= 0) return sample
    await delay(Math.min(remaining, 250))
    remaining = Math.max(1, Math.ceil(limit - performance.now()))
  }
}

export async function waitForTerminalMatch(context: HandlerContext): Promise<void> {
  const { flags, client, cwd, json } = context
  if (flags.has('for'))
    throw new RuntimeClientError('invalid_argument', 'Use either --for or --match.')
  const pattern = getRequiredStringFlag(flags, 'match')
  const timeoutMs = getOptionalPositiveIntegerFlag(flags, 'timeout-ms') ?? 30_000
  let regex: RegExp
  try {
    regex = new RegExp(pattern)
  } catch {
    throw new RuntimeClientError('invalid_argument', 'Invalid regular expression for --match.')
  }
  const terminal = await getTerminalHandle(flags, cwd, client)
  const response = await poll(
    timeoutMs,
    (remaining) =>
      client.call<{ terminal: RuntimeTerminalRead }>(
        'terminal.read',
        { terminal, limit: 200 },
        { timeoutMs: remaining + 1000 }
      ),
    ({ result }) =>
      result.terminal.status === 'exited' || regex.test(result.terminal.tail.join('\n'))
  )
  const match = regex.exec(response.result.terminal.tail.join('\n'))?.[0] ?? null
  const wait = {
    handle: terminal,
    satisfied: match !== null,
    match,
    status: response.result.terminal.status
  }
  printResult(
    { ...response, result: { wait } },
    json,
    () => match ?? `No match (${wait.status === 'exited' ? 'terminal exited' : 'timed out'}).`
  )
  if (!wait.satisfied) process.exitCode = 1
}

async function inspectAgent(context: HandlerContext, terminal: string, timeoutMs?: number) {
  const options = timeoutMs === undefined ? undefined : { timeoutMs: timeoutMs + 1000 }
  const [statusReply, showReply] = await Promise.all([
    context.client.call<{ agentStatus: RuntimeTerminalAgentStatus }>(
      'terminal.agentStatus',
      { terminal },
      options
    ),
    context.client.call<{ terminal: RuntimeTerminalShow }>('terminal.show', { terminal }, options)
  ])
  const details = showReply.result.terminal
  const status = statusReply.result.agentStatus
  const state = details.exitCause ? 'exited' : details.agentWait ? 'permission' : status.status
  const reason = details.exitCause
    ? 'Orca recorded the terminal process exiting.'
    : details.agentWait
      ? `Orca observed an interactive wait via ${details.agentWait.source}.`
      : state
        ? `Orca’s agent status detector reports ${state}.`
        : 'Orca has no current state for an agent in this pane.'
  return {
    ...statusReply,
    result: {
      agent: {
        ...status,
        state,
        reason,
        identity: details.agentIdentity ?? null,
        interactiveWait: details.agentWait ?? null,
        exitCause: details.exitCause ?? null
      }
    }
  } satisfies RuntimeRpcSuccess<unknown>
}

function readPaneTarget(context: HandlerContext): string | undefined {
  const pane = getPresentStringFlag(context.flags, 'pane')
  if (pane && context.flags.has('terminal')) {
    throw new RuntimeClientError('invalid_argument', 'Choose either --pane or --terminal.')
  }
  return pane
}

async function inspectAgentRow(context: HandlerContext, pane: string, timeoutMs?: number) {
  const options = timeoutMs === undefined ? undefined : { timeoutMs: timeoutMs + 1000 }
  const response = await context.client.call<RuntimeWorktreePsResult>(
    'worktree.ps',
    { limit: Number.MAX_SAFE_INTEGER },
    options
  )
  const worktree = response.result.worktrees.find(({ agents }) =>
    agents.some(({ paneKey }) => paneKey === pane)
  )
  const row = worktree?.agents.find(({ paneKey }) => paneKey === pane)
  if (!row)
    return {
      ...response,
      result: {
        agent: { paneKey: pane, state: null, reason: 'The pane has no current Orca agent row.' }
      }
    }
  const {
    state,
    agentType,
    mainAgent,
    activity,
    stateStartedAt,
    updatedAt,
    workingMode,
    interrupted
  } = row
  const reason = mainAgent?.outcome
    ? `The last turn ended with ${mainAgent.outcome}.`
    : workingMode
      ? `Orca reports ${workingMode} work in this pane.`
      : `Orca’s workspace agent row reports ${state}.`
  return {
    ...response,
    result: {
      agent: {
        paneKey: pane,
        worktreeId: worktree?.worktreeId,
        state,
        reason,
        agentType,
        stateStartedAt,
        updatedAt,
        mainAgent,
        activity,
        interrupted
      }
    }
  }
}

export const AGENT_INSPECTION_HANDLERS: Record<string, CommandHandler> = {
  'agent list': async ({ client, flags, json }) => {
    const response = await client.call<RuntimeWorktreePsResult>('worktree.ps', {
      limit: Number.MAX_SAFE_INTEGER
    })
    const agents = response.result.worktrees.flatMap(({ worktreeId, agents: rows }) =>
      rows.map(({ paneKey, state, agentType, conversationName }) => ({
        paneKey,
        state,
        agentType,
        conversationName,
        worktreeId
      }))
    )
    printResult(
      {
        ...response,
        result: {
          agents,
          hostScope: response.result.hostScope,
          truncated: response.result.truncated
        }
      },
      json,
      (value) =>
        value.agents
          .map((agent) =>
            flags.has('quiet')
              ? agent.paneKey
              : `${agent.paneKey}\t${agent.state}\t${agent.conversationName ?? agent.agentType ?? ''}`
          )
          .join('\n')
    )
  },
  'agent explain': async (context) => {
    const pane = readPaneTarget(context)
    const result: AgentInspection = pane
      ? await inspectAgentRow(context, pane)
      : await inspectAgent(
          context,
          await getTerminalHandle(context.flags, context.cwd, context.client)
        )
    printResult(result, context.json, ({ agent }) => `${agent.state ?? 'unknown'}: ${agent.reason}`)
  },
  'agent wait': async (context) => {
    const requested = getRequiredStringFlag(context.flags, 'until')
    const pane = readPaneTarget(context)
    const until = pane
      ? requested === 'idle'
        ? 'done'
        : requested === 'permission'
          ? 'blocked'
          : requested
      : requested === 'blocked'
        ? 'permission'
        : requested === 'done'
          ? 'idle'
          : requested
    const validStates = pane
      ? ['working', 'blocked', 'waiting', 'done']
      : ['working', 'permission', 'idle', 'exited']
    if (!validStates.includes(until)) {
      throw new RuntimeClientError(
        'invalid_argument',
        `--until must be one of ${validStates.join(', ')} for this target.`
      )
    }
    const timeoutMs = getOptionalPositiveIntegerFlag(context.flags, 'timeout-ms') ?? 30_000
    const terminal = pane
      ? null
      : await getTerminalHandle(context.flags, context.cwd, context.client)
    if (terminal && until === 'exited') {
      const result = await context.client.call<{ wait: { satisfied: boolean } }>(
        'terminal.wait',
        { terminal, for: 'exit', timeoutMs },
        { timeoutMs: timeoutMs + 5000 }
      )
      printResult(result, context.json, ({ wait }) =>
        wait.satisfied ? 'exited' : 'Timed out waiting for exit.'
      )
      if (!result.result.wait.satisfied) process.exitCode = 1
      return
    }
    const result = await poll(
      timeoutMs,
      (remaining): Promise<AgentInspection> =>
        pane
          ? inspectAgentRow(context, pane, remaining)
          : inspectAgent(context, terminal!, remaining),
      ({ result: { agent } }) => agent.state === until || agent.state === 'exited'
    )
    const satisfied = result.result.agent.state === until
    printResult(
      { ...result, result: { ...result.result, until, satisfied } },
      context.json,
      ({ agent }) =>
        satisfied
          ? `${agent.state}: ${agent.reason}`
          : `Did not reach ${until}. Last state: ${agent.state ?? 'unknown'}.`
    )
    if (!satisfied) process.exitCode = 1
  }
}
