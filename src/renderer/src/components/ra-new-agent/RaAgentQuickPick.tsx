import { useState } from 'react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useAppStore } from '@/store'
import { RaAgentTile } from '@/components/ra-board/RaAgentMark'
import { getActiveSidebarWorkspaceId } from '../../../../shared/workspace-scope'
import { launchInWorkspace } from './launch-in-workspace'

const AGENTS = [
  ['claude', 'Claude'],
  ['codex', 'Codex'],
  ['antigravity', 'Antigravity'],
  ['hermes', 'Hermes'],
  ['terminal', 'Terminal']
] as const

// RA 7 Dec: + and Ctrl+Shift+K show the agents; one click or key starts it. No prompt bar.
export function RaAgentQuickPick({
  workspaceId,
  onClose
}: {
  workspaceId?: string
  onClose: (launched?: boolean) => void
}): React.JSX.Element {
  const [index, setIndex] = useState(0)
  const activeId = useAppStore((s) =>
    getActiveSidebarWorkspaceId(s.activeWorkspaceKey, s.activeWorktreeId)
  )
  const target = workspaceId ?? activeId ?? undefined

  const start = (agent: string): void => {
    if (!target) {
      toast.error('Open a project first')
      return
    }
    onClose(true)
    void launchInWorkspace(target, agent).catch((error: unknown) =>
      toast.error(error instanceof Error ? error.message : 'Could not start it')
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="ra-agent-quick-pick"
        overlayClassName="ra-new-agent-scrim"
        showCloseButton={false}
        aria-describedby={undefined}
        onKeyDown={(event) => {
          const digit = Number(event.key)
          if (digit >= 1 && digit <= AGENTS.length) {
            event.preventDefault()
            start(AGENTS[digit - 1][0])
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setIndex((index + (event.key === 'ArrowDown' ? 1 : -1) + AGENTS.length) % AGENTS.length)
          } else if (event.key === 'Enter') {
            event.preventDefault()
            start(AGENTS[index][0])
          }
        }}
      >
        <DialogTitle className="sr-only">New agent</DialogTitle>
        {AGENTS.map(([agent, label], i) => (
          <button
            key={agent}
            type="button"
            className="ra-agent-quick-row"
            data-active={i === index || undefined}
            onMouseEnter={() => setIndex(i)}
            onClick={() => start(agent)}
          >
            <RaAgentTile agent={agent === 'terminal' ? null : agent} size={16} />
            <span>{label}</span>
            <kbd>{i + 1}</kbd>
          </button>
        ))}
      </DialogContent>
    </Dialog>
  )
}
