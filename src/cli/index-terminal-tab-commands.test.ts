import { expect, it, vi } from 'vitest'
import { TerminalTabCommand } from '../shared/rpc-contract/terminal-tab-command-params'
import { parseArgs, specPaths } from './args'
import { dispatch, type HandlerContext } from './dispatch'
import { TERMINAL_TAB_COMMAND_SPECS } from './specs/terminal-tab-commands'

it('routes tab commands to the desktop with one-based indexes, explicit pane targets and both outputs', async () => {
  const call = vi.fn(async (_method: string, params: unknown) => {
    const { action } = TerminalTabCommand.parse(params)
    return { ok: true, result: { action, worktreeId: 'repo::worktree', tabId: 'tab-a' } }
  })
  const client = { call } as unknown as HandlerContext['client']
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const cases: [string, string[], Record<string, unknown>][] = [
    [
      'focus-tab',
      ['--worktree', 'id:repo::worktree', '--index', '2'],
      { worktree: 'id:repo::worktree', index: 2 }
    ],
    ['next-tab', ['--worktree', 'id:repo::worktree'], { worktree: 'id:repo::worktree' }],
    ['previous-tab', ['--worktree', 'id:repo::worktree'], { worktree: 'id:repo::worktree' }],
    ['reopen-tab', ['--worktree', 'id:repo::worktree'], { worktree: 'id:repo::worktree' }],
    ['pin-tab', ['--terminal', 'term_a'], { terminal: 'term_a' }],
    ['unpin-tab', ['--terminal', 'term_a'], { terminal: 'term_a' }],
    [
      'set-tab-color',
      ['--terminal', 'term_a', '--color', 'none'],
      { terminal: 'term_a', color: null }
    ],
    ['maximize-pane', ['--terminal', 'term_a'], { terminal: 'term_a' }],
    ['restore-pane', ['--terminal', 'term_a'], { terminal: 'term_a' }],
    ['close-other-tabs', ['--terminal', 'term_a'], { terminal: 'term_a' }],
    ['close-tabs-to-right', ['--terminal', 'term_a'], { terminal: 'term_a' }],
    [
      'move-tab',
      ['--tab-id', 'editor-1', '--worktree', 'id:repo::worktree', '--group', 'group-2'],
      { tabId: 'editor-1', worktree: 'id:repo::worktree', groupId: 'group-2' }
    ]
  ]
  try {
    const specs = TERMINAL_TAB_COMMAND_SPECS
    for (const [action, flags, expected] of cases) {
      const parsed = parseArgs(
        ['terminal', action, ...flags, '--json'],
        specs.flatMap(specPaths),
        specs
      )
      await dispatch(parsed.commandPath, {
        flags: parsed.flags,
        client,
        cwd: process.cwd(),
        json: true
      })
      expect(call).toHaveBeenLastCalledWith('terminal.tabCommand', { action, ...expected })
      expect(JSON.parse(String(log.mock.lastCall?.[0])).result).toMatchObject({
        action,
        tabId: 'tab-a'
      })
    }
    await dispatch(['terminal', 'pin-tab'], {
      flags: new Map([['terminal', 'term_a']]),
      client,
      cwd: process.cwd(),
      json: false
    })
    expect(log).toHaveBeenLastCalledWith('pin-tab applied to tab-a.')
  } finally {
    log.mockRestore()
  }
})
