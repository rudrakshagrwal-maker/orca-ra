import {
  syncTerminalScrollIntentFromViewport,
  type TerminalScrollIntentTarget
} from './terminal-scroll-intent'

type SettleOptions = {
  allowBufferShrink?: boolean
  preservePinnedAtBottom?: boolean
  shouldSync?: () => boolean
}

type PendingSettle = {
  options: SettleOptions
  frame?: number
  trailing?: ReturnType<typeof setTimeout>
}

const pendingByTerminal = new WeakMap<TerminalScrollIntentTarget, PendingSettle>()

export function syncTerminalScrollIntentSoon(
  terminal: TerminalScrollIntentTarget,
  options: SettleOptions = {}
): void {
  let pending = pendingByTerminal.get(terminal)
  if (!pending) {
    pending = { options }
    pendingByTerminal.set(terminal, pending)
  }
  const settle = pending
  settle.options = options
  settle.frame ??= requestAnimationFrame(() => {
    settle.frame = undefined
    if (settle.options.shouldSync?.() !== false) {
      syncTerminalScrollIntentFromViewport(terminal, settle.options)
    }
  })
  clearTimeout(settle.trailing)
  // Sample the final viewport without a temporary bottom pin, even if the wheel did not move it.
  settle.trailing = setTimeout(() => {
    if (settle.frame !== undefined) cancelAnimationFrame(settle.frame)
    pendingByTerminal.delete(terminal)
    const { allowBufferShrink, shouldSync } = settle.options
    if (shouldSync?.() !== false) {
      syncTerminalScrollIntentFromViewport(terminal, { allowBufferShrink })
    }
  }, 80)
}
