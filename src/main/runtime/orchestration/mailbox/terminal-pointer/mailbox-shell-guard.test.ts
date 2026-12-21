import { tmpdir } from 'node:os'
import { afterEach, expect, it, vi } from 'vitest'
import { settledWriteStub } from '../../../../providers/settled-pty-write-stub'
import { OrchestrationDb } from '../../db/orchestration-db'
import {
  createBoundRun,
  createRuntime,
  driveToLiveIdle,
  insertDirectRunMessage,
  pointerCount,
  PTY_ID,
  TERMINAL_HANDLE
} from './orchestration-mailbox-notification-test-harness'

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => tmpdir()), isPackaged: false },
  BrowserWindow: { fromId: vi.fn(() => null) },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  webContents: { fromId: vi.fn(() => null) }
}))

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it.each(['manual', 'launched', 'exited', 'before-enter', 'live', 'remote'] as const)(
  'checks the agent before writing mail or Enter to a %s pane',
  async (scenario) => {
    vi.useFakeTimers()
    const db = new OrchestrationDb(':memory:')
    const { runtime } = createRuntime(db, {
      launchAgent: scenario === 'manual' || scenario === 'remote' ? null : 'codex',
      isWsl: false,
      ...(scenario === 'remote' ? { connectionId: 'ssh-test' } : {}),
      checkHookAgentPresence: async () => (scenario === 'exited' ? 'exited' : null)
    })
    let shell = scenario === 'manual' || scenario === 'launched' || scenario === 'remote'
    const write = vi.fn((_ptyId: string, _data: string) => true)
    runtime.setPtyController({
      write,
      writeWithSettlement: settledWriteStub(write),
      kill: vi.fn(),
      getForegroundProcess: async () => (shell ? 'zsh' : null),
      confirmShellForeground: async () => shell,
      supportsForegroundObservation: () => scenario !== 'remote',
      inspectProcess: async () => ({
        foregroundProcess: shell ? 'zsh' : 'node',
        hasChildProcesses: !shell,
        foregroundObservation: {
          ptyId: PTY_ID,
          ptyIncarnationId: 'mailbox-incarnation',
          authorityGeneration: 'test',
          observationEpoch: 1,
          capturedAgeMs: 0,
          verdict: 'observed',
          source: 'pty-master',
          foregroundKind: shell ? 'shell' : 'non-shell',
          processName: shell ? 'zsh' : 'node'
        }
      })
    })
    try {
      const run = createBoundRun(db, 'Agent exit')
      const message = insertDirectRunMessage(db, run.id, 'New work')
      await driveToLiveIdle(runtime)
      runtime.deliverPendingMessagesForHandle(TERMINAL_HANDLE)
      await vi.advanceTimersByTimeAsync(100)
      if (scenario === 'before-enter') {
        shell = true
      }
      await vi.advanceTimersByTimeAsync(5000)
      if (scenario === 'live' || scenario === 'before-enter') {
        expect(pointerCount(write)).toBe(1)
        expect(write.mock.calls.some((call) => call.at(1) === '\r')).toBe(scenario === 'live')
      } else {
        expect(write).not.toHaveBeenCalled()
        expect(db.getMessageById(message.id)?.delivered_at).toBeNull()
      }
    } finally {
      db.close()
    }
  }
)

it('holds mail after a cleared title was restored just before the agent quit', async () => {
  vi.useFakeTimers()
  const db = new OrchestrationDb(':memory:')
  let exited = false
  const { runtime, write } = createRuntime(db, {
    launchAgent: 'opencode',
    checkHookAgentPresence: async () => (exited ? 'exited' : 'live')
  })
  try {
    await runtime.listTerminals()
    runtime.onPtyData(PTY_ID, '\x1b]0;OpenCode\x07', 1)
    await runtime.serializeMainTerminalBuffer(PTY_ID)
    runtime.onPtyData(PTY_ID, '\x1b]0;\x07', 2)
    await runtime.serializeMainTerminalBuffer(PTY_ID)
    await vi.advanceTimersByTimeAsync(0)
    expect(runtime.readTerminalMailHold(TERMINAL_HANDLE)).toBeNull()
    exited = true
    const message = insertDirectRunMessage(db, createBoundRun(db, 'After exit').id, 'Work')
    runtime.deliverPendingMessagesForHandle(TERMINAL_HANDLE)
    await vi.advanceTimersByTimeAsync(5000)
    expect(write).not.toHaveBeenCalled()
    expect(db.getMessageById(message.id)?.delivered_at).toBeNull()
  } finally {
    db.close()
  }
})

it('holds mail for a manual WSL agy after command exit until a new agent reports', async () => {
  vi.useFakeTimers()
  const db = new OrchestrationDb(':memory:')
  const { runtime, write } = createRuntime(db, { launchAgent: null, isWsl: true })
  const output = async (data: string, sequence: number) => {
    runtime.onPtyData(PTY_ID, data, sequence)
    await runtime.serializeMainTerminalBuffer(PTY_ID)
    await vi.advanceTimersByTimeAsync(100)
  }
  try {
    await runtime.listTerminals()
    const run = createBoundRun(db, 'WSL')
    await output('\x1b]0;agy\x07', 1)
    expect(runtime.readTerminalMailHold(TERMINAL_HANDLE)).toBeNull()
    await output('\x1b]133;D;0\x07', 2)
    expect.soft(runtime.readTerminalMailHold(TERMINAL_HANDLE)).not.toBeNull()
    const message = insertDirectRunMessage(db, run.id, 'New work')
    runtime.deliverPendingMessagesForHandle(TERMINAL_HANDLE)
    await vi.advanceTimersByTimeAsync(5000)
    expect.soft(write).not.toHaveBeenCalled()
    expect.soft(db.getMessageById(message.id)?.delivered_at).toBeNull()
    await output('\x1b]0;agy\x07', 3)
    runtime.deliverPendingMessagesForHandle(TERMINAL_HANDLE)
    await vi.advanceTimersByTimeAsync(5000)
    expect(pointerCount(write)).toBe(1)
  } finally {
    db.close()
  }
})
