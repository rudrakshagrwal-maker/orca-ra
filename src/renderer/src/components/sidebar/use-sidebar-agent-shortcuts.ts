import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useAppStore } from '@/store'
import type { SidebarAgentGrouping } from '../../../../shared/ui-chrome-types'

const OPEN_BOARD = 'ra:open-all-agents'
const CLOSE_BOARD = 'ra:close-all-agents'

export function showSidebarProjects(): void {
  window.dispatchEvent(new Event(CLOSE_BOARD))
}

export function useSidebarBoardOpen() {
  const [allOpen, setAllOpen] = useState<'tasks' | 'agents' | null>(null)

  useEffect(() => {
    const onOpen = (e: Event) => setAllOpen(e.type === OPEN_BOARD ? 'agents' : 'tasks')
    const onClose = () => setAllOpen(null)
    window.addEventListener(OPEN_BOARD, onOpen)
    window.addEventListener('ra:open-tasks', onOpen)
    window.addEventListener(CLOSE_BOARD, onClose)

    return () => {
      window.removeEventListener(OPEN_BOARD, onOpen)
      window.removeEventListener('ra:open-tasks', onOpen)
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

export function useSidebarDisplayCommands({
  changeGroup,
  closeSearch,
  setActivityGrouping,
  setStatusOpen,
  tabsAbove
}: {
  changeGroup: (group: SidebarAgentGrouping) => void
  closeSearch: () => void
  setActivityGrouping: (grouping: 'session' | 'priority') => void
  setStatusOpen: (open: boolean) => void
  tabsAbove: boolean
}): void {
  useEffect(() => {
    const change = (event: Event): void => {
      const { detail } = event as CustomEvent<{
        enabled?: boolean
        grouping?: 'session' | 'priority'
        group?: SidebarAgentGrouping
      }>
      if (detail.group) {
        changeGroup(detail.group)
      }
      if (detail.grouping) {
        setActivityGrouping(detail.grouping)
      }
      if (detail.enabled !== undefined) {
        showSidebarProjects()
        if (detail.enabled && !tabsAbove) {
          useAppStore.getState().setSidebarOpen(true)
        }
        if (!detail.enabled) {
          closeSearch()
        }
        setStatusOpen(detail.enabled)
      }
      event.preventDefault()
    }
    window.addEventListener('orca:set-sidebar-display', change)
    return () => window.removeEventListener('orca:set-sidebar-display', change)
  }, [changeGroup, closeSearch, setActivityGrouping, setStatusOpen, tabsAbove])
}
