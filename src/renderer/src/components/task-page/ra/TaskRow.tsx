import { useState, type ReactElement } from 'react'
import { Circle, Diamond } from 'lucide-react'
import { toast } from 'sonner'
import { readIpcErrorMessage } from '@/runtime/errors/ipc-error'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { RaAgentTile } from '@/components/ra-board/RaAgentMark'
import { startRaTask } from '@/components/ra-new-agent/ra-task-start'
import {
  canRunTask,
  hasTaskGate,
  reviewedTask,
  type PlanTask,
  type TaskCompany,
  type TaskAgent
} from '../../../../../shared/ra-tasks'
import { companies, type PageRow, type Save } from './ra-task-list'

const agents = { codex: 'Codex', agy: 'Agy', claude: 'Claude', box: 'Hermes', RA: 'RA' }
const dotColors = {
  SAFURE: 'bg-chart-2',
  EV: 'bg-status-success',
  A2Z: 'bg-chart-4',
  SIDE: 'bg-status-warning',
  SETUP: 'bg-muted-foreground'
}
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC'
})
export function shortDate(day: string) {
  return /^\d{4}-\d\d-\d\d$/.test(day) && Number.isFinite(Date.parse(day))
    ? dateFormat.format(new Date(day))
    : ''
}

export function Dot({ company }: { company: TaskCompany }) {
  return (
    <span
      aria-label={companies[company]}
      className={`size-2 shrink-0 rounded-full ${dotColors[company]}`}
    />
  )
}

