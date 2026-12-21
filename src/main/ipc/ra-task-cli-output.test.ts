import { expect, it } from 'vitest'
import { parseTaskCliOutput, parseTaskCompletionLog, taskListOutput } from './ra-task-cli-output'

it('decodes the CLI list with Unicode and claimed paths intact', () => {
  const stdout = `[{"id":"T104","company":"EV","owner":"agy","task":"Review हिंदी | FAQ",
    "state":"doing","blocked_on":"","due":"after review","added":"2026-12-02",
    "files":["Projects/EcoValley/copy,hi.md","Projects/EcoValley/src"]}]\r\n`
  expect(parseTaskCliOutput(stdout, 0, taskListOutput)).toEqual([
    {
      id: 'T104',
      company: 'EV',
      owner: 'agy',
      task: 'Review हिंदी | FAQ',
      state: 'doing',
      blocked_on: '',
      due: 'after review',
      added: '2026-12-02',
      files: ['Projects/EcoValley/copy,hi.md', 'Projects/EcoValley/src']
    }
  ])
})

it('rejects misleading success output and surfaces the CLI error on failure', () => {
  expect(() => parseTaskCliOutput('{"id":"T104"}', 0, taskListOutput)).toThrow('invalid task data')
  expect(() => parseTaskCliOutput('unexpected output', 0, taskListOutput)).toThrow(
    'did not return JSON'
  )
  expect(() =>
    parseTaskCliOutput(
      '{"error":"Unblock T104 before starting it."}',
      1,
      taskListOutput,
      'Generic Python diagnostic'
    )
  ).toThrow('Unblock T104 before starting it.')
})

it('shows the final traceback line with terminal controls and private paths removed', () => {
  const stderr = [
    'Traceback (most recent call last):',
    '  File "C:\\Users\\test\\tasks.py", line 12',
    '\x1b[31mPermissionError: could not open "C:\\Users\\test\\Tasks.md"\x1b[0m',
    ''
  ].join('\r\n')
  expect(() => parseTaskCliOutput('', 1, taskListOutput, stderr)).toThrow(
    /^PermissionError: could not open "\[path\]"$/
  )
})

it('reads the CLI ledger in reverse completion order', () => {
  expect(
    parseTaskCompletionLog(
      [
        '09:20:45 · STATE · T104 done · [EV/agy] Review हिंदी | FAQ',
        '09:22:01 · STATE · T105 done · [SIDE/RA] Check [links]',
        ''
      ].join('\r\n')
    )
  ).toEqual([
    { id: 'T105', company: 'SIDE', owner: 'RA', task: 'Check [links]', completedAt: '09:22:01' },
    { id: 'T104', company: 'EV', owner: 'agy', task: 'Review हिंदी | FAQ', completedAt: '09:20:45' }
  ])
})

it('removes reopened completions and counts only the latest finish', () => {
  const history = [
    '09:20:45 · STATE · T104 done · [EV/agy] Check price',
    '09:21:45 · STATE · T105 dropped · [EV/agy] Check label',
    '09:22:45 · STATE · T104 reopened · [EV/agy] Check price',
    '09:23:45 · STATE · T105 reopened · [EV/agy] Check label'
  ].join('\n')
  expect(parseTaskCompletionLog(history)).toEqual([])
  expect(
    parseTaskCompletionLog(`${history}\n09:24:45 · STATE · T104 done · [EV/agy] Check new price`)
  ).toEqual([
    { id: 'T104', company: 'EV', owner: 'agy', task: 'Check new price', completedAt: '09:24:45' }
  ])
})
