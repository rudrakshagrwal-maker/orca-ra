import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AgentHookServer, _internals } from '../../agent-hook-server'
import { buildBody, postHookEvent, PANE } from '../server.test-fixtures'

const { getCohortAtEmitMock, trackMock } = vi.hoisted(() => ({
  getCohortAtEmitMock: vi.fn(),
  trackMock: vi.fn()
}))

vi.mock('../../../../telemetry/client', () => ({ track: trackMock }))
vi.mock('../../../../telemetry/cohort-classifier', () => ({ getCohortAtEmit: getCohortAtEmitMock }))

const RESUMED = { key: 'session_id' as const, id: 'resumed-session' }

// Codex may stay silent until the resumed pane's first turn; seed identity at launch for every reader.
describe('a resume launch seeds the pane identity', () => {
  const servers: AgentHookServer[] = []
  let userDataPath: string

  beforeEach(() => {
    _internals.resetCachesForTests()
    getCohortAtEmitMock.mockReturnValue({})
    userDataPath = mkdtempSync(join(tmpdir(), 'orca-launch-resume-identity-'))
  })

  afterEach(() => {
    for (const server of servers) {
      server.stop()
    }
    servers.length = 0
    rmSync(userDataPath, { recursive: true, force: true })
    vi.restoreAllMocks()
  })

  async function startServer(): Promise<AgentHookServer> {
    const server = new AgentHookServer()
    servers.push(server)
    await server.start({ env: 'production', userDataPath })
    return server
  }

  it('yields to a newer agent report', async () => {
    const server = await startServer()
    const launchedAt = Date.now() - 1_000
    const response = await postHookEvent(
      server,
      buildBody({ hook_event_name: 'SessionStart', session_id: 'agent-reported' }),
      '/hook/codex'
    )
    expect(response.status).toBe(204)
    server.recordLaunchResumeIdentity({
      paneKey: PANE,
      agentType: 'codex',
      providerSession: RESUMED,
      launchedAt
    })
    expect(server.getStatusSnapshotForPane(PANE)[0]?.providerSession?.id).toBe('agent-reported')
  })

  it("replaces a row left by the pane's previous process", async () => {
    const server = await startServer()
    const response = await postHookEvent(
      server,
      buildBody({ hook_event_name: 'Stop', session_id: 'previous-run' }),
      '/hook/codex'
    )
    expect(response.status).toBe(204)
    server.recordLaunchResumeIdentity({
      paneKey: PANE,
      agentType: 'codex',
      providerSession: RESUMED,
      launchedAt: Date.now() + 1_000
    })
    expect(server.getStatusSnapshotForPane(PANE)[0]).toMatchObject({
      providerSession: RESUMED,
      providerSessionOnly: true
    })

    await postHookEvent(
      server,
      buildBody({ hook_event_name: 'UserPromptSubmit', session_id: RESUMED.id, prompt: 'go on' }),
      '/hook/codex'
    )
    const [row] = server.getStatusSnapshotForPane(PANE)
    expect(row?.providerSessionOnly).toBeUndefined()
    expect(row).toMatchObject({ state: 'working', providerSession: RESUMED })
  })

  it.each(['working', 'done'] as const)(
    'does not attach a departed session to a new %s report',
    async (state) => {
      const server = await startServer()
      await postHookEvent(
        server,
        buildBody({ hook_event_name: 'UserPromptSubmit', session_id: 'departed', prompt: 'first' }),
        '/hook/codex'
      )
      server.reconcileEndedProcessForPaneKeys([PANE], { preserveResumeIdentity: true })
      expect(server.getStatusSnapshotForPane(PANE)[0]).toMatchObject({
        providerSessionOnly: true,
        providerSession: { id: 'departed' }
      })
      server.ingestTerminalStatus({
        paneKey: PANE,
        origin: 'process',
        payload: { state, prompt: '', agentType: 'codex' }
      })
      expect(server.getStatusSnapshotForPane(PANE)[0]?.providerSession).toBeUndefined()
    }
  )

  it('seeds the WSL relay for a resumed Codex pane', async () => {
    const server = await startServer()
    const launch = {
      paneKey: PANE,
      agentType: 'codex',
      providerSession: RESUMED,
      launchedAt: Date.now(),
      wslDistro: 'Ubuntu'
    }
    server.recordLaunchResumeIdentity(launch)
    server.stop()
    servers.length = 0
    const restarted = await startServer()
    expect(restarted.getStatusSnapshotForPane(PANE)[0]).toMatchObject({
      observation: { origin: 'launch' },
      connectionId: 'wsl:Ubuntu',
      providerSession: RESUMED
    })
  })

  it.each(['Ubuntu', 'Debian'])(
    'keeps a WSL chat only for its own PTY distro (%s)',
    async (wslDistro) => {
      const server = await startServer()
      server.recordLaunchResumeIdentity({
        paneKey: PANE,
        agentType: 'codex',
        providerSession: RESUMED,
        launchedAt: Date.now(),
        wslDistro: 'Ubuntu'
      })
      server.ingestTerminalStatus({
        paneKey: PANE,
        ptyId: 'pty',
        wslDistro,
        connectionId: null,
        payload: { state: 'working', prompt: 'running', agentType: 'codex' }
      })
      const [row] = server.getStatusSnapshotForPane(PANE)
      if (wslDistro === 'Ubuntu') {
        expect(row).toMatchObject({ connectionId: 'wsl:Ubuntu', providerSession: RESUMED })
      } else {
        expect(row?.providerSession).toBeUndefined()
      }
    }
  )

  it('keeps the seeded identity when terminal evidence starts the first turn', async () => {
    const server = await startServer()
    server.recordLaunchResumeIdentity({
      paneKey: PANE,
      agentType: 'opencode2',
      providerSession: RESUMED,
      launchedAt: Date.now()
    })
    server.ingestTerminalStatus({
      paneKey: PANE,
      origin: 'process',
      payload: { state: 'working', prompt: '', agentType: 'opencode2' }
    })
    expect(server.getStatusSnapshotForPane(PANE)[0]).toMatchObject({
      state: 'working',
      providerSession: RESUMED
    })
  })

  it('retires a resume seed when Codex exits before its first hook', async () => {
    const server = await startServer()
    server.recordLaunchResumeIdentity({
      paneKey: PANE,
      agentType: 'codex',
      providerSession: RESUMED,
      launchedAt: Date.now()
    })
    server.reconcileEndedProcessForPaneKeys([PANE], { preserveResumeIdentity: true })
    expect(server.getStatusSnapshotForPane(PANE)[0]?.providerSession).toEqual(RESUMED)
    server.ingestTerminalStatus({
      paneKey: PANE,
      origin: 'process',
      payload: { state: 'working', prompt: '', agentType: 'codex' }
    })
    expect(server.getStatusSnapshotForPane(PANE)[0]?.providerSession).toBeUndefined()
  })

  it('keeps the seeded identity across a host restart', async () => {
    const server = await startServer()
    server.recordLaunchResumeIdentity({
      paneKey: PANE,
      worktreeId: 'wt-1',
      agentType: 'codex',
      providerSession: RESUMED,
      launchedAt: Date.now()
    })
    server.stop()
    servers.length = 0
    const restarted = await startServer()
    expect(restarted.getStatusSnapshotForPane(PANE)).toEqual([
      expect.objectContaining({
        agentType: 'codex',
        providerSession: RESUMED,
        providerSessionOnly: true
      })
    ])
    expect(restarted.getStatusSnapshotForPane(PANE)[0]?.observation?.origin).toBe('launch')
    const observed = vi.fn()
    restarted.subscribeEnrichedStatus(observed)
    restarted.recordLaunchResumeIdentity({
      paneKey: PANE,
      worktreeId: 'wt-1',
      agentType: 'codex',
      providerSession: RESUMED,
      launchedAt: Date.now() + 1
    })
    expect(observed).toHaveBeenCalledWith(
      expect.objectContaining({
        paneKey: PANE,
        providerSessionOnly: true,
        providerSession: RESUMED
      })
    )
  })
})
