import { PassThrough, Readable } from 'node:stream'
import { afterEach, expect, it, vi } from 'vitest'
import { AGENT_LAUNCH_RUNTIME_CAPABILITIES } from '../../shared/agent-launch/contracts/agent-launch-runtime-capability'
import { main } from '../index'
import type { RuntimeClient } from '../runtime-client'
import { RuntimeClientError } from '../runtime/types'
import { createOrcaMcpTools } from './orca-mcp-tools'
import { serveOrcaMcp } from './stdio-server'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

function fakeRuntime(replies: Record<string, unknown>) {
  const call = vi.fn(async (method: string, _params?: unknown, _options?: unknown) => {
    if (!Object.hasOwn(replies, method)) {
      throw new RuntimeClientError('method_not_found', method)
    }
    const result = replies[method]
    if (result instanceof Error) {
      throw result
    }
    return { ok: true, result }
  })
  // The MCP server uses the ordinary RuntimeClient contract through this fake RPC boundary.
  return { client: { call, isRemote: false } as unknown as RuntimeClient, call }
}

const request = (id: number, method: string, params?: object) =>
  JSON.stringify({ jsonrpc: '2.0', id, method, params })

const callTool = (id: number, name: string, args?: object) =>
  request(id, 'tools/call', { name, arguments: args })

async function exchange(client: RuntimeClient, ...frames: string[]) {
  const output = new PassThrough().setEncoding('utf8')
  const chunks: string[] = []
  output.on('data', (chunk: string) => chunks.push(chunk))
  await serveOrcaMcp(createOrcaMcpTools(client), Readable.from([`${frames.join('\n')}\n`]), output)
  return chunks.map((chunk) => JSON.parse(chunk))
}

it('negotiates stdio and advertises the Orca tools', async () => {
  const { client } = fakeRuntime({})
  const [initialized, listed] = await exchange(
    client,
    request(1, 'initialize', { protocolVersion: '2025-06-18' }),
    '{"jsonrpc":"2.0","method":"notifications/initialized"}',
    request(2, 'tools/list')
  )
  expect(initialized).toMatchObject({
    jsonrpc: '2.0',
    id: 1,
    result: { protocolVersion: '2025-06-18', capabilities: { tools: {} } }
  })
  expect(listed.result.tools.map(({ name }: { name: string }) => name)).toEqual([
    'list_agents',
    'start_agent',
    'send_to_agent',
    'wait_agent',
    'read_agent',
    'read_agent_chat',
    'list_tasks',
    'get_task'
  ])
})

it('reads the next saved chat page for the selected terminal', async () => {
  const chat = {
    handle: 'term_agent',
    source: 'transcript',
    messages: [{ role: 'assistant', text: 'Earlier reply' }],
    nextCursor: 'next',
    hasMore: false,
    warnings: []
  }
  const { client, call } = fakeRuntime({ 'terminal.readChat': { chat } })
  const [reply] = await exchange(
    client,
    callTool(1, 'read_agent_chat', { id: 'term_agent', cursor: 'prior', limit: 1 })
  )
  expect(reply.result.structuredContent).toEqual(chat)
  expect(call).toHaveBeenCalledWith('terminal.readChat', {
    terminal: 'term_agent',
    cursor: 'prior',
    limit: 1
  })
})

it('lists identified agents with a usable handle and reads and waits on that handle', async () => {
  const { client, call } = fakeRuntime({
    'terminal.list': {
      truncated: false,
      terminals: [
        {
          handle: 'term_agent',
          worktreeId: 'repo::/worktree',
          tabId: 'tab',
          leafId: 'leaf',
          preview: 'one\ntwo'
        },
        {
          handle: 'term_shell',
          worktreeId: 'repo::/worktree',
          tabId: 'shell',
          leafId: 'leaf',
          preview: '$ '
        }
      ]
    },
    'worktree.ps': {
      truncated: false,
      worktrees: [
        {
          worktreeId: 'repo::/worktree',
          repo: 'Orca',
          agents: [{ paneKey: 'tab:leaf', agentType: 'claude', state: 'working' }]
        }
      ]
    },
    'terminal.read': { terminal: { status: 'running', tail: ['two'], truncated: false } },
    'terminal.wait': {
      wait: { handle: 'term_agent', condition: 'tui-idle', satisfied: false, status: 'running' }
    }
  })
  const [listing] = await exchange(client, callTool(1, 'list_agents'))
  expect(listing.result.structuredContent).toMatchObject({
    agents: [{ id: 'term_agent', project: 'Orca', status: 'working', lastLines: ['one', 'two'] }]
  })
  const [read] = await exchange(client, callTool(2, 'read_agent', { id: 'term_agent', lines: 1 }))
  expect(read.result.structuredContent).toEqual({
    id: 'term_agent',
    status: 'running',
    lines: ['two'],
    truncated: false
  })
  expect(call).toHaveBeenCalledWith('terminal.read', { terminal: 'term_agent', limit: 1 })
  const [wait] = await exchange(client, callTool(3, 'wait_agent', { id: 'term_agent', timeout: 2 }))
  expect(wait.result.structuredContent).toMatchObject({ handle: 'term_agent', satisfied: false })
  expect(call).toHaveBeenCalledWith(
    'terminal.wait',
    { terminal: 'term_agent', for: 'tui-idle', timeoutMs: 2000 },
    { timeoutMs: 7000 }
  )
})