function RunMenu({ task, reload }: { task: PlanTask; reload: () => void }) {
  const [busy, setBusy] = useState(false)
  async function run(agent: TaskAgent) {
    setBusy(true)
    try {
      await startRaTask(task, agent)
    } catch (error) {
      toast.error(readIpcErrorMessage(error) ?? 'Could not start the agent.')
      reload()
    } finally {
      setBusy(false)
    }
  }
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" disabled={busy}>
          Run
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {(['codex', 'agy', 'claude'] as const).map((id) => (
          <DropdownMenuItem key={id} onSelect={() => void run(id)}>
            <RaAgentTile agent={id} />
            {agents[id]}
            {task.owner === id && (
              <span className="ml-auto text-xs text-muted-foreground">suggested</span>
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

type BlockDraft = { id: string; reason: string }
type DetailsProps = {
  row: PageRow
  save: Save
  openAgent?: () => void
  reload: () => void
  block?: BlockDraft
  setBlock: (draft?: BlockDraft) => void
}

export function Details({ row, save, openAgent, reload, block, setBlock }: DetailsProps) {
  const blocking = block?.id === row.id
  const { id, company } = row
  if (!('task' in row)) {
    return (
      <>
        {row.first_move ? (
          <p>
            <strong className="font-medium text-foreground">First step</strong> {row.first_move}
          </p>
        ) : (
          row.quote && <p className="text-foreground">{row.quote}</p>
        )}
        {companies[company]} · {shortDate(row.date)}
        {row.revisit && <p>Revisit when {row.revisit}</p>}
        <div className="ra-task-actions">
          <Button
            onClick={() =>
              save(
                { route: 'seed/make-task', id, company, project: row.project, mine: true },
                'Task added'
              )
            }
          >
            Make it a task
          </Button>
          {row.status === 'parked' ? (
            <Button
              variant="secondary"
              onClick={() => save({ route: 'seed/reopen', id }, 'Reopened')}
            >
              Reopen
            </Button>
          ) : (
            <Button variant="secondary" onClick={() => save({ route: 'seed/park', id }, 'Parked')}>
              Park
            </Button>
          )}
          <Button variant="secondary" onClick={() => save({ route: 'seed/kill', id }, 'Killed')}>
            Kill
          </Button>
        </div>
      </>
    )
  }
  const review = reviewedTask(row)
  const gated = hasTaskGate(row)
  return (
    <>
      {companies[company]} · added {shortDate(row.added)} · {id}
      <p>{row.blocked_on || row.last_note}</p>
      {gated && <p>Needs your approval before an agent can start.</p>}
      <div className="ra-task-actions">
        {openAgent && (
          <Button variant="secondary" onClick={openAgent}>
            Open agent
          </Button>
        )}
        {row.lane === 'run' ? (
          !openAgent && 'No linked agent tab'
        ) : (
          <>
            {row.lane !== 'today' && row.state !== 'blocked' && (
              <Button onClick={() => save({ route: 'page/today', id, review }, 'Moved to today')}>
                Do today
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={() => save({ route: 'page/agent', id, review }, 'Given to Codex')}
            >
              Give to an agent
            </Button>
            {row.lane === 'today' && (
              <Button
                variant="secondary"
                onClick={() => save({ route: 'page/later', id, review }, 'Moved out of today')}
              >
                Not today
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={() => save({ route: 'page/drop', id, review }, 'Dropped')}
            >
              Drop
            </Button>
            {!openAgent && canRunTask(row) && <RunMenu task={row} reload={reload} />}
            {row.state !== 'doing' && (
              <>
                {(gated || row.state === 'blocked') && (
                  <Button
                    variant="ghost"
                    onClick={() => save({ route: 'page/approve', id, review }, 'Approved')}
                  >
                    Approve
                  </Button>
                )}
                <Button
                  variant="ghost"
                  aria-expanded={blocking}
                  onClick={() => setBlock(blocking ? undefined : { id, reason: '' })}
                >
                  Block
                </Button>
              </>
            )}
          </>
        )}
      </div>
      {blocking && (
        <Input
          className="mt-2"
          aria-label="Reason to block"
          placeholder="What is blocking this task?"
          autoFocus={!block.reason}
          value={block.reason}
          onChange={(event) => setBlock({ id, reason: event.target.value })}
          onKeyDown={(e) => {
            const reason = e.currentTarget.value.trim()
            if (
              e.key === 'Enter' &&
              !e.repeat &&
              !e.nativeEvent.isComposing &&
              reason &&
              row.state !== 'doing'
            ) {
              save({ route: 'page/block', id, review, reason }, 'Blocked')
            }
          }}
        />
      )}
    </>
  )
}

export function TaskMenu({
  row,
  save,
  children
}: {
  row: PageRow
  save: Save
  children: ReactElement
}) {
  if (!('task' in row)) {
    return children
  }
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem
          variant="destructive"
          onSelect={() => save({ route: 'task/drop', id: row.id, review: reviewedTask(row) })}
        >
          Delete
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

export function TaskRow({
  row,
  expanded,
  toggle,
  save,
  openAgent,
  hideDot,
  ...actions
}: DetailsProps & {
  expanded: boolean
  toggle: () => void
  hideDot: boolean
}) {
  const task = 'task' in row ? row : undefined
  const running = row.lane === 'run'
  const right = task && (running ? agents[task.owner] : shortDate(task.due))
  return (
    <TaskMenu row={row} save={save}>
      <article data-id={row.id} className="ra-task-item">
        <div className="ra-task-line">
          {!task ? (
            <span className="ra-task-mark">
              <Diamond className="size-3" />
            </span>
          ) : running ? (
            <span className="ra-task-mark">
              <span className="size-2 rounded-full bg-chart-2 motion-safe:animate-pulse" />
            </span>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Mark done"
              className="ra-task-mark"
              onClick={() =>
                save({ route: 'page/done', id: row.id, review: reviewedTask(task) }, 'Done')
              }
            >
              <Circle className="size-[18px]" strokeWidth={1.5} />
            </Button>
          )}
          <Button
            variant="ghost"
            className="ra-task-title"
            aria-expanded={expanded}
            onClick={toggle}
          >
            <span>{'task' in row ? row.task : row.title}</span>
          </Button>
          {right && (
            <span
              className={`shrink-0 text-[13px] ${
                task?.due_soon && !running ? 'text-status-warning-text' : 'text-muted-foreground'
              }`}
            >
              {right}
            </span>
          )}
          {!hideDot && <Dot company={row.company} />}
        </div>
        {expanded && (
          <div className="ra-task-detail">
            <Details row={row} save={save} openAgent={openAgent} {...actions} />
          </div>
        )}
      </article>
    </TaskMenu>
  )
}
