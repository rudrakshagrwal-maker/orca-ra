import { createHash } from 'node:crypto'
import { basename, dirname } from 'node:path'
import type { NativeChatMessage } from '../../../../../shared/native-chat/native-chat-types'
import type {
  RuntimeTerminalChatMessage,
  RuntimeTerminalChatPage
} from '../../../../../shared/terminal/runtime-terminal-chat'
import { isWslHookRelayConnectionId } from '../../../../../shared/wsl-hook-relay-contract'
import { asRecord, parseJsonObject } from '../../../../ai-vault/session-scanner-values'
import { readCodexLocalHistory } from '../../../../native-chat/codex-local-history'
import { resolveSessionFilePath } from '../../../../native-chat/session-file-resolver'
import { nativeChatLineDecoderForAgent } from '../../../../native-chat/transcript-tail-reader'
import type { OrcaRuntimeService } from '../../../orca-runtime'
import { replaceDispatchCapabilities } from '../../../orchestration/terminal-authority/views/worker-terminal-redaction'
import {
  createWorkerOutputSourceIdentity,
  decodeWorkerOutputCursor,
  encodeWorkerOutputCursor
} from '../../../orchestration/workers/transcripts/worker-output-cursor'
import { readForwardLocalWorkerTranscriptPage } from '../../../orchestration/workers/transcripts/worker-transcript-local-read'

const PAGE_BYTES = 3 * 1024 * 1024

function chatError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code })
}

function sourceChanged(): Error {
  return chatError(
    'source_changed',
    'This tab’s chat changed. Start a new read without the cursor.'
  )
}

function chatMessage(message: NativeChatMessage | null): RuntimeTerminalChatMessage | null {
  if (!message || (message.role !== 'user' && message.role !== 'assistant')) {
    return null
  }
  const text = message.blocks
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('\n\n')
  return text ? { role: message.role, text: replaceDispatchCapabilities(text).value } : null
}

export async function readTerminalChat(
  runtime: Pick<OrcaRuntimeService, 'getTerminalChatProviderSession'>,
  terminal: string,
  cursor: string | undefined,
  limit = 40,
  handoff = false
): Promise<RuntimeTerminalChatPage> {
  const scope = `terminal:${terminal}`
  let previous: ReturnType<typeof decodeWorkerOutputCursor>
  try {
    previous = decodeWorkerOutputCursor(cursor, scope)
  } catch {
    throw chatError('cursor_invalid', 'Use a chat cursor returned for this same terminal.')
  }
  if (previous && (previous.source !== 'transcript' || !previous.boundaryCheckpoint)) {
    throw chatError('cursor_invalid', 'Use a chat cursor returned for this same terminal.')
  }
  const session = await runtime.getTerminalChatProviderSession(terminal)
  const decode = session && nativeChatLineDecoderForAgent(session.agent)
  if (!session || !decode) {
    if (previous) {
      throw sourceChanged()
    }
    throw chatError(
      'transcript_unavailable',
      'Orca has no verified Codex or Claude chat for this tab.'
    )
  }
  if (
    session.connectionId &&
    (!isWslHookRelayConnectionId(session.connectionId) || !session.wslDistro)
  ) {
    throw chatError(
      'transcript_unavailable',
      'Read this chat from Orca on the terminal’s execution host.'
    )
  }
  const file = await resolveSessionFilePath(session.agent, session.providerSession.id, {
    transcriptPath: session.providerSession.transcriptPath,
    wslDistro: session.wslDistro
  })
  if (!file) {
    if (previous) {
      throw sourceChanged()
    }
    throw chatError(
      'transcript_unavailable',
      'The verified chat for this tab has no readable transcript.'
    )
  }
  const touched = new Set<string>()
  function recordFile(path: unknown): void {
    if (typeof path === 'string' && path.length <= 1024 && touched.size < 200) {
      touched.add(path)
    }
  }
  const read = (line: string, id: string) => {
    const message = decode?.(line, id) ?? null
    if (handoff && message?.role === 'assistant') {
      for (const block of message.blocks) {
        if (block.type !== 'tool-call') {
          continue
        }
        const input = asRecord(block.input)
        if (/^(Edit|Write|MultiEdit|NotebookEdit)$/i.test(block.name)) {
          recordFile(input?.file_path ?? input?.notebook_path)
        }
        if (block.name.endsWith('apply_patch') && typeof block.input === 'string') {
          for (const match of block.input.matchAll(
            /^\*{3} (?:Add File|Update File|Delete File|Move to): (.+)$/gm
          )) {
            recordFile(match[1])
          }
        }
      }
    }
    return message
  }
  const offset = previous?.position ?? 0
  const checkpoint = previous?.boundaryCheckpoint ?? undefined
  const page =
    session.agent === 'codex'
      ? await readCodexChatPage(file, read, offset, checkpoint, limit, handoff)
      : await readForwardLocalWorkerTranscriptPage(
          file,
          offset,
          limit,
          (line, id) => {
            const record = parseJsonObject(line)
            const messageData = asRecord(record?.message)
            if (record?.type === 'assistant' && Array.isArray(messageData?.content)) {
              messageData.content = messageData.content.filter(
                (block) => asRecord(block)?.type !== 'thinking'
              )
              line = JSON.stringify(record)
            }
            const decoded = read(line, id)
            const message = chatMessage(decoded)
            return decoded && message
              ? {
                  id,
                  role: message.role,
                  blocks: [{ type: 'text', text: message.text }],
                  timestamp: null,
                  source: 'transcript'
                }
              : null
          },
          checkpoint,
          PAGE_BYTES
        )
  if (!page.ok) {
    if (page.reason === 'source_changed') {
      throw sourceChanged()
    }
    throw chatError('transcript_unavailable', 'The verified chat for this tab could not be read.')
  }
  const sourceIdentity = createWorkerOutputSourceIdentity([
    session.paneKey,
    session.processIncarnation,
    session.agent,
    session.connectionId ?? 'local',
    session.providerSession.id,
    file,
    page.sourceFingerprint
  ])
  const current = await runtime.getTerminalChatProviderSession(terminal)
  if (
    (previous && previous.sourceIdentity !== sourceIdentity) ||
    !current ||
    current.paneKey !== session.paneKey ||
    current.processIncarnation !== session.processIncarnation ||
    current.agent !== session.agent ||
    current.connectionId !== session.connectionId ||
    current.wslDistro !== session.wslDistro ||
    current.providerSession.id !== session.providerSession.id ||
    current.providerSession.transcriptPath !== session.providerSession.transcriptPath
  ) {
    throw sourceChanged()
  }
  return {
    handle: terminal,
    source: 'transcript',
    messages: page.messages.flatMap((item) => {
      const message = chatMessage(item)
      return message ? [message] : []
    }),
    nextCursor: encodeWorkerOutputCursor(
      scope,
      'transcript',
      sourceIdentity,
      page.nextOffset,
      page.boundaryCheckpoint
    ),
    hasMore: page.limited,
    ...(handoff ? { touchedFiles: [...touched] } : {}),
    warnings: page.warnings
  }
}

