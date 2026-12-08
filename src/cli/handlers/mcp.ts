import type { CommandHandler } from '../dispatch'
import { getPresentStringFlag } from '../flags'
import { createOrcaMcpTools } from '../mcp/orca-mcp-tools'
import { serveOrcaMcp } from '../mcp/stdio-server'
import { resolveOrchestrationCliExecutable } from '../runtime/orchestration-recovery-command'

export const MCP_HANDLERS: Record<string, CommandHandler> = {
  mcp: async ({ client, flags }) => {
    if (flags.has('print-config')) {
      const environment = getPresentStringFlag(flags, 'environment')
      const args = environment ? ['mcp', '--environment', environment] : ['mcp']
      console.log(
        JSON.stringify(
          { mcpServers: { orca: { command: resolveOrchestrationCliExecutable(), args } } },
          null,
          2
        )
      )
      return
    }
    await serveOrcaMcp(createOrcaMcpTools(client), process.stdin, process.stdout)
  }
}
