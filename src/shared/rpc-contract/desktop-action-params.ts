import { z } from 'zod'
import { FORK_SETTINGS_NAV_TARGETS } from '../settings-navigation-targets'
import type { ExecutionHostId } from '../execution-host'

export type DesktopSettingsTarget = {
  pane: (typeof FORK_SETTINGS_NAV_TARGETS)[number]
  repoId: string | null
  hostId?: ExecutionHostId
}

export type ProjectFold = { projectId: string; open: boolean }

export const DesktopAction = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('toggle-sidebar') }),
  z.strictObject({ action: z.literal('refresh-server-catalog') }),
  z.strictObject({ action: z.literal('set-project-fold'), repo: z.string().min(1), open: z.boolean() }),
  z.strictObject({
    action: z.literal('open-settings'),
    pane: z.enum(FORK_SETTINGS_NAV_TARGETS).optional(),
    repo: z.string().min(1).optional()
  })
]).superRefine((action, context) => {
  if (action.action === 'open-settings' && (action.pane === 'repo') !== Boolean(action.repo)) {
    context.addIssue({ code: 'custom', path: ['repo'], message: 'The repo page requires --repo.' })
  }
})
