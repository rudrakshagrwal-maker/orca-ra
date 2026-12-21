import { expect, it } from 'vitest'
import type { WorkspaceSessionState } from '../../../../shared/workspace-session/workspace-session-state-types'
import { resolveTerminalSessionWorktreeId } from './runtime-worktree-path-identity'

it('keeps the saved spelling until a replacement map makes the terminal identity ambiguous', () => {
  const session: WorkspaceSessionState = {
    activeRepoId: null,
    activeWorktreeId: null,
    activeTabId: null,
    tabsByWorktree: { 'repo::C:\\Work\\tree': [] },
    terminalLayoutsByTabId: {},
    activeTabIdByWorktree: { 'repo::C:\\Work\\tree': 'tab' }
  }
  expect(resolveTerminalSessionWorktreeId(session, 'repo::C:/Work/tree')).toBe(
    'repo::C:\\Work\\tree'
  )
  session.activeTabIdByWorktree = { 'repo::C:/Work/tree': 'other' }
  expect(resolveTerminalSessionWorktreeId(session, 'repo::C:/Work/tree')).toBeNull()
  session.tabsByWorktree = {}
  expect(resolveTerminalSessionWorktreeId(session, 'repo::C:\\Work\\tree')).toBe(
    'repo::C:/Work/tree'
  )
})
