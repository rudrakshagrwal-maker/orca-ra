import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { writeCodexHistoryFixture } from '../../../../native-chat/agent-session-journal/history-import/codex-history-test-fixture'
import { resolveSessionFilePath } from '../../../../native-chat/session-file-resolver'
import { OrcaRuntimeWithGetTerminalInteractiveWait } from '../../../terminal/wait/terminal-interactive-wait'
import { readTerminalChat } from './terminal-chat-read'

vi.mock('../../../../native-chat/session-file-resolver', () => ({
  resolveSessionFilePath: vi.fn()
}))

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((path) => rm(path, { recursive: true, force: true })))
})

async function fixtureRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'orca-terminal-chat-'))
  roots.push(root)
  return root
}

function terminalSession(agent: 'claude' | 'codex', path: string) {
  return {
    paneKey: 'tab:leaf',
    processIncarnation: 'incarnation',
    connectionId: null,
    observedAt: Date.now(),
    agent,
    providerSession: { key: 'session_id' as const, id: 'provider-id', transcriptPath: path }
  }
}

it('pages Claude text from the start and rejects an unrelated tab or a changed session', async () => {
  const file = join(await fixtureRoot(), 'claude.jsonl')
  const long = 'a'.repeat(3500)
  await writeFile(
    file,
    `${[
      { type: 'user', uuid: 'one', message: { role: 'user', content: 'First question' } },
      {
        type: 'assistant',
        uuid: 'two',
        message: {
          role: 'assistant',
          content: [
            { type: 'thinking', thinking: 'hidden' },
            { type: 'tool_use', name: 'Edit', id: 'edit', input: { file_path: 'source.ts' } },
            { type: 'text', text: long }
          ]
        }
      }
    ]
      .map((record) => JSON.stringify(record))
      .join('\n')}\n`
  )
  vi.mocked(resolveSessionFilePath).mockResolvedValue(file)
  const session = terminalSession('claude', file)
  const runtime = { getTerminalChatProviderSession: vi.fn().mockReturnValue(session) }
  const first = await readTerminalChat(runtime, 'term_first', undefined, 1)
  expect(first.messages).toEqual([{ role: 'user', text: 'First question' }])
  expect(first.hasMore).toBe(true)
  const last = await readTerminalChat(runtime, 'term_first', first.nextCursor, 1)
  expect(last.messages).toEqual([{ role: 'assistant', text: long }])
  expect(last.hasMore).toBe(false)
  const context = await readTerminalChat(runtime, 'term_first', undefined, 20, true)
  expect(context.touchedFiles).toEqual(['source.ts'])
  expect(context.messages.map((message) => message.text)).toEqual(['First question', long])

  await expect(readTerminalChat(runtime, 'term_other', first.nextCursor)).rejects.toMatchObject({
    code: 'cursor_invalid'
  })
  runtime.getTerminalChatProviderSession.mockReturnValue({
    ...session,
    processIncarnation: 'changed'
  })
  await expect(readTerminalChat(runtime, 'term_first', first.nextCursor)).rejects.toMatchObject({
    code: 'source_changed'
  })
})

