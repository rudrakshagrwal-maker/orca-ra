import { X } from 'lucide-react'
import { closeAgentRow } from './sidebar-agent-close'

export function AgentRowCloseButton({
  row,
  title
}: {
  row: Parameters<typeof closeAgentRow>[0]
  title: string
}): React.JSX.Element {
  return (
    <button
      type="button"
      className="shrink-0 rounded-sm p-1 text-muted-foreground hover:text-foreground"
      aria-label={`${row.dismissOnly ? 'Dismiss' : 'Close'} ${title}`}
      onClick={() => closeAgentRow(row)}
    >
      <X size={13} />
    </button>
  )
}
