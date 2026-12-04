import { useEffect, useState } from 'react'

const OPEN_BOARD = 'ra:open-all-agents'
const CLOSE_BOARD = 'ra:close-all-agents'

export function openSidebarBoard(): void {
  window.dispatchEvent(new Event(OPEN_BOARD))
}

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