async function readCodexChatPage(
  file: string,
  decode: NonNullable<ReturnType<typeof nativeChatLineDecoderForAgent>>,
  offset: number,
  expectedCheckpoint: string | undefined,
  limit: number,
  handoff: boolean
) {
  const hash = createHash('sha256')
  const messages: NativeChatMessage[] = []
  const pageFull = new Error('chat page full')
  let nextOffset = 0
  let bytes = 0
  let limited = false
  let lastTextEvent: string | undefined
  try {
    await readCodexLocalHistory({
      filePath: file,
      roots: codexHistoryRoots(file),
      visit(line, id) {
        const decoded = decode(line, id)
        const message = chatMessage(decoded)
        if (!decoded || !message) {
          return
        }
        const serialized = JSON.stringify(message)
        // Legacy rollouts emit the same chat as both a message event and a response item.
        const record = JSON.parse(line) as { type?: string; payload?: { type?: string } }
        const kind =
          record.type === 'event_msg' && record.payload?.type === 'item_completed'
            ? 'item_completed'
            : record.type
        const opposite =
          kind === 'response_item' ? 'event_msg' : kind === 'event_msg' ? 'response_item' : null
        if (opposite && lastTextEvent === `${opposite}:${serialized}`) {
          lastTextEvent = undefined
          return
        }
        lastTextEvent = `${kind}:${serialized}`
        if (
          nextOffset === offset &&
          expectedCheckpoint &&
          hash.copy().digest('base64url') !== expectedCheckpoint
        ) {
          throw sourceChanged()
        }
        if (nextOffset >= offset) {
          const size = Buffer.byteLength(serialized) + 1
          if (handoff) {
            if (messages.length >= limit) {
              messages.shift()
            }
          } else if (
            messages.length >= limit ||
            (messages.length > 0 && bytes + size > PAGE_BYTES)
          ) {
            throw pageFull
          }
          bytes += size
          messages.push(
            handoff
              ? { ...decoded, blocks: [{ type: 'text', text: message.text.slice(-4096) }] }
              : decoded
          )
        }
        hash.update(serialized).update('\n')
        nextOffset++
      }
    })
  } catch (error) {
    if (error !== pageFull) {
      throw error
    }
    limited = true
  }
  const boundaryCheckpoint = hash.digest('base64url')
  if (
    nextOffset < offset ||
    (nextOffset === offset && expectedCheckpoint && boundaryCheckpoint !== expectedCheckpoint)
  ) {
    throw sourceChanged()
  }
  return {
    ok: true as const,
    messages,
    nextOffset,
    boundaryCheckpoint,
    sourceFingerprint: 'codex-history',
    limited,
    warnings: []
  }
}

function codexHistoryRoots(file: string): string[] {
  for (let path = dirname(file); path !== dirname(path); path = dirname(path)) {
    if (basename(path) === 'sessions' || basename(path) === 'archived_sessions') {
      return [path]
    }
  }
  return []
}
