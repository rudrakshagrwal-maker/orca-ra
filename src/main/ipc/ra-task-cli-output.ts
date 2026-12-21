import { stripVTControlCharacters } from 'node:util'
import { z } from 'zod'
import { sanitizeAgentFailureDetail } from '../../shared/source-control/ai/generation/commit-message-agent-output'
import { redactString } from '../observability/redactor'
import { TASK_COMPANIES, TASK_OWNERS, taskFilters, type CompletedTask } from '../../shared/ra-tasks'

const identity = z.object({
  id: z.string().regex(/^T[0-9]{3,}$/),
  company: z.enum(TASK_COMPANIES),
  project: z.string().optional(),
  task: z.string().min(1),
  owner: z.enum(TASK_OWNERS)
})

const taskFields = identity.extend({
  blocked_on: z.string(),
  notes: z.string().optional(),
  tags: z.array(z.string()).optional(),
  due: z.string(),
  added: z.iso.date(),
  files: z.array(z.string())
})
const openTask = taskFields.extend({ state: z.enum(['doing', 'todo', 'blocked']) })
const changedTask = taskFields.extend({ state: z.enum(['doing', 'todo', 'blocked', 'done']) })
export const launchTaskOutput = openTask.extend({ tags: z.array(z.string()) }).loose()
export const ideaId = z.string().regex(/^[a-f0-9]{24}$/)
const label = z.object({ bucket: z.string().optional(), why: z.string().optional() }).nullable()
export const pageOutput = z.object({
  tasks: z.array(
    openTask
      .omit({ task: true, state: true })
      .extend({
        text: openTask.shape.task,
        status: openTask.shape.state,
        lane: z.string().min(1),
        tags: z.array(z.string()),
        last_note: z.string(),
        due_soon: z.boolean(),
        label
      })
      .transform(({ text, status, ...row }) => ({ ...row, task: text, state: status }))
  ),
  ideas: z.array(
    z.object({
      id: ideaId,
      title: z.string(),
      date: z.iso.date(),
      company: z.enum(TASK_COMPANIES),
      project: z.enum(taskFilters).optional(),
      status: z.string(),
      quote: z.string(),
      first_move: z.string(),
      context: z.string(),
      revisit: z.string(),
      lane: z.string().min(1),
      label
    })
  )
})
export const changeOutput = z.object({
  entry: z.looseObject({ token: z.string() }).nullable(),
  task_id: identity.shape.id.nullable(),
  warnings: z.array(z.string())
})

const cliError = z.object({ error: z.string().min(1) })

export function parseTaskCliOutput<T>(
  stdout: string,
  code: number | null,
  schema: z.ZodType<T>,
  stderr = ''
): T {
  let data: unknown
  try {
    data = JSON.parse(stdout)
  } catch {
    if (code !== 0) {
      const lines = stripVTControlCharacters(stderr).split(/\r\n?|\n|[\u2028\u2029]/u)
      for (const line of lines.toReversed()) {
        const detail = sanitizeAgentFailureDetail(redactString(line))
        if (detail) {
          throw new Error(detail)
        }
      }
    }
    throw new Error('The task CLI did not return JSON.')
  }
  if (code !== 0) {
    const failure = cliError.safeParse(data)
    throw new Error(failure.success ? failure.data.error : 'The task CLI command failed.')
  }
  const result = schema.safeParse(data)
  if (!result.success) {
    throw new Error('The task CLI returned invalid task data.')
  }
  return result.data
}

export const taskListOutput = z.array(openTask)
export const taskActionOutput = changedTask

export function parseTaskCompletionLog(log: string): CompletedTask[] {
  const completed = new Map<string, CompletedTask>()
  for (const line of log.split(/\r?\n/)) {
    const reopened = /^\d{2}:\d{2}:\d{2} · STATE · (T\d{3,}) reopened · /.exec(line)
    if (reopened) {
      completed.delete(reopened[1])
      continue
    }
    const entry =
      /^(\d{2}:\d{2}:\d{2}) · STATE · (T\d{3,}) done · \[([^/]+)\/([^\]]+)\] (.+)$/.exec(line)
    if (entry) {
      const [, completedAt, id, company, owner, task] = entry
      completed.set(id, { ...identity.parse({ id, company, owner, task }), completedAt })
    }
  }
  return [...completed.values()].toReversed()
}
