import { z } from 'zod'

const name = z.string().trim().min(1).max(256)

export const OPEN_EXCALIDRAW_ACTION = 'app.openExcalidraw'

export const DesktopNotification = z.strictObject({ title: name, body: z.string().max(4096) })

export const DesktopCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('run'),
    id: name,
    args: z.record(name, z.string()).default({})
  }),
  z.strictObject({
    action: z.literal('activity'),
    enabled: z.boolean().optional(),
    grouping: z.enum(['session', 'priority']).optional()
  }),
  z.strictObject({
    action: z.literal('sidebar-resize'),
    width: z.number().int().min(208).max(500)
  }),
  z.strictObject({
    action: z.literal('sidebar-sort'),
    sort: z.enum(['recent', 'name', 'manual']),
    projects: z.boolean().default(false)
  }),
  z.strictObject({
    action: z.literal('sidebar-group'),
    group: z.enum(['Machine', 'Company', 'State', 'Time'])
  }),
  z.strictObject({ action: z.literal('sidebar-host'), host: name }),
  z.strictObject({
    action: z.literal('sidebar-view'),
    view: z.enum(['projects', 'files', 'search'])
  }),
  z.strictObject({ action: z.literal('new-agent'), project: name.optional() }),
  z.strictObject({ action: z.literal('painting'), name: name.optional() }),
  z.strictObject({
    action: z.literal('keep-awake'),
    mode: z.enum(['off', 'while-working', 'always']).optional()
  }),
  z.strictObject({ action: z.literal('keybindings-get'), id: name.optional() }),
  z.strictObject({
    action: z.literal('keybindings-set'),
    id: name,
    bindings: z.array(z.string()).nullable()
  })
])

export type DesktopCommand = z.infer<typeof DesktopCommand>
export type DesktopCommandRequest = DesktopCommand & { requestId: string }
export type DesktopCommandReply = { requestId: string } & ({ result: unknown } | { error: string })
