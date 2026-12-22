import { describe, expect, it, vi } from 'vitest'
import { powerMonitor } from 'electron'
import { publishSystemResume } from './system-power-lifecycle'
import { holdWindowsAwake, holdWindowsAwakeRenewed } from './windows-power-request'

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  return { powerMonitor: new EventEmitter() }
})

const SYSTEM = 1
const DISPLAY = 2
const EXECUTION = 4

type HoldOpts = Omit<NonNullable<Parameters<typeof holdWindowsAwake>[1]>, 'loadAddon'>
function requestedTypes(
  modernStandby: boolean | null,
  opts: HoldOpts = {},
  fail?: (t: number) => boolean
): number {
  let requested = 0
  const release = holdWindowsAwake('test', {
    logger: { warn: vi.fn() },
    ...opts,
    loadAddon: () => ({
      POWER_REQUEST_SYSTEM: SYSTEM,
      POWER_REQUEST_DISPLAY: DISPLAY,
      POWER_REQUEST_EXECUTION: EXECUTION,
      isModernStandbyCapable: () => modernStandby,
      acquirePowerRequest: (_reason, types) => {
        requested = types
        if (fail?.(types)) {
          throw new Error('refused')
        }
        return { __brand: 'OrcaPowerRequest' }
      },
      releasePowerRequest: () => {}
    })
  })
  release?.()
  return requested
}

type LoadAddon = NonNullable<NonNullable<Parameters<typeof holdWindowsAwake>[1]>['loadAddon']>

async function fallbackTypeAfterFailure(
  loadAddon: LoadAddon
): Promise<'prevent-app-suspension' | 'prevent-display-sleep'> {
  vi.resetModules()
  const mod = await import('./windows-power-request')
  const release = mod.holdWindowsAwake('test', {
    logger: { warn: vi.fn() },
    loadAddon
  })
  expect(release).toBeNull()
  return mod.windowsFallbackBlockerType()
}

describe('holdWindowsAwake', () => {
  it('renews the live request on resume and AC power until released', () => {
    const held = new Set<object>()
    const stop = holdWindowsAwakeRenewed('test', {
      loadAddon: () => ({
        POWER_REQUEST_SYSTEM: SYSTEM,
        POWER_REQUEST_DISPLAY: DISPLAY,
        POWER_REQUEST_EXECUTION: EXECUTION,
        isModernStandbyCapable: () => true,
        acquirePowerRequest: () => {
          const request = { __brand: 'OrcaPowerRequest' } as const
          held.add(request)
          return request
        },
        releasePowerRequest: (request) => held.delete(request)
      })
    })
    try {
      expect(held.size).toBe(1)
      const [initial] = held
      publishSystemResume()
      expect(held).not.toContain(initial)
      expect(held.size).toBe(1)
      const [resumed] = held
      powerMonitor.emit('on-ac')
      expect(held).not.toContain(resumed)
      expect(held.size).toBe(1)
    } finally {
      stop?.()
    }
    publishSystemResume()
    powerMonitor.emit('on-ac')
    expect(held.size).toBe(0)
  })

  // Display-only let disconnected RDP hosts sleep (#63214); execution-only let Modern Standby laptops sleep (#68750).
  it('always holds a system request and adds the display only where standby follows the screen', () => {
    const onDisplayRefused = vi.fn()
    expect(requestedTypes(false)).toBe(SYSTEM | EXECUTION)
    expect(requestedTypes(true)).toBe(SYSTEM | EXECUTION | DISPLAY)
    expect(requestedTypes(null)).toBe(SYSTEM | EXECUTION | DISPLAY)
    expect(requestedTypes(true, { omitDisplay: true })).toBe(SYSTEM | EXECUTION)
    expect(requestedTypes(true, { onDisplayRefused }, (t) => !!(t & DISPLAY))).toBe(
      SYSTEM | EXECUTION | DISPLAY
    )
    expect(requestedTypes(false, { onDisplayRefused }, () => true)).toBe(SYSTEM | EXECUTION)
    expect(onDisplayRefused).toHaveBeenCalledTimes(1)
  })

  it('falls back to prevent-app-suspension unless the addon confirms Modern Standby', async () => {
    // Addon binary fails to load (require throws or first native call throws).
    expect(
      await fallbackTypeAfterFailure(() => {
        throw new Error('addon missing')
      })
    ).toBe('prevent-app-suspension')

    expect(
      await fallbackTypeAfterFailure(() => ({
        POWER_REQUEST_SYSTEM: SYSTEM,
        POWER_REQUEST_DISPLAY: DISPLAY,
        POWER_REQUEST_EXECUTION: EXECUTION,
        isModernStandbyCapable: () => {
          throw new Error('binary missing')
        },
        acquirePowerRequest: () => {
          throw new Error('unreachable')
        },
        releasePowerRequest: () => {}
      }))
    ).toBe('prevent-app-suspension')

    // Addon loads on S3, Modern Standby, or unreadable capabilities and acquirePowerRequest fails.
    const failingAcquire =
      (modernStandby: boolean | null): LoadAddon =>
      () => ({
        POWER_REQUEST_SYSTEM: SYSTEM,
        POWER_REQUEST_DISPLAY: DISPLAY,
        POWER_REQUEST_EXECUTION: EXECUTION,
        isModernStandbyCapable: () => modernStandby,
        acquirePowerRequest: () => {
          throw new Error('PowerSetRequest failed')
        },
        releasePowerRequest: () => {}
      })

    expect(await fallbackTypeAfterFailure(failingAcquire(false))).toBe('prevent-app-suspension')
    expect(await fallbackTypeAfterFailure(failingAcquire(true))).toBe('prevent-display-sleep')
    expect(await fallbackTypeAfterFailure(failingAcquire(null))).toBe('prevent-app-suspension')

    // Once Modern Standby is confirmed, a later unreadable or throwing check must not downgrade fallback.
    vi.resetModules()
    const mod = await import('./windows-power-request')
    const logger = { warn: vi.fn() }
    const release = mod.holdWindowsAwake('test', {
      logger,
      loadAddon: () => ({
        POWER_REQUEST_SYSTEM: SYSTEM,
        POWER_REQUEST_DISPLAY: DISPLAY,
        POWER_REQUEST_EXECUTION: EXECUTION,
        isModernStandbyCapable: () => true,
        acquirePowerRequest: () => ({ __brand: 'OrcaPowerRequest' }),
        releasePowerRequest: () => {}
      })
    })
    release?.()
    expect(mod.holdWindowsAwake('test', { logger, loadAddon: failingAcquire(null) })).toBeNull()
    expect(mod.windowsFallbackBlockerType()).toBe('prevent-display-sleep')
    expect(
      mod.holdWindowsAwake('test', {
        logger,
        loadAddon: () => {
          throw new Error('later failure')
        }
      })
    ).toBeNull()
    expect(mod.windowsFallbackBlockerType()).toBe('prevent-display-sleep')
  })
})
