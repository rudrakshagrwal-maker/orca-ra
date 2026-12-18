import { useRef } from 'react'
import { Check, Lightbulb } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { RaAgentTile } from '@/components/ra-board/RaAgentMark'
import { startRaTask } from '@/components/ra-new-agent/ra-task-start'
import { reviewedTask, type TaskAgent, type OpenTask } from '../../../../../shared/ra-tasks'
import type { PageRow } from './ra-task-list'

const agents = [
  ['codex', 'Codex', 'code and files'],
  ['agy', 'agy', 'research and web'],
  ['claude', 'Claude', 'judgment and Chrome']
] as const
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC'
})
const shortDate = (date: string) => dateFormat.format(new Date(date))
export type Submit = (action: () => Promise<void>, message?: string) => void

function RunMenu({ task, submit }: { task: OpenTask; submit: Submit }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" className="ra-run">
          Run
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[214px]">
        {agents.map(([id, label, hint]) => (
          <DropdownMenuItem key={id} onSelect={() => submit(() => startRaTask(task, id))}>
            <RaAgentTile agent={id} />
            {label}
            <span className="ml-auto text-xs text-workbench-muted">
              {task.owner === id ? 'suggested' : hint}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Mark({ heading }: { heading: PageRow['heading'] }) {
  switch (heading) {
    case 'Needs you':
      return <span className="ra-needs-dot" />
    case 'Working':
      return (
        <span className="ra-task-dots">
          <i />
          <i />
          <i />
        </span>
      )
    case 'Ideas':
      return <Lightbulb className="size-4 text-blue-400" />
    case 'Done today':
      return <Check className="size-4 text-green-500" />
    default:
      return (
        <span
          className={`size-3.5 rounded-full border border-workbench-muted ${heading === 'Waiting' ? 'border-dashed' : ''}`}
        />
      )
  }
}

export function TaskRow({
  row,
  board,
  expanded,
  toggle,
  submit,
  openAgent,
  filtered
}: {
  row: PageRow
  board: boolean
  expanded: boolean
  toggle: () => void
  submit: Submit
  openAgent?: () => void
  filtered: boolean
}) {
  const api = window.api.raTasks!
  const reply = useRef<HTMLInputElement>(null)
  const task = 'task' in row ? row.task : null
  const agent = agents.find(([id]) => id === task?.owner)
  const working = row.heading === 'Working'
  const subtitle = working
    ? openAgent
      ? `${agent?.[1] ?? 'Agent'} is on it`
      : 'No linked agent tab'
    : row.reason
  const mark = (
    <span className="grid w-4 shrink-0 place-items-center">
      <Mark heading={row.heading} />
    </span>
  )
  const icon = agent ? <RaAgentTile agent={agent[0]} /> : null
  let actions, details
  if ('idea' in row) {
    const { idea, move, why } = row
    const id = idea.id
    const change = (command: 'park' | 'kill' | 'reopen', message: string) =>
      submit(() => api.changeIdea({ command, id }), message)
    const make = () => {
      const text = reply.current?.value.trim() ?? idea.task_title
      if (!text) {
        if (!expanded) {
          toggle()
        }
        requestAnimationFrame(() => reply.current?.focus())
        return
      }
      submit(
        () =>
          api.changeIdea({
            command: 'make-task',
            id,
            company: idea.company,
            project: row.project,
            text
          }),
        'Task made. It is in Ready'
      )
    }
    const available = idea.status === 'open'
    if (available && !expanded) {
      actions = (
        <Button className="ra-run" variant="secondary" onClick={make}>
          Make task
        </Button>
      )
    }
    details = (
      <>
        {move && <p className="text-foreground">First move: {move}</p>}
        {why && <p>{why}</p>}
        {available && !idea.task_title && (
          <label className="mb-2 block">
            Start the task with a verb and keep it under 90 characters.
            <Input
              ref={reply}
              className="mt-2"
              defaultValue={(move || row.title).split(/[.;]/)[0].trim().slice(0, 88)}
              maxLength={89}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.repeat) {
                  make()
                }
              }}
            />
          </label>
        )}
        <div className="flex flex-wrap gap-1.5">
          {available && (
            <>
              <Button onClick={make}>Make task</Button>
              <Button variant="secondary" onClick={() => change('park', 'Kept for later')}>
                Keep for later
              </Button>
              <Button variant="ghost" onClick={() => change('kill', 'Dropped')}>
                Drop it
              </Button>
            </>
          )}
          {idea.status === 'parked' && (
            <Button variant="secondary" onClick={() => change('reopen', 'Reopened')}>
              Reopen
            </Button>
          )}
        </div>
      </>
    )
  } else if (task && 'state' in task) {
    const { id } = task
    const expect = reviewedTask(task)
    const answer = row.action === 'ask'
    const start = (owner: TaskAgent) => submit(() => startRaTask(task, owner, true))
    if (row.action === 'go') {
      actions = (
        <>
          <Button onClick={() => start(agent?.[0] ?? 'codex')}>Go</Button>
          <Button
            variant="ghost"
            onClick={() =>
              submit(
                () => api.run({ command: 'block', id, expect, reason: 'You said not now' }),
                'Moved to Waiting'
              )
            }
          >
            Not now
          </Button>
        </>
      )
    } else if (row.action === 'do') {
      actions = (
        <Button
          variant="secondary"
          onClick={() => submit(() => api.run({ command: 'done', id, expect }), 'Done')}
        >
          I did it
        </Button>
      )
    } else if (answer) {
      actions = (
        <Button
          variant="secondary"
          onClick={() => {
            if (!expanded) {
              toggle()
            }
            requestAnimationFrame(() => reply.current?.focus())
          }}
        >
          Answer
        </Button>
      )
    } else if (row.runnable) {
      actions = <RunMenu task={row.runnable} submit={submit} />
    } else if (working && openAgent) {
      actions = (
        <Button className="ra-run" variant="secondary" onClick={openAgent}>
          Open
        </Button>
      )
    }
    details = (
      <>
        {task.notes && <p className="whitespace-pre-wrap">{task.notes.replace(/^- \S+ /gm, '')}</p>}
        <p>
          Added {shortDate(task.added)}
          {agent ? ` · suggested for ${agent[1]}` : ''} · {id}
        </p>
        <Input
          ref={reply}
          placeholder={answer ? 'Your answer' : 'Tell the agent something about this task'}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.repeat) {
              return
            }
            const text = e.currentTarget.value.trim()
            if (text) {
              submit(
                () =>
                  api.run(
                    answer
                      ? { command: 'unblock', id, expect, answer: text }
                      : { command: 'note', id, text }
                  ),
                answer ? 'Answer saved. Task unblocked' : 'Note saved'
              )
            }
          }}
        />
      </>
    )
  } else if (task) {
    details = (
      <p>
        {task.completedAt} · {task.id}
      </p>
    )
  }
  const title = (
    <button
      type="button"
      className="ra-task-title"
      aria-expanded={working && openAgent ? undefined : expanded}
      onClick={working && openAgent ? openAgent : toggle}
    >
      <span>{row.title}</span>
      {subtitle &&
        (!board || expanded || row.heading === 'Needs you' || (working && !openAgent)) && (
          <small
            className={
              row.heading === 'Needs you' ? 'text-agent-attention' : 'text-workbench-muted'
            }
          >
            {subtitle}
          </small>
        )}
    </button>
  )
  const buttons = <div className="flex shrink-0 gap-1.5">{actions}</div>
  return (
    <article
      data-expanded={expanded}
      data-id={row.id}
      className={board ? 'ra-task-card' : 'ra-task-row'}
    >
      {board ? (
        <>
          {title}
          <footer>
            {task ? icon : mark}
            {row.project}
            {buttons}
          </footer>
        </>
      ) : (
        <div className="ra-task-line">
          {mark}
          {title}
          {buttons}
          <span className="ra-task-project">{filtered ? '' : row.project}</span>
          {'idea' in row ? (
            <span className="w-[58px] text-right text-xs text-ra-meta">
              {shortDate(row.idea.date)}
            </span>
          ) : (
            <span className="grid w-4 place-items-center">{icon}</span>
          )}
        </div>
      )}
      {expanded && <div className="ra-task-details">{details}</div>}
    </article>
  )
}
