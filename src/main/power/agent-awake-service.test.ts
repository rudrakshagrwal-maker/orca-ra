import { expect, it, vi } from 'vitest'
import { AgentAwakeService } from './agent-awake-service'

vi.mock('electron', () => ({}))

it('publishes live agent counts and the result of acquiring the sleep blocker', () => {
  let holding = false
  let requested: string | undefined
  const service = new AgentAwakeService({
    blocker: {
      start: vi
        .fn()
        .mockImplementationOnce(() => {
          throw new Error('Could not acquire the blocker')
        })
        .mockImplementation((type: string) => {
          requested = type
          holding = true
          return 1
        }),
      stop: () => {
        holding = false
      },
      isStarted: () => holding
    },
    logger: { debug: vi.fn(), warn: vi.fn() },
    now: () => 1_000,
    platform: 'win32',
    windowsAssertion: { start: () => false, stop: vi.fn(), dispose: vi.fn() },
    powerMonitor: null
  })
  const publish = vi.fn()
  const unsubscribe = service.subscribe(publish)
  const first = {
    paneKey: 'agent-1',
    state: 'working' as const,
    observedInCurrentRuntime: true,
    receivedAt: 1_000
  }

  try {
    service.setMode('auto')
    service.setStatuses([first])
    expect(service.getStatus()).toEqual({ mode: 'auto', active: false, workingAgentCount: 1 })

    service.observeStatusFreshness({ ...first, paneKey: 'agent-2' })
    expect(publish).toHaveBeenLastCalledWith({ mode: 'auto', active: true, workingAgentCount: 2 })

    service.setStatuses([first])
    expect(publish).toHaveBeenLastCalledWith({ mode: 'auto', active: true, workingAgentCount: 1 })

    expect(requested).toBe('prevent-app-suspension')
    service.setStatuses([])
    expect(service.getStatus()).toEqual({ mode: 'auto', active: false, workingAgentCount: 0 })
    expect(holding).toBe(false)
  } finally {
    unsubscribe()
    service.dispose()
  }
})

it('replaces the Electron fallback with a Windows request and releases it on off and dispose', () => {
  let nativeAvailable = false
  let nativeHeld = false
  let electronHeld = false
  const service = new AgentAwakeService({
    platform: 'win32',
    powerMonitor: null,
    windowsAssertion: {
      start: () => {
        nativeHeld = nativeAvailable
        return nativeHeld
      },
      stop: () => {
        nativeHeld = false
      },
      dispose: () => {
        nativeHeld = false
      }
    },
    blocker: {
      start: () => {
        electronHeld = true
        return 1
      },
      stop: () => {
        electronHeld = false
      },
      isStarted: () => electronHeld
    }
  })

  try {
    service.setMode('on')
    expect(electronHeld).toBe(true)
    nativeAvailable = true
    service.setStatuses([])
    expect(nativeHeld).toBe(true)
    expect(electronHeld).toBe(false)
    expect(service.getStatus()).toEqual({ mode: 'on', active: true, workingAgentCount: 0 })

    service.setMode('off')
    expect(nativeHeld).toBe(false)
    expect(service.getStatus().active).toBe(false)
    service.setMode('on')
    expect(nativeHeld).toBe(true)
    expect(electronHeld).toBe(false)
  } finally {
    service.dispose()
  }
  expect(nativeHeld).toBe(false)
})
