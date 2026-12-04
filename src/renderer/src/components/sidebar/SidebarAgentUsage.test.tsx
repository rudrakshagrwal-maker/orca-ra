import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { createEmptyRateLimitState } from '../../../../shared/rate-limit-state-factory'
import { SidebarAgentUsageRows } from './SidebarAgentUsage'

vi.mock('./use-sidebar-agent-usage', () => ({ useSidebarAgentUsage: () => null }))

it('shows the reported weekly percentage without a blank Codex 5-hour row', () => {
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
  const codex = markup.match(/aria-label="codex usage">([\s\S]*?)<\/section>/)?.[1]
  expect(codex).toContain('>7d<')
  expect(codex).toContain('>0.8%<')
  expect(codex).not.toContain('>5h<')
})
