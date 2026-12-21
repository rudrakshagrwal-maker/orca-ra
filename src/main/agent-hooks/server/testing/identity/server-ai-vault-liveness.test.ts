import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { makePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { AgentHookServer } from '../../agent-hook-server'

const PANE = makePaneKey('external-live', '11111111-1111-4111-8111-111111111111')
const PROVIDER_SESSION = { key: 'session_id' as const, id: 'session-live' }

function seedIdentity(server: AgentHookServer, connectionId: string | null): void {
  server.ingestRemote(
    {
      paneKey: PANE,
      providerSession: PROVIDER_SESSION,
      payload: { state: 'working', prompt: 'test', agentType: 'gemini' }
    },
    'seed-connection'
  )
  server.ingestTerminalStatus({
    paneKey: PANE,
    connectionId,
    payload: { state: 'working', prompt: 'test', agentType: 'gemini' }
  })
}

describe('AgentHookServer AI Vault liveness identity', () => {
  it('keeps a remote chat separate from a local terminal on the same pane', () => {
    const server = new AgentHookServer()
    seedIdentity(server, null)
    expect(server.getStatusSnapshotForPane(PANE)[0]).toMatchObject({ connectionId: null })
    expect(server.getStatusSnapshotForPane(PANE)[0]?.providerSession).toBeUndefined()
  })

  it('hydrates dismissed provider identity without reviving visible status', async () => {
    const userDataPath = await mkdtemp(join(tmpdir(), 'orca-ai-vault-liveness-'))
    const first = new AgentHookServer()
    try {
      await first.start({ env: 'production', userDataPath })
      seedIdentity(first, 'seed-connection')
      first.dropStatusEntry(PANE)
      first.flushStatusPersistSync()
      first.stop()

      const second = new AgentHookServer()
      await second.start({ env: 'production', userDataPath })
      try {
        expect(second.getStatusSnapshot()).toEqual([
          expect.objectContaining({
            providerSession: PROVIDER_SESSION,
            providerSessionOnly: true,
            restoredUnconfirmed: true
          })
        ])
        expect(second.getStatusChangeSnapshot()).toEqual([])
      } finally {
        second.stop()
      }
    } finally {
      first.stop()
      await rm(userDataPath, { recursive: true, force: true })
    }
  })
})