it.each(['codex', 'claude'] as const)(
  'reads only the current pane resume identity for %s chat and handoff',
  async (agent) => {
    const store = join(await fixtureRoot(), 'sessions')
    await mkdir(store)
    const id = '11111111-1111-4111-8111-111111111111'
    const file =
      agent === 'codex'
        ? (await writeCodexHistoryFixture(store, id, ['Resume'])).filePath
        : join(store, 'claude.jsonl')
    if (agent === 'claude') {
      await writeFile(
        file,
        `${JSON.stringify({ type: 'user', uuid: 'u', message: { role: 'user', content: 'Resume' } })}\n`
      )
    }
    const row = {
      paneKey: 'tab:leaf',
      providerSessionOnly: true,
      agentType: agent,
      receivedAt: 40,
      connectionId: null,
      providerSession: { key: 'session_id', id }
    }
    const identity = {
      kind: 'observed',
      terminalHandle: 'term_chat',
      processIncarnation: 'incarnation'
    }
    const rows = vi.fn().mockReturnValue([row])
    const runtime = Object.assign(
      Object.create(OrcaRuntimeWithGetTerminalInteractiveWait.prototype),
      {
        readLaunchedAgentForeground: vi.fn().mockResolvedValue('shell'),
        restoredOrchestrationAuthorityByPtyId: new Map(),
        getTerminalPaneKey: () => 'tab:leaf',
        getTerminalProcessIncarnation: () => 'incarnation',
        getTerminalAgentStatusPtyId: () => 'pty',
        ptysById: new Map([
          [
            'pty',
            { connectionId: null, launchToken: 'current', providerGenerationResetAtEpochMs: 30 }
          ]
        ]),
        wslDistroByPtyId: new Map(),
        getAgentStatusSnapshotFn: () => [],
        getAgentProviderSessionRowsForPaneFn: rows,
        readObservedAgentStatusPaneIdentityFn: vi.fn().mockReturnValue(identity)
      }
    )
    vi.mocked(resolveSessionFilePath).mockResolvedValue(file)
    expect(runtime.getExactWorkerProviderSession('term_chat', 0)).toBeNull()
    const read = (handoff = false) => readTerminalChat(runtime, 'term_chat', undefined, 20, handoff)
    for (const handoff of [false, true]) {
      expect((await read(handoff)).messages[0]).toEqual({ role: 'user', text: 'Resume' })
    }
    const pty = runtime.ptysById.get('pty')
    for (const handoff of [false, true]) {
      runtime.readLaunchedAgentForeground.mockResolvedValueOnce('agent')
      await expect.soft(read(handoff)).rejects.toMatchObject({ code: 'transcript_unavailable' })
      runtime.readLaunchedAgentForeground
        .mockResolvedValueOnce('shell')
        .mockResolvedValueOnce('unknown')
      await expect.soft(read(handoff)).rejects.toMatchObject({ code: 'source_changed' })
    }
    pty.foregroundAgent = agent
    for (const handoff of [false, true]) {
      await expect.soft(read(handoff)).rejects.toMatchObject({ code: 'transcript_unavailable' })
    }
    rows.mockReturnValue([{ ...row, observation: { origin: 'launch' } }])
    expect((await read()).messages[0]?.text).toBe('Resume')
    pty.wslDistro = 'Ubuntu'
    expect(await runtime.getTerminalChatProviderSession('term_chat')).toBeNull()
    rows.mockReturnValue([
      { ...row, observation: { origin: 'launch' }, connectionId: 'wsl:Ubuntu' }
    ])
    expect((await runtime.getTerminalChatProviderSession('term_chat'))?.wslDistro).toBe('Ubuntu')
    pty.wslDistro = undefined
    pty.foregroundAgent = null
    rows.mockReturnValue([row])
    rows.mockReturnValueOnce([row, row])
    await expect(read()).rejects.toMatchObject({ code: 'transcript_unavailable' })
    runtime.readObservedAgentStatusPaneIdentityFn.mockReturnValueOnce({ kind: 'unobserved' })
    await expect(read()).rejects.toMatchObject({ code: 'transcript_unavailable' })
    rows.mockReturnValue([{ ...row, providerSessionOnly: false, launchToken: 'current' }])
    expect((await read()).messages[0]?.text).toBe('Resume')
    rows.mockReturnValue([row])
    for (const wrong of [
      { worktreeId: 'other' },
      { evidenceObservedAt: 10 },
      { paneKey: 'other:leaf' },
      { connectionId: 'ssh' },
      { launchToken: 'old' },
      { receivedAt: 20 }
    ]) {
      rows.mockReturnValueOnce([{ ...row, ...wrong }])
      await expect(read()).rejects.toMatchObject({ code: 'transcript_unavailable' })
    }
    runtime.readObservedAgentStatusPaneIdentityFn.mockReturnValueOnce({
      ...identity,
      processIncarnation: 'old'
    })
    await expect(read()).rejects.toMatchObject({ code: 'transcript_unavailable' })
    rows.mockReturnValueOnce([row]).mockReturnValueOnce([])
    await expect(read(true)).rejects.toMatchObject({ code: 'source_changed' })
  }
)

