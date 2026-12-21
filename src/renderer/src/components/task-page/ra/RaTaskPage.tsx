import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ShortcutKeyCombo } from '@/components/ShortcutKeyCombo'
import { hasVisibleOverlay } from '@/lib/overlay-interaction/visible-overlay'
import type { TaskCompany } from '../../../../../shared/ra-tasks'
import { Details, Dot, shortDate, TaskMenu, TaskRow } from './TaskRow'
import { useLiveTaskAgents, usePlansPage } from './use-ra-task-data'
import { companies, groupPage, reviewAction, type PageRow } from './ra-task-list'
import './ra-task-page.css'

const batch = 8
const isReview = (lane: string) => lane === 'old' || lane === 'i-old'

export function RaTaskPage({ initialId = '' }: { initialId?: string }) {
  const [view, setView] = useState<'Tasks' | 'Ideas'>('Tasks')
  const [drafts, setDrafts] = useState({ Tasks: '', Ideas: '' })
  const [block, setBlock] = useState<{ id: string; reason: string }>()
  const [typing, setTyping] = useState(false)
  const [fold, setFold] = useState('')
  const [expanded, setExpanded] = useState('')
  const [shown, setShown] = useState<Record<string, number>>({})
  const [target, setTarget] = useState(initialId)
  const input = useRef<HTMLInputElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const links = useLiveTaskAgents()
  const ideas = view === 'Ideas'
  const { page, error, busy, save, reload } = usePlansPage(
    Boolean(typing || drafts[view] || expanded || isReview(fold)),
    (action) => {
      setExpanded('')
      if (action.route === 'page/block') {
        setBlock(undefined)
      }
      if (action.route === 'task/quick' || action.route === 'seed/add') {
        setDrafts((prev) => ({ ...prev, [view]: '' }))
        requestAnimationFrame(() => input.current?.focus())
      }
    },
    setExpanded
  )
  const lanes = useMemo(() => (page ? groupPage(page) : new Map<string, PageRow[]>()), [page])
  const top = lanes.get(ideas ? 'i-top' : 'today') ?? []
  const group = lanes.get(fold) ?? []
  const review = isReview(fold) ? (group.find((row) => row.id === expanded) ?? group[0]) : undefined
  const [total, setTotal] = useState(0)
  const completed = page?.completed.find((row) => row.id === expanded)
  const focus = useRef('')

  useEffect(() => {
    const open = (event: Event) => {
      const id = (event as CustomEvent<string>).detail
      if (id) {
        setTarget(id)
      }
    }
    window.addEventListener('ra:open-tasks', open)
    return () => window.removeEventListener('ra:open-tasks', open)
  }, [])
  useLayoutEffect(() => {
    const id = target || expanded
    if (!page || !id || (!target && ideas)) {
      return
    }
    const lane = page.tasks.find((t) => t.id === id)?.lane
    if (!target && !lane && !completed) {
      setExpanded('')
      return
    }
    const rows = lanes.get(lane ?? '') ?? []
    const index = rows.findIndex((r) => r.id === id)
    if (
      !target &&
      (!lane || lane === 'today' || (lane === fold && index < (shown[lane] ?? batch)))
    ) {
      return
    }
    setFold(lane && lane !== 'today' ? lane : '')
    if (lane && index >= (shown[lane] ?? batch)) {
      setShown((prev) => ({ ...prev, [lane]: Math.ceil((index + 1) / batch) * batch }))
    }
    setTotal(rows.length)
    if (!target) {
      return
    }
    setView('Tasks')
    setExpanded(lane || page.completed.some((t) => t.id === target) ? target : '')
    focus.current = target
    setTarget('')
  }, [lanes, page, target, expanded, ideas, fold, shown, completed])
  useEffect(() => {
    if (!target && focus.current) {
      const el = pane.current?.querySelector<HTMLElement>(
        `[data-id="${CSS.escape(focus.current)}"]`
      )
      el?.scrollIntoView({ block: 'center' })
      el?.querySelector<HTMLElement>('[aria-expanded]')?.focus({ preventScroll: true })
      focus.current = ''
    }
  }, [target, expanded])

  function decide(row: PageRow, keep: boolean) {
    save(
      reviewAction(row, keep),
      keep ? `Kept in ${companies[row.company]}` : ideas ? 'Killed' : 'Dropped'
    )
  }
  useEffect(() => {
    if (!review || busy || error || (expanded && expanded !== review.id)) {
      return
    }
    const key = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.repeat ||
        e.isComposing ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') ||
        (e.target instanceof Element &&
          e.target.closest('input,textarea,[contenteditable=true]')) ||
        hasVisibleOverlay()
      ) {
        return
      }
      e.preventDefault()
      decide(review, e.key === 'ArrowRight')
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  const actions = { save, reload, block, setBlock }
  const draw = (row: PageRow, hideDot = false) => (
    <TaskRow
      key={row.id}
      row={row}
      hideDot={hideDot}
      expanded={expanded === row.id}
      toggle={() => setExpanded(expanded === row.id ? '' : row.id)}
      {...actions}
      openAgent={links.get(row.id)}
    />
  )
  function section(lane: string, name: string, company?: TaskCompany) {
    const open = lane === fold
    const rows = lanes.get(lane) ?? []
    const count = shown[lane] ?? batch
    return (
      <section key={lane} className="ra-task-fold">
        <Button
          variant="ghost"
          aria-expanded={open}
          className="ra-fold-title"
          onClick={() => {
            setFold(open ? '' : lane)
            setExpanded('')
            setTotal(rows.length)
          }}
        >
          {company && <Dot company={company} />}
          <span className="flex-1 text-left">{name}</span>
          <span className="font-normal text-[13px] tabular-nums text-muted-foreground">
            {rows.length}
          </span>
          <ChevronRight
            className={`size-3 text-muted-foreground motion-safe:transition-transform ${
              open ? 'rotate-90' : ''
            }`}
          />
        </Button>
        {open &&
          (!rows.length ? (
            <p className="ra-task-empty">{isReview(lane) ? 'All clear.' : 'Nothing here.'}</p>
          ) : review ? (
            <TaskMenu key={review.id} row={review} save={save}>
              <div className="ra-task-review" data-id={review.id}>
                <small>
                  {companies[review.company]} · added{' '}
                  {shortDate('task' in review ? review.added : review.date)}
                </small>
                <Button
                  variant="ghost"
                  className="ra-review-title"
                  aria-expanded={expanded === review.id}
                  onClick={() => setExpanded(expanded === review.id ? '' : review.id)}
                >
                  {'task' in review ? review.task : review.title}
                </Button>
                {review.label?.why && <small>{review.label.why}</small>}
                {expanded === review.id && (
                  <div className="text-sm text-muted-foreground">
                    <Details row={review} {...actions} openAgent={links.get(review.id)} />
                  </div>
                )}
                <div className="ra-task-actions">
                  <Button variant="secondary" onClick={() => decide(review, false)}>
                    ← {ideas ? 'Kill' : 'Drop'}
                  </Button>
                  <Button onClick={() => decide(review, true)}>Keep →</Button>
                </div>
                <div className="mt-4 h-0.5 bg-border">
                  <div
                    className="h-full bg-chart-2 motion-safe:transition-[width]"
                    style={{ width: `${100 * (1 - rows.length / Math.max(total, rows.length))}%` }}
                  />
                </div>
              </div>
            </TaskMenu>
          ) : (
            <>
              {rows.slice(0, count).map((row) => draw(row, Boolean(company)))}
              {rows.length > count && (
                <Button
                  variant="ghost"
                  className="w-full h-11 text-[13px] text-muted-foreground"
                  onClick={() => setShown({ ...shown, [lane]: count + batch })}
                >
                  Show {Math.min(batch, rows.length - count)} more
                </Button>
              )}
            </>
          ))}
      </section>
    )
  }
  const placeholder = ideas ? 'Add an idea' : 'Add a task'
  return (
    <div ref={pane} className="ra-task-page scrollbar-sleek">
      {!page && error ? (
        <p role="alert" className="p-8 text-sm">
          Could not load tasks and ideas.{' '}
          <Button variant="secondary" disabled={error === 'retrying'} onClick={reload}>
            Try again
          </Button>
        </p>
      ) : !page ? (
        <p role="status" className="p-8 text-muted-foreground">
          Loading tasks and ideas…
        </p>
      ) : (
        <fieldset
          className="ra-task-wrap"
          disabled={busy}
          aria-busy={busy}
          onClickCapture={(event) => {
            if (event.detail > 1 && (event.target as Element).closest('button')) {
              event.stopPropagation()
            }
          }}
        >
          <header className="flex flex-wrap items-baseline justify-between gap-x-3 px-3.5 pb-[18px]">
            <nav className="flex gap-5">
              {(['Tasks', 'Ideas'] as const).map((tab) => (
                <Button
                  key={tab}
                  variant="ghost"
                  className="ra-task-tab"
                  aria-current={tab === view ? 'page' : undefined}
                  onClick={() => {
                    setView(tab)
                    setExpanded('')
                    setFold('')
                    if (pane.current) {
                      pane.current.scrollTop = 0
                    }
                  }}
                >
                  {tab}
                </Button>
              ))}
            </nav>
            <span className="text-[13px] text-muted-foreground">
              {ideas
                ? `${page.ideas.filter((r) => r.status === 'open').length} ideas`
                : top.length
                  ? `${top.length} for you today`
                  : 'All done for today'}
            </span>
          </header>
          <div className="ra-task-panel ra-task-add">
            <Input
              ref={input}
              surface="embedded"
              value={drafts[view]}
              onChange={(e) => setDrafts({ ...drafts, [view]: e.target.value })}
              placeholder={placeholder}
              aria-label={placeholder}
              autoComplete="off"
              maxLength={8000}
              onFocus={() => setTyping(true)}
              onBlur={() => setTyping(false)}
              onKeyDown={(e) => {
                const text = drafts[view].trim()
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.repeat && text) {
                  e.preventDefault()
                  save(
                    { route: ideas ? 'seed/add' : 'task/quick', text },
                    ideas ? 'Idea added' : 'Task added'
                  )
                }
              }}
            />
            <ShortcutKeyCombo keys={['Enter']} />
          </div>
          {completed && (
            <article data-id={completed.id} className="ra-task-panel p-4 mb-5">
              {completed.task}
              <p className="text-muted-foreground text-sm">
                Done at {completed.completedAt} · {completed.id}
              </p>
              <Button variant="ghost" onClick={() => setExpanded('')}>
                Close
              </Button>
            </article>
          )}
          <h2>{ideas ? 'Look at these first' : 'Today'}</h2>
          <section className="ra-task-panel mb-7">
            {top.length ? (
              top.map((row) => draw(row))
            ) : (
              <p className="ra-task-empty">
                {ideas ? 'You went through them all.' : 'Nothing left today.'}
              </p>
            )}
          </section>
          {!ideas && (
            <div className="ra-task-panel mb-7">
              {section('mine', 'More for you')}
              {section('run', 'Agents are working on')}
              {section('soon', 'Coming up')}
            </div>
          )}
          <h2>{ideas ? 'All ideas' : 'Everything else'}</h2>
          <div className="ra-task-panel">
            {(Object.keys(companies) as TaskCompany[]).map((company) =>
              section((ideas ? 'i-' : '') + company, companies[company], company)
            )}
            {ideas && section('i-park', 'Parked')}
            {ideas
              ? section('i-old', 'Probably covered already: keep or kill')
              : section('old', 'Old or messy: keep or drop')}
          </div>
        </fieldset>
      )}
    </div>
  )
}
