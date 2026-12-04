import { describe, expect, it } from 'vitest'
import { createProgramStatusProjector } from './agent-status-projector'

const osc = (body: string): string => `\x1b]7501;${body}\x1b\\`

function lastRootStates(data: string[]) {
  const projector = createProgramStatusProjector(() => 1000)
  return data.map((chunk) => {
    const payloads = projector.process(chunk).payloads
    const last = payloads.at(-1)?.payload
    return last && { state: last.state, sessionBoundary: last.sessionBoundary }
  })
}

describe('createProgramStatusProjector', () => {
  it('identifies OSC child agents and skips ordinary Claude shell tasks', () => {
    const projector = createProgramStatusProjector(() => 1000)
    projector.process(osc('state=working:app=claude-code'))
    const title = Buffer.from('Find v2 prompts').toString('base64')
    const shell = Buffer.from('echo codex exec research').toString('base64')
    const codex = Buffer.from('codex exec research').toString('base64')
    const claude = Buffer.from('claude -p research').toString('base64')
    const result = projector.process(
      osc(`state=working:id=buqctsuiy:msg=${shell}`) +
        osc(`state=working:id=a12345:title=${title}:msg=${shell}`) +
        osc(`state=working:id=b12345678:app=claude-code:msg=${codex}`) +
        osc('state=working:id=b23456789:app=agy') +
        osc(`state=working:id=b34567890:msg=${claude}`)
    )
    const children = result.payloads.at(-1)?.payload.subagents
    expect(children?.map(({ startedAt: _startedAt, ...child }) => child)).toEqual([
      { id: 'a12345', state: 'working', description: 'Find v2 prompts' },
      { id: 'b12345678', state: 'working', kind: 'command', agentType: 'codex' },
      { id: 'b23456789', state: 'working', kind: 'command', agentType: 'antigravity' },
      { id: 'b34567890', state: 'working', kind: 'command', agentType: 'claude' }
    ])
  })

  it('ends an OpenCode turn on idle but not its startup', () => {
    // Captured from OpenCode 2.2.5, which never reports done.
    const session = 'ses_e57cc6093ffeU9dbfhOFmwKNgt'
    expect(
      lastRootStates([
        osc('state=idle:app=opencode'),
        osc('state=working:app=opencode') + osc(`state=working:id=${session}:app=opencode`),
        osc(`state=clear:id=${session}`) + osc('state=idle:app=opencode')
      ])
    ).toEqual([
      { state: 'done', sessionBoundary: true },
      { state: 'working', sessionBoundary: undefined },
      { state: 'done', sessionBoundary: undefined }
    ])
  })
})
