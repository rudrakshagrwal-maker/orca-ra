// RA: exercise provider delivery through runtime to two previews with zero desktop acknowledgements.
import { expect, it, vi } from 'vitest'
import type { WebContents } from 'electron'
import { createRuntime } from '../runtime/orca-runtime-tests/orca-runtime-test-fixtures.spec'
import { TerminalPreviewOutputStream } from './terminal-preview-output-stream'
import { createPtyIpcSession, type PtyRendererDelivery } from './pty/session'
import { bindProviderListeners } from './pty/provider/bind-listeners'
import { acceptPtyDataForRenderer, rendererPtyIsKnownHidden } from './pty/delivery/accept'
import {
  markHiddenRendererPty,
  clearHiddenRendererPtyDeliveryState
} from './pty/delivery/pty-hidden-delivery-gate'
import { rendererVisibilityKnownPtys } from './pty/delivery/visibility-state'
import { syncPtyBackgroundedDelivery } from './pty/delivery/producer-sync'

const provider = vi.hoisted(() => ({
  onData: vi.fn(),
  onExit: vi.fn(),
  setPtyBackgrounded: vi.fn()
}))
vi.mock('./pty/provider/registry', () => ({
  localProvider: provider,
  tryGetProviderForPty: () => provider
}))

it('streams numbered output on both sides of a hidden split without desktop credit', async () => {
  vi.useFakeTimers()
  const runtime = createRuntime()
  const send = vi.fn()
  const session = createPtyIpcSession({
    runtime,
    mainWindow: {
      isDestroyed: () => false,
      isVisible: () => false,
      isMinimized: () => true,
      webContents: { send }
    } as unknown as PtyRendererDelivery
  })
  session.acceptPtyDataForRenderer = (payload, seq) =>
    acceptPtyDataForRenderer(session, payload, seq)
  session.rendererPtyIsKnownHidden = rendererPtyIsKnownHidden
  bindProviderListeners(session)
  const emit = provider.onData.mock.calls[0][0]
  const output: Record<string, string> = { left: '', right: '' }
  const streams = Object.keys(output).map((id) => {
    rendererVisibilityKnownPtys.add(id)
    markHiddenRendererPty(id)
    const viewer = {
      isDestroyed: () => false,
      send: (_: string, payload: { data: string; bytes: number }) => {
        output[id] += payload.data
        queueMicrotask(() => stream.acknowledge(payload.bytes))
      }
    } as unknown as WebContents
    const stream = new TerminalPreviewOutputStream(
      viewer,
      id,
      runtime.registerRawTerminalViewSubscriber(id),
      () => {}
    )
    stream.setDataSubscription(
      runtime.subscribeToTerminalData(id, (data, meta) => stream.append(data, meta))
    )
    stream.completeSnapshot(0)
    syncPtyBackgroundedDelivery(session, id, 'preview')
    return stream
  })
  try {
    for (const i of [1, 2, 3]) {
      emit({ id: 'left', data: `L${i}` })
      emit({ id: 'right', data: `R${i}` })
      await vi.advanceTimersByTimeAsync(10)
    }
    expect(output).toEqual({ left: 'L1L2L3', right: 'R1R2R3' })
    expect(send).not.toHaveBeenCalledWith('pty:data', expect.anything())
    expect(provider.setPtyBackgrounded).toHaveBeenCalledWith('left', false)
    expect(provider.setPtyBackgrounded).toHaveBeenCalledWith('right', false)
  } finally {
    for (const stream of streams) {
      stream.dispose()
      rendererVisibilityKnownPtys.delete(stream.ptyId)
      clearHiddenRendererPtyDeliveryState(stream.ptyId)
    }
    vi.useRealTimers()
  }
})
