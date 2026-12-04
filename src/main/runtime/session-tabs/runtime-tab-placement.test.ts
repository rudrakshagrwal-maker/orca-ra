import { expect, it } from 'vitest'
import type { Tab } from '../../../shared/tab-types'
import { makePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import { insertTabIdIntoOrder } from '../../../shared/workspace-layout/tab-order'
import type { WorkspaceSessionState } from '../../../shared/workspace-session/workspace-session-state-types'
import { resolveRuntimeTabPlacement } from './runtime-tab-placement'

it('inserts a runtime-created tab directly after its caller in the caller’s group', () => {
  const tab = (id: string, groupId: string, entityId = id): Tab => ({
    id,
    entityId,
    groupId,
    worktreeId: 'workspace',
    contentType: 'terminal',
    label: id,
    customLabel: null,
    color: null,
    sortOrder: 0,
    createdAt: 0
  })
  const tabs = [tab('other', 'active'), tab('agent', 'source', 'terminal'), tab('next', 'source')]
  const groups = [
    { id: 'active', worktreeId: 'workspace', activeTabId: 'other', tabOrder: ['other'] },
    { id: 'source', worktreeId: 'workspace', activeTabId: 'next', tabOrder: ['agent', 'next'] }
  ]
  const session: WorkspaceSessionState = {
    activeRepoId: null,
    activeWorktreeId: 'workspace',
    activeTabId: 'other',
    activeGroupIdByWorktree: { workspace: 'active' },
    tabsByWorktree: {},
    terminalLayoutsByTabId: {},
    unifiedTabs: { workspace: tabs },
    tabGroups: { workspace: groups }
  }
  const source = { paneKey: makePaneKey('terminal', 'a3333333-3333-4333-8333-333333333333') }
  const placement = resolveRuntimeTabPlacement(session, 'workspace', source)
  expect(placement).toEqual({ groupId: 'source', afterTabId: 'agent' })
  const destination = groups.find((group) => group.id === placement?.groupId)
  expect(
    insertTabIdIntoOrder(destination!.tabOrder, tabs, 'created', false, placement?.afterTabId)
  ).toEqual(['agent', 'created', 'next'])
  expect(resolveRuntimeTabPlacement(session, 'workspace', {})).toBeUndefined()
  expect(resolveRuntimeTabPlacement(session, 'different-workspace', source)).toBeUndefined()
})
