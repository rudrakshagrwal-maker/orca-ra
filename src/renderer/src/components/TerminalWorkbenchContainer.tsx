import type React from 'react'
import { useEffect, useState } from 'react'
import { useAppStore } from '@/store'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import { hasVisibleOverlay } from '@/lib/overlay-interaction/visible-overlay'
import {
  refitAndRefreshAllTerminalPanes,
  resetAndRefreshAllTerminalWebglAtlases
} from '@/lib/pane-manager/pane-manager-registry'
import { useAnyBrowserGuestNeedsPaint } from './browser-pane/host-guest/browser-guest-paint-retention'
import { RaTaskPage } from './task-page/ra/RaTaskPage'
import { RaAgentsBoard } from './ra-board/RaAgentsBoard'
import { RaAgentQuickPick } from './ra-new-agent/RaAgentQuickPick'

// Keep hidden browser guests compositing while an agent drives them; display:none stops guest attach and screencasts.
export function TerminalWorkbenchContainer({
  isVisible,
  canOpenTools,
  children
}: {
  isVisible: boolean
  canOpenTools: boolean
  children: React.ReactNode
}): React.JSX.Element {
  const retainBrowserGuestPaint = useAnyBrowserGuestNeedsPaint(!isVisible)
  // RA: All agents and Tasks cover the workbench and leave the terminal panes mounted.
  const [board, setBoard] = useState<'agents' | 'tasks' | null>(null)
  const [taskSearch, setTaskSearch] = useState('')
  const boardOpen = board !== null
  const [launch, setLaunch] = useState<{ groupId: string | null; workspaceId?: string } | null>(
    null
  )

  useEffect(() => {
    if (!document.fonts) {
      return
    }
    let mounted = true
    void Promise.all([
      document.fonts.load('400 13px "JetBrains Mono"'),
      document.fonts.load('700 13px "JetBrains Mono"')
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
      return canOpenTools && state.activeView === 'terminal' && state.activeModal === 'none'
    }
    const openBoard = (): void => {
      if (canOpen()) {
        setBoard('agents')
      }
    }
    const openTasks = (event: Event): void => {
      if (canOpen()) {
        setTaskSearch((event as CustomEvent<string>).detail ?? '')
        setBoard('tasks')
      }
    }
    const closeBoard = (): void => setBoard(null)
    const openLaunch = (event: Event): void => {
      if (canOpen()) {
        const detail = (event as CustomEvent<{ groupId?: string; workspaceId?: string }>).detail
        setLaunch({ groupId: detail?.groupId ?? null, workspaceId: detail?.workspaceId })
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
      if (event.key !== 'Escape' || !boardOpen) {
        return
      }
      window.dispatchEvent(new Event('ra:close-all-agents'))
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    window.addEventListener('ra:open-all-agents', openBoard)
    window.addEventListener('ra:open-tasks', openTasks)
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
      window.removeEventListener('ra:open-tasks', openTasks)
      window.removeEventListener('ra:close-all-agents', closeBoard)
      window.removeEventListener('ra:open-new-agent', openLaunch)
      removeAppKeyListener('keydown', onKey)
      stop()
    }
  }, [boardOpen, canOpenTools, launch])

  const close = () => window.dispatchEvent(new Event('ra:close-all-agents'))
  return (
    <>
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
          // RA 21 Dec: a see-through board must not show terminal text through it. Hidden, not
          // unmounted, so terminals keep their size and keep running.
          style={boardOpen ? { visibility: 'hidden' } : undefined}
        >
          {children}
        </div>
      </div>
      {boardOpen && canOpenTools ? (
        board === 'tasks' ? (
          // RA: Tasks is its own screen; All agents stays as it was.
          <section className="ra-all-agents" aria-labelledby="ra-tasks-title">
            <h2 className="ra-board-title" id="ra-tasks-title">
              Tasks
            </h2>
            <RaTaskPage key={taskSearch} initialId={taskSearch} />
          </section>
        ) : (
          <RaAgentsBoard onClose={close} />
        )
      ) : null}
      {launch && canOpenTools ? (
        <RaAgentQuickPick
          workspaceId={launch.workspaceId}
          onClose={(launched) => {
            setLaunch(null)
            if (launched) {
              window.dispatchEvent(new Event('ra:close-all-agents'))
            }
          }}
        />
      ) : null}
    </>
  )
}