it.each([true, false])(
  'binds a restored Codex chat only to its reattached process and saved session (launch marker %s)',
  async (marked) => {
    const paneKey = 'tab:11111111-1111-4111-8111-111111111111'
    const providerSession = { key: 'session_id', id: 'resumed' }
    const receipt = {
      terminalHandle: 'term_chat',
      processIncarnation: 'pty:original',
      ptyId: 'pty',
      paneKey,
      worktreeId: 'wt',
      hostScope: { kind: 'local', hostId: 'local' }
    }
    const row = {
      paneKey,
      worktreeId: 'wt',
      agentType: 'codex',
      providerSessionOnly: true,
      providerSession,
      receivedAt: 60,
      connectionId: null,
      ...(marked ? { observation: { origin: 'launch' } } : {})
    }
    const saved = { paneKey, worktreeId: 'wt', agent: 'codex', providerSession, origin: 'live' }
    const pty = {
      ptyId: 'pty',
      incarnationId: 'original',
      worktreeId: 'wt',
      connected: true,
      connectionId: null,
      launchAgent: 'codex'
    }
    const receipts = new Map([['pty', receipt]])
    const runtime = Object.assign(
      Object.create(OrcaRuntimeWithGetTerminalInteractiveWait.prototype),
      {
        getTerminalPaneKey: () => paneKey,
        getTerminalProcessIncarnation: () => 'pty:original',
        getTerminalAgentStatusPtyId: () => 'pty',
        ptysById: new Map([['pty', pty]]),
        wslDistroByPtyId: new Map(),
        restoredOrchestrationAuthorityByPtyId: receipts,
        getAgentProviderSessionRowsForPaneFn: () => [row],
        readObservedAgentStatusPaneIdentityFn: () => ({ kind: 'unobserved' }),
        getWorkspaceSessionForWorktree: () => ({
          sleepingAgentSessionsByPaneKey: { [paneKey]: saved }
        })
      }
    )
    const read = () => runtime.getTerminalChatProviderSession('term_chat')
    runtime.readLaunchedAgentForeground = async () => 'agent'
    if (!marked) {
      expect.soft(await read()).toBeNull()
    }
    Object.assign(pty, { launchEvidence: { kind: 'gone', incarnationId: 'original' } })
    expect.soft(await read()).toBeNull()
    Object.assign(pty, {
      launchEvidence: {
        kind: 'held',
        incarnationId: 'original',
        agent: 'codex',
        config: {},
        token: 'launch'
      }
    })
    Object.assign(pty, { foregroundAgent: 'claude' })
    expect.soft(await read()).toBeNull()
    Object.assign(pty, { foregroundAgent: null })
    runtime.readLaunchedAgentForeground = async () => 'shell'
    expect.soft(await read()).toBeNull()
    runtime.readLaunchedAgentForeground = async () => 'agent'
    expect.soft(await read()).toMatchObject({ processIncarnation: 'pty:original', providerSession })
    for (const change of [
      { terminalHandle: 'another' },
      { ptyId: 'another' },
      { worktreeId: 'another' },
      { paneKey: 'another' },
      { processIncarnation: 'pty:another' },
      { hostScope: { kind: 'wsl', hostId: 'local', distro: 'Ubuntu' } }
    ]) {
      receipts.set('pty', { ...receipt, ...change })
      expect(await read()).toBeNull()
    }
    receipts.set('pty', receipt)
    Object.assign(pty, {
      savedTerminalLaunchResult: {
        incarnationId: 'original',
        result: { resumeProviderSession: { ...providerSession, id: 'unrelated' } }
      }
    })
    expect(await read()).toBeNull()
    Object.assign(pty, {
      savedTerminalLaunchResult: undefined,
      launchAgent: null,
      foregroundAgent: null
    })
    if (!marked) {
      runtime.readLaunchedAgentForeground = async () => 'agent'
      await expect.soft(read()).resolves.toBeNull()
    }
    saved.providerSession = { ...providerSession, id: 'unrelated' }
    expect(await read()).toBeNull()
  }
)

it('reads the full Codex conversation across inherited history without mirrored copies', async () => {
  const store = join(await fixtureRoot(), 'sessions')
  await mkdir(store)
  const older = await writeCodexHistoryFixture(store, '11111111-1111-4111-8111-111111111111', [
    'Earlier'
  ])
  const newer = await writeCodexHistoryFixture(
    store,
    '22222222-2222-4222-8222-222222222222',
    ['Later'],
    older.position
  )
  vi.mocked(resolveSessionFilePath).mockResolvedValue(newer.filePath)
  const runtime = {
    getTerminalChatProviderSession: async () => terminalSession('codex', newer.filePath)
  }
  const first = await readTerminalChat(runtime, 'term_chat', undefined, 2)
  const second = await readTerminalChat(runtime, 'term_chat', first.nextCursor, 2)
  const tail = await readTerminalChat(runtime, 'term_chat', undefined, 2, true)
  expect(tail.messages.map((message) => message.text)).toEqual(['Later', 'Later answer'])
  expect(first.hasMore).toBe(true)
  expect(second.hasMore).toBe(false)
  expect([...first.messages, ...second.messages].map(({ text }) => text)).toEqual([
    'Earlier',
    'Earlier answer',
    'Later',
    'Later answer'
  ])
})
