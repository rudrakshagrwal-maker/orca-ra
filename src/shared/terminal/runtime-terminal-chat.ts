export type RuntimeTerminalChatMessage = { role: 'user' | 'assistant'; text: string }

export type RuntimeTerminalChatPage = {
  handle: string
  source: 'transcript'
  messages: RuntimeTerminalChatMessage[]
  nextCursor: string
  hasMore: boolean
  touchedFiles?: string[]
  warnings: string[]
}
