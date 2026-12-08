import { useEffect, useRef, useState } from 'react'
import type { RateLimitState } from '../../../../shared/rate-limit-types'
import type { RuntimeClientTarget } from '../../../../shared/runtime-client-target'
import { useWindowStreamVisible } from '@/hooks/use-window-stream-visibility'
import { useActiveAccountOwner } from '@/runtime/provider-accounts/ownership/use-active-account-owner'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useAppStore } from '@/store/index'
import {
  recordTerminalUsageSample,
  terminalUsageOwnerKey
} from '../terminal-pane/agent-status/terminal-usage-pause'

const LOCAL_TARGET: RuntimeClientTarget = { kind: 'local' }
const STARTUP_REFRESH_DELAY_MS = 1000
const POLL_INTERVAL_MS = 15 * 60_000

export function useSidebarAgentUsage(): RateLimitState | null {
  const visible = useWindowStreamVisible(0)
  const { target, wslHostDistro } = useActiveAccountOwner(LOCAL_TARGET)
  const ownerKey = useAppStore((state) =>
    terminalUsageOwnerKey(target, wslHostDistro, state.settings)
  )
  const lastRead = useRef<{ ownerKey: string; time: number } | null>(null)
  const [snapshot, setSnapshot] = useState<{
    ownerKey: string
    usage: RateLimitState | null
  } | null>(null)

  useEffect(() => {
    if (lastRead.current?.ownerKey !== ownerKey) {
      lastRead.current = null
    }
    if (!visible) {
      return
    }
    const abort = new AbortController()
    let timer: number
    const refresh = (): void => {
      void callRuntimeRpc<{ rateLimits?: RateLimitState | null }>(
        target,
        'accounts.list',
        {
          refreshUsage: true,
          ...(wslHostDistro ? { usageTarget: { runtime: 'wsl', wslDistro: wslHostDistro } } : {})
        },
        { timeoutMs: 30_000, signal: abort.signal, suppressFeatureInteraction: true }
      )
        .then(
          (result) => {
            if (!abort.signal.aborted) {
              recordTerminalUsageSample(ownerKey, result.rateLimits ?? null)
              setSnapshot({ ownerKey, usage: result.rateLimits ?? null })
            }
          },
          () => {
            if (!abort.signal.aborted) {
              recordTerminalUsageSample(ownerKey, null)
              setSnapshot({ ownerKey, usage: null })
            }
          }
        )
        .finally(() => {
          if (!abort.signal.aborted) {
            lastRead.current = { ownerKey, time: Date.now() }
            timer = window.setTimeout(refresh, POLL_INTERVAL_MS)
          }
        })
    }
    const delay = lastRead.current
      ? Math.max(0, lastRead.current.time + POLL_INTERVAL_MS - Date.now())
      : STARTUP_REFRESH_DELAY_MS
    timer = window.setTimeout(refresh, delay)
    return () => {
      abort.abort()
      window.clearTimeout(timer)
    }
  }, [visible, target, wslHostDistro, ownerKey])

  return snapshot?.ownerKey === ownerKey ? snapshot.usage : null
}