it('launches in the chosen project and keeps Orca’s prompt delivery receipt', async () => {
  const { client, call } = fakeRuntime({
    'projectHostSetup.list': {
      setups: [
        { id: 'setup', projectId: 'project', repoId: 'repo', hostId: 'local', setupState: 'ready' }
      ]
    },
    'worktree.list': {
      worktrees: [
        { id: 'repo::/worktree', repoId: 'repo', projectHostSetupId: 'setup', isMainWorktree: true }
      ]
    },
    'status.get': { capabilities: AGENT_LAUNCH_RUNTIME_CAPABILITIES },
    'agent.launchReplay': {
      outcome: { kind: 'terminal', handle: 'term_started' },
      worktreeId: 'repo::/worktree',
      prompt: { delivery: 'submit', outcome: 'handed-to-terminal' }
    }
  })
  const [reply] = await exchange(
    client,
    callTool(1, 'start_agent', {
      project: 'project',
      agent: 'codex',
      prompt: 'Read the brief.'
    })
  )
  expect(reply.result.structuredContent).toMatchObject({
    id: 'term_started',
    project: 'project',
    prompt: { outcome: 'handed-to-terminal' }
  })
  expect(call).toHaveBeenCalledWith(
    'agent.launchReplay',
    expect.objectContaining({
      target: { kind: 'existing', worktree: 'id:repo::/worktree' },
      agent: 'codex',
      surface: 'terminal',
      presentation: 'background',
      prompt: { text: 'Read the brief.', delivery: 'submit' }
    })
  )
})

it('submits text through guarded terminal writes and refuses to send to a shell', async () => {
  const { client, call } = fakeRuntime({
    'terminal.agentStatus': { agentStatus: { isRunningAgent: true, status: 'idle' } },
    'terminal.send': { send: { accepted: true } }
  })
  const [sent] = await exchange(
    client,
    callTool(1, 'send_to_agent', { id: 'term_agent', text: 'Read the brief.' })
  )
  expect(sent.result.structuredContent).toEqual({ id: 'term_agent', submitted: true })
  expect(call.mock.calls.filter(([method]) => method === 'terminal.send')).toEqual([
    [
      'terminal.send',
      expect.objectContaining({
        terminal: 'term_agent',
        text: '\x1b[200~Read the brief.\x1b[201~',
        requireAgentStatus: 'sendable'
      })
    ],
    [
      'terminal.send',
      expect.objectContaining({
        terminal: 'term_agent',
        enter: true,
        requireAgentStatus: 'sendable'
      })
    ]
  ])

  const shell = fakeRuntime({ 'terminal.agentStatus': { agentStatus: { isRunningAgent: false } } })
  const [refused] = await exchange(
    shell.client,
    callTool(1, 'send_to_agent', { id: 'term_shell', text: 'Read the brief.' })
  )
  expect(refused.result.isError).toBe(true)
  expect(shell.call).toHaveBeenCalledExactlyOnceWith('terminal.agentStatus', {
    terminal: 'term_shell'
  })
})

it('reads tasks from a named Run and returns an empty list when the runtime has no Runs', async () => {
  vi.stubEnv('ORCA_TERMINAL_HANDLE', undefined)
  vi.stubEnv('ORCA_AGENT_SESSION_ID', undefined)
  const empty = fakeRuntime({ 'orchestration.runList': { runs: [] } })
  const [noTasks] = await exchange(empty.client, callTool(1, 'list_tasks'))
  expect(noTasks.result.structuredContent).toEqual({ tasks: [], count: 0 })
  const task = { id: 'task_1', status: 'completed', spec: 'Review the patch.', result: 'Reviewed.' }
  const { client, call } = fakeRuntime({
    'orchestration.taskList': { runId: 'run_1', tasks: [task], count: 1 }
  })
  const [list] = await exchange(client, callTool(2, 'list_tasks', { run: 'run_1' }))
  expect(list.result.structuredContent).toMatchObject({ tasks: [{ id: 'task_1' }] })
  const [detail] = await exchange(client, callTool(3, 'get_task', { id: 'task_1', run: 'run_1' }))
  expect(detail.result.structuredContent).toEqual({ task })
  expect(call.mock.calls).toEqual([
    ['orchestration.taskList', { run: 'run_1', brief: true }],
    ['orchestration.taskList', { run: 'run_1', brief: false }]
  ])
})

it('prints an installable config from the real CLI without opening a runtime', async () => {
  vi.stubEnv('ORCA_CLI_COMMAND', '/tools/orca')
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  await main(['mcp', '--print-config'])
  const printed = log.mock.calls[0]?.[0] as string
  expect(JSON.parse(printed)).toEqual({
    mcpServers: { orca: { command: '/tools/orca', args: ['mcp'] } }
  })
})
