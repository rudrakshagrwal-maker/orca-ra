import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { writeCodexHistoryFixture } from '../../../../native-chat/agent-session-journal/history-import/codex-history-test-fixture'
import { resolveSessionFilePath } from '../../../../native-chat/session-file-resolver'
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
  const runtime = { getExactWorkerProviderSession: vi.fn().mockReturnValue(session) }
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
  runtime.getExactWorkerProviderSession.mockReturnValue({
    ...session,
    processIncarnation: 'changed'
  })
  await expect(readTerminalChat(runtime, 'term_first', first.nextCursor)).rejects.toMatchObject({
    code: 'source_changed'
  })
})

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
  const runtime = { getExactWorkerProviderSession: () => terminalSession('codex', newer.filePath) }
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
