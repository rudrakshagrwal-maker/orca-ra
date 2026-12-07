import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useAppStore } from '@/store'

const OPEN_BOARD = 'ra:open-all-agents'
const CLOSE_BOARD = 'ra:close-all-agents'

export function showSidebarProjects(): void {
  window.dispatchEvent(new Event(CLOSE_BOARD))
}

export function useSidebarBoardOpen(): boolean {
  const [allOpen, setAllOpen] = useState(false)

  useEffect(() => {
    const onOpen = () => setAllOpen(true)
    const onClose = () => setAllOpen(false)
    window.addEventListener(OPEN_BOARD, onOpen)
    window.addEventListener(CLOSE_BOARD, onClose)

    return () => {
      window.removeEventListener(OPEN_BOARD, onOpen)
      window.removeEventListener(CLOSE_BOARD, onClose)
    }
  }, [])

  return allOpen
}

export function useSidebarActivity(listNode: RefObject<HTMLDivElement | null>, tabsAbove: boolean) {
  const [statusOpen, setStatusOpen] = useState(false)
  const toggleActivity = useCallback(() => {
    showSidebarProjects()
    const state = useAppStore.getState()
    setStatusOpen((open) => (!tabsAbove && !state.sidebarOpen) || !open)
    if (!tabsAbove) {
      state.setSidebarOpen(true)
    }
  }, [tabsAbove])

  useEffect(() => {
    window.addEventListener('orca:toggle-sidebar-activity', toggleActivity)
    return () => window.removeEventListener('orca:toggle-sidebar-activity', toggleActivity)
  }, [toggleActivity])

  const previousStatus = useRef(statusOpen)
  useLayoutEffect(() => {
    if (previousStatus.current === statusOpen) {
      return undefined
    }
    previousStatus.current = statusOpen
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return undefined
    }
    const animation = listNode.current?.animate?.([{ opacity: 0.55 }, { opacity: 1 }], {
      duration: 250,
      easing: 'cubic-bezier(0.23, 1, 0.32, 1)'
    })
    return () => animation?.cancel()
  }, [listNode, statusOpen])
  return { statusOpen, setStatusOpen, toggleActivity }
}
