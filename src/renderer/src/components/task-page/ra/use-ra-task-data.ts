import { selectLiveSidebarAgents } from '@/components/sidebar/ra-project-rows'
import { useSidebarAgentRows } from '@/components/sidebar/use-sidebar-agent-rows'
import { activateWorktreeAgentPane } from '@/components/sidebar/workspace-card/activity/use-worktree-agent-activation'
import { liveTaskId } from '@/components/ra-new-agent/ra-task-start'
export { useRaTaskData, addRaTask } from '@/hooks/use-ra-task-data'

export function useLiveTaskAgents() {
  const agents = selectLiveSidebarAgents(useSidebarAgentRows())
  const links = new Map<string, () => void>()
  for (const row of agents) {
    const id = liveTaskId(row.tab.quickCommandLabel, row.entry.prompt)
    if (!id || links.has(id)) {
      continue
    }
    links.set(id, () => {
      window.dispatchEvent(new Event('ra:close-all-agents'))
      activateWorktreeAgentPane(
        row.tab.worktreeId,
        row.tab.id,
        row.activationPaneKey ?? row.paneKey
      )
    })
  }
  return links
}
