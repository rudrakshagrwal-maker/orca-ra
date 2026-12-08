import type { CommandSpec } from '../command-spec'

export const CHECKPOINT_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['checkpoint', 'list'],
    summary: 'List checkpoints for an agent pane',
    usage: 'orca checkpoint list --pane <pane-key> [--worktree <selector>] [--json]',
    allowedFlags: ['pane', 'worktree']
  },
  {
    path: ['checkpoint', 'diff'],
    summary: 'Show the diff saved in a checkpoint',
    usage: 'orca checkpoint diff <number> --pane <pane-key> [--worktree <selector>] [--json]',
    positionalArgs: ['number'],
    allowedFlags: ['pane', 'worktree']
  },
  {
    path: ['checkpoint', 'rewind'],
    summary: 'Restore a checkpoint after saving the current files',
    usage:
      'orca checkpoint rewind <number> --pane <pane-key> [--worktree <selector>] --yes [--json]',
    positionalArgs: ['number'],
    allowedFlags: ['pane', 'worktree', 'yes'],
    destructive: true
  }
]
