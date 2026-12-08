import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import { z } from 'zod'
import { readOrcaCliVersion } from '../cli-version'
import { RuntimeClientError } from '../runtime/types'

type Tools = Record<
  string,
  {
    description: string
    inputSchema: object
    annotations: { readOnlyHint: boolean }
    run: (args: unknown) => Promise<object>
  }
>

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const messageSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number().int()]).optional(),
  method: z.string(),
  params: z
    .object({
      protocolVersion: z.string().optional(),
      name: z.string().optional(),
      arguments: z.unknown().optional()
    })
    .optional()
})

function textContent(value: object) {
  return [{ type: 'text', text: JSON.stringify(value) }]
}

async function callTool(tools: Tools, params: z.output<typeof messageSchema>['params']) {
  try {
    const name = params?.name
    const selected = name && Object.hasOwn(tools, name) ? tools[name] : undefined
    if (!selected) {
      throw new RuntimeClientError('unknown_tool', `Unknown tool: ${name ?? '(missing name)'}`)
    }
    const args = params?.arguments
    const value = await selected.run(args === undefined ? {} : args)
    return { structuredContent: value, content: textContent(value) }
  } catch (error) {
    return {
      isError: true,
      content: textContent({
        message: error instanceof Error ? error.message : String(error),
        ...(error instanceof RuntimeClientError ? { code: error.code, data: error.data } : {})
      })
    }
  }
}

async function respond(tools: Tools, line: string) {
  const error = (code: number, message: string, id: string | number | null = null) => ({
    jsonrpc: '2.0',
    id,
    error: { code, message }
  })
  let raw: unknown
  try {
    raw = JSON.parse(line)
  } catch {
    return error(-32700, 'Parse error')
  }
  const parsed = messageSchema.safeParse(raw)
  if (!parsed.success) {
    return error(-32600, 'Invalid request')
  }
  const { id, method, params } = parsed.data
  if (id === undefined) {
    return undefined
  }
  const reply = (result: object) => ({ jsonrpc: '2.0', id, result })
  switch (method) {
    case 'initialize': {
      const requested = params?.protocolVersion
      return reply({
        protocolVersion: requested && VERSIONS.includes(requested) ? requested : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'orca', version: readOrcaCliVersion() ?? '0.0.0' }
      })
    }
    case 'ping':
      return reply({})
    case 'tools/list':
      return reply({
        tools: Object.entries(tools).map(([name, { description, inputSchema, annotations }]) => ({
          name,
          description,
          inputSchema,
          annotations
        }))
      })
    case 'tools/call':
      return reply(await callTool(tools, params))
    default:
      return error(-32601, 'Method not found', id)
  }
}

export async function serveOrcaMcp(tools: Tools, input: Readable, output: Writable) {
  const lines = createInterface({ input, crlfDelay: Infinity })
  const pending = new Set<Promise<void>>()
  for await (const line of lines) {
    const reply = respond(tools, line).then((response) => {
      if (response) {
        output.write(`${JSON.stringify(response)}\n`)
      }
    })
    pending.add(reply)
    void reply.then(() => pending.delete(reply))
  }
  await Promise.all(pending)
}
