import { useEffect } from 'react'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { isMac } from './app-window-chrome'
import {
  isWindowVisible,
  subscribeWindowVisibility
} from '@/lib/window-activity/window-visibility-interval'

/** Window-visibility reactions that must run app-wide, not per-surface. */
export function useWindowVisibilityEffects(): void {
  useEffect(() => {
    const root = document.documentElement
    const sync = (): void => {
      root.classList.toggle('ra-window-hidden', !isWindowVisible())
    }
    const stop = subscribeWindowVisibility(sync)
    sync()
    return () => {
      stop()
      root.classList.remove('ra-window-hidden')
    }
  }, [])

  // macOS occlusion can leave dvh stale because focus only invalidates. Relay hidden→visible to main’s full repaint so the status bar is not clipped (STA-2383).
  useEffect(() => {
    if (!isMac || isPairedWebClientWindow()) {
      return
    }
    const handler = (): void => {
      if (document.visibilityState !== 'visible') {
        return
      }
      window.api?.ui?.notifyWindowRevealed?.()
    }
    document.addEventListener('visibilitychange', handler)
    return () => document.removeEventListener('visibilitychange', handler)
  }, [])
}
