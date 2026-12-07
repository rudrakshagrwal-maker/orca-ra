import * as z from 'zod'
import { requiredString } from './rpc-param-primitives'
import { TerminalHandle } from './terminal-unary-params'

const worktree = requiredString('Missing workspace selector').optional()
const direction = z.enum(['left', 'right', 'up', 'down'])
const groupId = requiredString('Missing destination group')
const target = requiredString('Missing target pane')
const tabTarget = z.object({
  terminal: TerminalHandle.shape.terminal.optional(),
  tabId: requiredString('Missing unified tab ID').optional(),
  worktree
})

export const TerminalTabCommand = z
  .discriminatedUnion('action', [
    z.object({ action: z.literal('focus-tab'), index: z.number().int().positive(), worktree }),
    z.object({ action: z.enum(['next-tab', 'previous-tab', 'reopen-tab']), worktree }),
    TerminalHandle.extend({ action: z.enum(['maximize-pane', 'restore-pane', 'equalize-panes']) }),
    tabTarget.extend({
      action: z.enum(['pin-tab', 'unpin-tab', 'close-other-tabs', 'close-tabs-to-right'])
    }),
    tabTarget.extend({ action: z.literal('move-tab'), groupId }),
    TerminalHandle.extend({ action: z.literal('focus-pane'), direction }),
    TerminalHandle.extend({ action: z.literal('resize-pane'), ratio: z.number().gt(0).lt(1) }),
    TerminalHandle.extend({ action: z.literal('swap-panes'), target }),
    TerminalHandle.extend({
      action: z.literal('move-pane'),
      groupId: groupId.optional(),
      direction: direction.optional(),
      target: target.optional()
    }).refine(
      (params) =>
        params.groupId
          ? !(params.target || params.direction)
          : Boolean(params.target && params.direction),
      {
        message: 'Pass groupId or pass both a target and direction.'
      }
    ),
    TerminalHandle.extend({
      action: z.literal('set-tab-color'),
      color: z
        .string()
        .regex(/^#[0-9a-f]{3}([0-9a-f]{3})?$/i, 'Use a hex color')
        .nullable()
    })
  ])
  .refine(
    (params) => {
      if (
        !['pin-tab', 'unpin-tab', 'close-other-tabs', 'close-tabs-to-right', 'move-tab'].includes(
          params.action
        )
      )
        return true
      const terminal = 'terminal' in params && params.terminal
      const tabId = 'tabId' in params && params.tabId
      return tabId
        ? !terminal && Boolean('worktree' in params && params.worktree)
        : Boolean(terminal)
    },
    {
      message: 'Specify a terminal or a unified tab ID with a workspace.'
    }
  )
