import { expect, it, vi } from 'vitest'
import { noteRendererHeapReading, type ProfiledRenderer } from './renderer-heap-allocation-profile'

it('requests another GC only after heap growth and detaches without a final GC', async () => {
  vi.useFakeTimers()
  let attached = false
  let usedSize = 700
  const commands: string[] = []
  const renderer: ProfiledRenderer = {
    id: 1,
    isDestroyed: () => false,
    getURL: () => 'file:///index.html',
    watchDocumentEnd: () => () => {},
    debugger: {
      isAttached: () => attached,
      attach: () => {
        attached = true
      },
      detach: () => {
        attached = false
      },
      on: vi.fn(),
      removeListener: vi.fn(),
      sendCommand: async (name) => {
        commands.push(name)
        return { usedSize }
      }
    }
  }
  const sample = (heapRatio: number) =>
    noteRendererHeapReading(
      renderer,
      { heapRatio, heapLimitBytes: 1000, rendererSurface: 'main' },
      vi.fn()
    )
  try {
    sample(0.7)
    await vi.advanceTimersByTimeAsync(31_000)
    expect(commands).toContain('HeapProfiler.getSamplingProfile')
    commands.length = 0
    await vi.advanceTimersByTimeAsync(60_000)
    expect(commands).not.toContain('HeapProfiler.getSamplingProfile')
    usedSize = 780
    await vi.advanceTimersByTimeAsync(30_000)
    expect(commands).toContain('HeapProfiler.getSamplingProfile')
    sample(0.4)
    expect(attached).toBe(false)
    expect(commands).not.toContain('HeapProfiler.stopSampling')
  } finally {
    sample(0)
    vi.useRealTimers()
  }
})
