import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { createEmptyRateLimitState } from '../../../../shared/rate-limit-state-factory'
import { SidebarAgentUsageRows } from './SidebarAgentUsage'

vi.mock('./use-sidebar-agent-usage', () => ({ useSidebarAgentUsage: () => null }))

it('shows Codex’s reported weekly percentage when it has no session quota', () => {
  const markup = renderToStaticMarkup(
    <SidebarAgentUsageRows
      usage={createEmptyRateLimitState({
        codex: {
          provider: 'codex',
          status: 'ok',
          session: null,
          weekly: {
            usedPercent: 0.8,
            windowMinutes: 10080,
            resetsAt: null,
            resetDescription: null
          },
          updatedAt: 1,
          error: null
        }
      })}
    />
  )
  expect(markup).toContain('Codex<b>0.8%</b>')
})
