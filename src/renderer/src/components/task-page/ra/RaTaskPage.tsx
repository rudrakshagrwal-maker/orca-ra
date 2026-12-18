import { useEffect, useMemo, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ShortcutKeyCombo } from '@/components/ShortcutKeyCombo'
import { taskFilters, type TaskFilter } from '../../../../../shared/ra-tasks'
import { TaskRow, type Submit } from './TaskRow'
import { useLiveTaskAgents, useRaTaskData } from './use-ra-task-data'
import { projectLabel, taskGroups } from './ra-task-list'
import './ra-task-page.css'

// RA: a single page, with the same sections and actions in both layouts.
export function RaTaskPage({ initialId = '' }: { initialId?: string }) {
  const { snapshot, ideas, error, reload } = useRaTaskData(true)
  const links = useLiveTaskAgents()
  const [project, setProject] = useState<TaskFilter>()
  const [board, setBoard] = useState(false)
  const [expanded, setExpanded] = useState(initialId)
  const [caps, setCaps] = useState<Record<string, number>>({})
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const entry = useRef<HTMLInputElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const groups = useMemo(
    () => (snapshot && ideas ? taskGroups(snapshot, ideas, project) : null),
    [snapshot, ideas, project]
  )
  const target = useRef(initialId)
  useEffect(() => {
    if (!groups || !target.current) {
      return
    }
    pane.current
      ?.querySelector<HTMLElement>(`[data-id="${CSS.escape(target.current)}"]`)
      ?.scrollIntoView({ block: 'center' })
    target.current = ''
  }, [groups])

  const submit: Submit = async (action, message) => {
    if (busy) {
      return
    }
    setBusy(true)
    setFailure('')
    try {
      await action()
      if (message) {
        toast.success(message)
      }
      setExpanded('')
      reload()
    } catch (reason) {
      const detail = reason instanceof Error ? reason.message : String(reason)
      setFailure(detail)
      toast.error(detail)
    } finally {
      setBusy(false)
    }
  }
  const add = (idea: boolean) => {
    const input = entry.current
    if (!input?.value.trim()) {
      input?.focus()
      return
    }
    const text = input.value
    submit(
      async () => {
        const api = window.api.raTasks!
        await (idea
          ? api.changeIdea({ command: 'add', text, project: project ?? 'Tools' })
          : api.run({ command: 'add', task: text.trim(), project }))
        input.value = ''
        requestAnimationFrame(() => input.focus())
      },
      idea ? 'Idea saved' : 'Task added'
    )
  }
  if (error) {
    return (
      <div className="p-8" role="alert">
        {error}{' '}
        <Button variant="secondary" onClick={reload}>
          Retry
        </Button>
      </div>
    )
  }
  if (!groups || !snapshot) {
    return (
      <p role="status" className="p-8 text-workbench-muted">
        Loading tasks and ideas…
      </p>
    )
  }
  return (
    <div ref={pane} className="ra-task-page scrollbar-sleek">
      <fieldset
        disabled={busy}
        aria-busy={busy}
        className={board ? 'ra-task-wrap wide' : 'ra-task-wrap'}
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold">{project ?? 'Tasks'}</h1>
            <p className="mt-1 text-workbench-muted">
              {groups[0].rows.length} need you, {groups[1].rows.length} working,{' '}
              {groups[2].rows.length} ready to run, {groups[3].rows.length} ideas
            </p>
          </div>
          <div className="ra-segments">
            {['List', 'Board'].map((label, i) => (
              <button
                key={label}
                type="button"
                aria-pressed={board === Boolean(i)}
                onClick={() => setBoard(Boolean(i))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="ra-task-add">
          <Plus className="size-4 shrink-0 text-workbench-muted" />
          <Input
            ref={entry}
            surface="embedded"
            placeholder={`Add a task or an idea${project ? ` to ${project}` : ''}`}
            autoComplete="off"
            maxLength={8000}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) {
                e.preventDefault()
                add(e.shiftKey)
              }
            }}
          />
          <Button variant="secondary" onClick={() => add(false)}>
            Task <ShortcutKeyCombo keys={['Enter']} />
          </Button>
          <Button variant="ghost" onClick={() => add(true)}>
            Idea <ShortcutKeyCombo keys={['Shift', 'Enter']} />
          </Button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[undefined, ...taskFilters].map((p) => (
            <Button
              key={p ?? 'all'}
              variant="ghost"
              size="pill"
              aria-pressed={p === project}
              className="border border-workbench-line text-workbench-muted aria-pressed:bg-ra-selection aria-pressed:text-foreground"
              onClick={() => {
                setProject(p)
                setExpanded('')
                if (pane.current) {
                  pane.current.scrollTop = 0
                }
              }}
            >
              {p ?? 'All'}
              {p && (
                <span className="text-ra-meta tabular-nums">
                  {snapshot.open.filter((t) => projectLabel(t) === p).length}
                </span>
              )}
            </Button>
          ))}
        </div>
        {failure && (
          <p role="alert" className="mt-3 break-words text-ra-failed">
            {failure}
          </p>
        )}
        <div className={board ? 'ra-task-board scrollbar-sleek' : ''}>
          {groups.map(({ heading, hint, rows, cap }) => {
            const limit = Math.max(
              board ? 8 : 0,
              caps[heading] ?? cap,
              expanded ? rows.findIndex((r) => r.id === expanded) + 1 : 0
            )
            return (
              <section key={heading} className="min-w-0 mt-[26px]">
                <h2 className="flex items-center gap-2 px-2.5 pb-2 font-semibold">
                  {heading}
                  <span className="font-normal text-ra-meta tabular-nums">{rows.length}</span>
                  {!board && (
                    <span className="ml-auto text-xs font-normal text-ra-meta">{hint}</span>
                  )}
                </h2>
                {rows.slice(0, limit).map((row) => (
                  <TaskRow
                    key={row.id}
                    row={row}
                    board={board}
                    expanded={expanded === row.id}
                    filtered={!!project}
                    toggle={() => setExpanded(expanded === row.id ? '' : row.id)}
                    submit={submit}
                    openAgent={links.get(row.id)}
                  />
                ))}
                {!rows.length && <p className="px-9 py-2 text-ra-meta">Nothing here</p>}
                {rows.length > limit && (
                  <Button
                    variant="ghost"
                    className="ml-6 text-workbench-muted"
                    onClick={() => setCaps({ ...caps, [heading]: limit + 20 })}
                  >
                    {board ? 'Show more' : `Show ${Math.min(20, rows.length - limit)} more`}
                  </Button>
                )}
              </section>
            )
          })}
        </div>
      </fieldset>
    </div>
  )
}
