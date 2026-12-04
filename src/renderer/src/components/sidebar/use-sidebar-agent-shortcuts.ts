import { useEffect, useRef, useState, type RefObject } from 'react'
import { useAppStore } from '@/store'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { hasVisibleOverlay } from '@/lib/overlay-interaction/visible-overlay'
import { matchKeybindingDigitIndex } from '../../../../shared/keybindings'
import type { SidebarRow } from './sidebar-agent-list'

const OPEN_BOARD = 'ra:open-all-agents'
const CLOSE_BOARD = 'ra:close-all-agents'

export function openSidebarBoard(): void {
  window.dispatchEvent(new Event(OPEN_BOARD))
}

export function showSidebarProjects(): void {
  window.dispatchEvent(new Event(CLOSE_BOARD))
}

export function useSidebarAgentShortcuts(
  jumps: SidebarRow[],
  activate: (row: SidebarRow) => void,
  searchRef: RefObject<HTMLInputElement | null>
): boolean {
  const [allOpen, setAllOpen] = useState(false)
  const latestJumps = useRef(jumps)
  useEffect(() => {
    latestJumps.current = jumps
  }, [jumps])

  useEffect(() => {
    const platform = getShortcutPlatform()
    const mac = platform === 'darwin'
    const onOpen = () => setAllOpen(true)
    const onClose = () => setAllOpen(false)
    window.addEventListener(OPEN_BOARD, onOpen)
    window.addEventListener(CLOSE_BOARD, onClose)

    const runDigit = (digit: number, repeat = false): boolean => {
      const jump = latestJumps.current[digit - 3]
      if (digit > 2 && !jump) {
        return false
      }
      if (!repeat) {
        if (jump) {
          activate(jump)
        } else if (digit === 1) {
          showSidebarProjects()
        } else {
          openSidebarBoard()
        }
      }
      return true
    }

    const onKey = (event: KeyboardEvent): void => {
      const mod = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
      if (event.defaultPrevented || event.isComposing || !mod || event.shiftKey || event.altKey) {
        return
      }
      const state = useAppStore.getState()
      if (state.activeView !== 'terminal' || state.activeModal !== 'none' || hasVisibleOverlay()) {
        return
      }
      const key = event.key.toLowerCase()
      if (key !== 'f' && (!/^[1-9]$/.test(key) || !runDigit(Number(key), event.repeat))) {
        return
      }
      event.preventDefault()
      event.stopImmediatePropagation()
      if (key === 'f' && !event.repeat) {
        if (!state.sidebarOpen) {
          state.toggleSidebar()
        }
        requestAnimationFrame(() => searchRef.current?.focus())
      }
    }

    // Desktop sends configured tab digits over IPC before keydown reaches the renderer.
    const stopTabJump = window.api?.ui?.onJumpToTabIndex?.((index) => {
      const state = useAppStore.getState()
      if (state.activeView !== 'terminal' || state.activeModal !== 'none' || hasVisibleOverlay()) {
        return
      }
      const digit = String(index + 1)
      if (
        matchKeybindingDigitIndex(
          'tab.selectByIndex',
          { key: digit, code: `Digit${digit}`, ctrlKey: !mac, metaKey: mac },
          platform,
          state.keybindings
        ) === index
      ) {
        queueMicrotask(() => runDigit(index + 1))
      }
    })

    addAppKeyListener('keydown', onKey, { first: true })
    return () => {
      removeAppKeyListener('keydown', onKey)
      window.removeEventListener(OPEN_BOARD, onOpen)
      window.removeEventListener(CLOSE_BOARD, onClose)
      stopTabJump?.()
    }
  }, [activate, searchRef])

  return allOpen
}
