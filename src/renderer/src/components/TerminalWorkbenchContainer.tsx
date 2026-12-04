import type React from 'react'
import { useEffect, useState } from 'react'
import { useAppStore } from '@/store'
import { isMac } from '@/app-shell/app-window-chrome'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import { hasVisibleOverlay } from '@/lib/overlay-interaction/visible-overlay'
import {
  refitAndRefreshAllTerminalPanes,
  resetAndRefreshAllTerminalWebglAtlases
} from '@/lib/pane-manager/pane-manager-registry'
import { useAnyBrowserGuestNeedsPaint } from './browser-pane/host-guest/browser-guest-paint-retention'
import { RaAgentsBoard } from './ra-board/RaAgentsBoard'
import { RaNewAgentBar } from './ra-new-agent/RaNewAgentBar'

// Keep hidden browser guests compositing while an agent drives them; display:none stops guest attach and screencasts.
export function TerminalWorkbenchContainer({
  isVisible,
  children
}: {
  isVisible: boolean
  children: React.ReactNode
}): React.JSX.Element {
  const retainBrowserGuestPaint = useAnyBrowserGuestNeedsPaint(!isVisible)
  const [boardOpen, setBoardOpen] = useState(false)
  const [launch, setLaunch] = useState<{ groupId: string | null } | null>(null)

  useEffect(() => {
    if (!document.fonts) {
      return
    }
    let mounted = true
    void Promise.all([
      document.fonts.load('400 14px "JetBrains Mono"'),
      document.fonts.load('700 14px "JetBrains Mono"')
    ])
      .then(() => {
        if (!mounted) {
          return
        }
        resetAndRefreshAllTerminalWebglAtlases('jetbrains-mono-loaded', { includeHidden: true })
        refitAndRefreshAllTerminalPanes()
      })
      .catch(() => {})
    return () => {
      mounted = false
    }
  }, [])

  useEffect(() => {
    const canOpen = (): boolean => {
      const state = useAppStore.getState()
      return isVisible && state.activeView === 'terminal' && state.activeModal === 'none'
    }
    const openBoard = (): void => {
      if (canOpen()) {
        setBoardOpen(true)
      }
    }
    const closeBoard = (): void => setBoardOpen(false)
    const openLaunch = (event: Event): void => {
      if (canOpen()) {
        setLaunch({ groupId: (event as CustomEvent<{ groupId?: string }>).detail?.groupId ?? null })
      }
    }
    const onKey = (event: KeyboardEvent): void => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        !canOpen() ||
        launch ||
        hasVisibleOverlay()
      ) {
        return
      }
      const mod = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
      const key = event.key.toLowerCase()
      if (mod && !event.altKey && !event.shiftKey && key === 'k') {
        if (!event.repeat) {
          openLaunch(event)
        }
      } else if (mod && !event.altKey && event.shiftKey && key === 'a') {
        if (!event.repeat) {
          window.dispatchEvent(new Event(boardOpen ? 'ra:close-all-agents' : 'ra:open-all-agents'))
        }
      } else if (key === 'escape' && boardOpen) {
        window.dispatchEvent(new Event('ra:close-all-agents'))
      } else {
        return
      }
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    window.addEventListener('ra:open-all-agents', openBoard)
    window.addEventListener('ra:close-all-agents', closeBoard)
    window.addEventListener('ra:open-new-agent', openLaunch)
    addAppKeyListener('keydown', onKey, { first: true })
    const stop = useAppStore.subscribe((state, previous) => {
      if (boardOpen && state.activeWorktreeId !== previous.activeWorktreeId) {
        window.dispatchEvent(new Event('ra:close-all-agents'))
      }
    })
    return () => {
      window.removeEventListener('ra:open-all-agents', openBoard)
      window.removeEventListener('ra:close-all-agents', closeBoard)
      window.removeEventListener('ra:open-new-agent', openLaunch)
      removeAppKeyListener('keydown', onKey)
      stop()
    }
  }, [boardOpen, isVisible, launch])

  return (
    <div
      className={
        isVisible
          ? 'ra-main relative flex flex-1 min-w-0 min-h-0'
          : retainBrowserGuestPaint
            ? 'ra-main absolute inset-0 flex opacity-0 pointer-events-none'
            : 'hidden flex-1 min-w-0 min-h-0'
      }
      // Keep hidden paintable panes outside keyboard/accessibility navigation.
      inert={!isVisible}
      aria-hidden={!isVisible}
      data-terminal-workbench-container=""
    >
      <div
        className="relative flex min-h-0 min-w-0 flex-1"
        inert={boardOpen}
        aria-hidden={boardOpen}
      >
        {children}
      </div>
      {boardOpen && isVisible ? (
        <RaAgentsBoard onClose={() => window.dispatchEvent(new Event('ra:close-all-agents'))} />
      ) : null}
      {launch && isVisible ? (
        <RaNewAgentBar
          targetGroupId={launch.groupId}
          onClose={(launched) => {
            setLaunch(null)
            if (launched) {
              window.dispatchEvent(new Event('ra:close-all-agents'))
            }
          }}
        />
      ) : null}
    </div>
  )
}
