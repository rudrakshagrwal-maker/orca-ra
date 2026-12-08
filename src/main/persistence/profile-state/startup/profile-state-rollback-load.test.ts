import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { makeRepo, readPersistedStateJson } from '../../persistence-test-harness'
import { makeTerminalTab, TEST_LEAF_1, TEST_LEAF_2 } from '../../persistence-session-fixtures'
import type { Store } from '../../loading-store/store'
import { createProfileStateStore } from './profile-state-store-factory'

const WORKTREE_ID = 'repo-1::/worktree'
let directory: string
let store: Store | undefined

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'orca-rollback-load-'))
})

afterEach(async () => {
  await store?.freezeWritesAsync()
  store = undefined
  rmSync(directory, { recursive: true, force: true })
})

function loadProfile() {
  store = createProfileStateStore({
    dataFile: join(directory, 'orca-data.json'),
    databaseFile: join(directory, 'profile-state.db'),
    profileId: 'local-default'
  }).store
  return store
}

function unreadableBackups(): string[] {
  return readdirSync(directory)
    .filter((name) => name.startsWith('orca-data.json.unreadable.') && name.endsWith('.bak'))
    .map((name) => readFileSync(join(directory, name), 'utf8'))
}

it('loads sparse legacy sessions and round-trips fields introduced by a later build', () => {
  const dataFile = join(directory, 'orca-data.json')
  writeFileSync(
    dataFile,
    JSON.stringify({
      schemaVersion: 99,
      repos: [makeRepo({ id: 'repo-1' })],
      futureProjectSettings: { color: 'orange' },
      workspaceSession: {
        activeWorktreeId: WORKTREE_ID,
        activeTabId: 'agent-tab',
        tabsByWorktree: {
          [WORKTREE_ID]: [
            {
              ...makeTerminalTab({
                id: 'agent-tab',
                worktreeId: WORKTREE_ID,
                ptyId: null,
                launchAgent: 'claude'
              }),
              futureAgentPreference: 'resume'
            }
          ]
        },
        terminalLayoutsByTabId: {
          'agent-tab': {
            root: {
              type: 'split',
              direction: 'horizontal',
              first: { type: 'leaf', leafId: TEST_LEAF_1 },
              second: { type: 'leaf', leafId: TEST_LEAF_2 }
            },
            activeLeafId: TEST_LEAF_1,
            expandedLeafId: null,
            futureSplitPreference: 25
          }
        },
        futureWorkspacePreference: { pinned: true }
      },
      workspaceSessionsByHostId: {
        'runtime:paired': { activeWorktreeId: 'remote::/workspace', futureHostPreference: true }
      }
    })
  )

  const loaded = loadProfile()
  expect(loaded.getRepos()).toEqual([expect.objectContaining({ id: 'repo-1' })])
  const session = loaded.getWorkspaceSession()
  expect(session).toMatchObject({
    activeRepoId: null,
    activeWorktreeId: WORKTREE_ID,
    activeTabId: 'agent-tab',
    tabsByWorktree: { [WORKTREE_ID]: [{ id: 'agent-tab', launchAgent: 'claude' }] },
    terminalLayoutsByTabId: {
      'agent-tab': {
        root: {
          type: 'split',
          first: { leafId: TEST_LEAF_1 },
          second: { leafId: TEST_LEAF_2 }
        }
      }
    }
  })
  expect(loaded.getWorkspaceSession('runtime:paired').activeWorktreeId).toBe('remote::/workspace')
  loaded.stageWorkspaceSessionBeforeUnload({
    activeRepoId: 'repo-1',
    activeWorktreeId: WORKTREE_ID,
    activeTabId: 'agent-tab',
    tabsByWorktree: session.tabsByWorktree,
    terminalLayoutsByTabId: session.terminalLayoutsByTabId
  })
  loaded.flushOrThrow()

  expect(JSON.parse(readPersistedStateJson(dataFile, 'local-default'))).toMatchObject({
    schemaVersion: 99,
    futureProjectSettings: { color: 'orange' },
    workspaceSession: {
      futureWorkspacePreference: { pinned: true },
      tabsByWorktree: { [WORKTREE_ID]: [{ futureAgentPreference: 'resume' }] },
      terminalLayoutsByTabId: { 'agent-tab': { futureSplitPreference: 25 } }
    },
    workspaceSessionsByHostId: { 'runtime:paired': { futureHostPreference: true } }
  })
  expect(unreadableBackups()).toEqual([])
})

it('keeps the original bytes beside an unreadable legacy profile before recovering', () => {
  const dataFile = join(directory, 'orca-data.json')
  writeFileSync(dataFile, '{"workspaceSession":{"activeTabId":')
  writeFileSync(`${dataFile}.bak.0`, '{"settings":{"theme":"dark"}}')

  expect(loadProfile().getSettings().theme).toBe('dark')
  expect(unreadableBackups()).toEqual(['{"workspaceSession":{"activeTabId":'])
})

it('backs up unreadable session data before saving the readable parts', () => {
  const dataFile = join(directory, 'orca-data.json')
  const original = '{"workspaceSession":false,"settings":{"theme":"dark"}}'
  writeFileSync(dataFile, original)

  const loaded = loadProfile()
  expect(loaded.getSettings().theme).toBe('dark')
  expect(loaded.getWorkspaceSession().tabsByWorktree).toEqual({})
  expect(unreadableBackups()).toEqual([original])
})
