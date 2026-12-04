import { expect, it } from 'vitest'
import type { SleepingAgentSessionRecord } from './agent-session-resume'
import {
  liveResumeRecordChange,
  shouldUseStatusForColdRestore
} from './agent-resume-record-from-status'

it('restores the latest Claude session in a pane even after its turn finishes', () => {
  const saved: SleepingAgentSessionRecord = {
    paneKey: 'tab-1:1',
    tabId: 'tab-1',
    worktreeId: 'wt-1',
    agent: 'claude',
    providerSession: { key: 'session_id', id: 'session-a' },
    prompt: '',
    state: 'done',
    capturedAt: 200,
    updatedAt: 200,
    origin: 'quit'
  }
  const finished = {
    agentType: 'claude',
    providerSession: { key: 'session_id' as const, id: 'session-b' },
    state: 'done' as const,
    updatedAt: 300
  }
  const chooseId = (status: typeof finished, record: SleepingAgentSessionRecord) =>
    (shouldUseStatusForColdRestore(status, record) ? status : record).providerSession.id

  expect(chooseId(finished, saved)).toBe('session-b')

  const newer = { ...saved, providerSession: finished.providerSession, updatedAt: 300 }
  const replay = {
    ...finished,
    providerSession: { ...finished.providerSession, id: saved.providerSession.id },
    updatedAt: 200
  }
  expect(chooseId(replay, newer)).toBe('session-b')
  expect(liveResumeRecordChange(newer, saved)).toBeNull()
})
