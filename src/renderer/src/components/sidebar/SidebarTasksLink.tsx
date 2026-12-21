import { ListChecks } from 'lucide-react'
import { useTaskCount } from '@/hooks/use-ra-task-data'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/store'

export function SidebarTasksLink({ active }: { active: boolean }) {
  const count = useTaskCount()
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="w-full justify-start gap-2.5 px-2.5 text-[13px] font-normal aria-pressed:bg-ra-selection"
      aria-pressed={active}
      onClick={() => {
        // RA 21 Dec: a second click closes Tasks.
        if (active) {
          window.dispatchEvent(new Event('ra:close-all-agents'))
          return
        }
        useAppStore.getState().setActiveView('terminal')
        requestAnimationFrame(() => window.dispatchEvent(new Event('ra:open-tasks')))
      }}
    >
      <ListChecks className="text-workbench-muted" />
      Tasks
      <span className="ml-auto text-xs text-agent-attention tabular-nums">{count}</span>
    </Button>
  )
}
