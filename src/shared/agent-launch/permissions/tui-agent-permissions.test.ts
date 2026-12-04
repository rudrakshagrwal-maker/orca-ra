import { describe, expect, it } from 'vitest'
import { applyAgentPermissionMode, resolveAgentPermissionModeSummary } from './tui-agent-permissions'

describe('tui agent permissions', () => {
  it.each([
    ['yolo', '--yolo'],
    ['manual', '']
  ] as const)(
    'applies auto to supporting agents while preserving the %s policy elsewhere',
    (mode, hermesArgs) => {
      const previous = applyAgentPermissionMode({ mode })
      const automatic = applyAgentPermissionMode({ mode: 'auto', ...previous })

      expect(automatic.agentDefaultArgs).toMatchObject({
        claude: '--permission-mode auto',
        codex: '--approve-for-me',
        hermes: hermesArgs
      })
      expect(resolveAgentPermissionModeSummary(automatic)).toBe('auto')
      expect(applyAgentPermissionMode({ mode, ...automatic })).toEqual(previous)
    }
  )


  it('preserves custom arguments and retired provider settings when applying manual mode', () => {
    const result = applyAgentPermissionMode({
      mode: 'manual',
      agentDefaultArgs: {
        claude: '--dangerously-skip-permissions',
        codex: '--model gpt-5'
      },
      agentDefaultEnv: { goose: { GOOSE_MODE: 'auto' } }
    })

    expect(result.agentDefaultArgs.claude).toBe('')
    expect(result.agentDefaultArgs.codex).toBe('--model gpt-5')
    expect(result.agentDefaultEnv.goose).toEqual({ GOOSE_MODE: 'auto' })
  })
})
