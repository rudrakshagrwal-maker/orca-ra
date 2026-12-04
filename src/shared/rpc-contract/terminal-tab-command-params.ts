import * as z from 'zod'
import { requiredString } from './rpc-param-primitives'
import { TerminalHandle } from './terminal-unary-params'

const worktree = requiredString('Missing workspace selector').optional()

export const TerminalTabCommand = z.discriminatedUnion('action', [
  z.object({ action: z.literal('focus-tab'), index: z.number().int().positive(), worktree }),
  z.object({ action: z.enum(['next-tab', 'previous-tab', 'reopen-tab']), worktree }),
  TerminalHandle.extend({
    action: z.enum(['pin-tab', 'unpin-tab', 'close-other-tabs', 'maximize-pane', 'restore-pane'])
  }),
  TerminalHandle.extend({
    action: z.literal('set-tab-color'),
    color: z
      .string()
      .regex(/^#[0-9a-f]{3}([0-9a-f]{3})?$/i, 'Use a hex color')
      .nullable()
  })
])
