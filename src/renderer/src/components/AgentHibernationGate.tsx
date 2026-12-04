import { useEffect } from 'react'
import { useAppStore } from '@/store'
import { wakeIdleAgentPane } from '@/lib/agent-session/resume/wake-sleeping-agents-in-background'
import {
  startAgentHibernationCoordinator,
  stopAgentHibernationCoordinator
} from '@/lib/agent-session/hibernation/agent-hibernation-coordinator'

export function AgentHibernationGate(): null {
  const enabled = useAppStore(
    (state) => state.settings !== null && state.settings.sleepIdleAgentsAfter !== 0
  )

  useEffect(
    () =>
      window.api?.pty.onIdleAgentWake?.(({ worktreeId, paneKey }) => {
        wakeIdleAgentPane(worktreeId, paneKey)
      }),
    []
  )

  useEffect(() => {
    if (!enabled) {
      stopAgentHibernationCoordinator()
      return
    }
    return startAgentHibernationCoordinator()
  }, [enabled])

  return null
}
