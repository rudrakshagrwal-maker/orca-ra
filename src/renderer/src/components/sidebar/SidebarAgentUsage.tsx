import type { RateLimitState } from '../../../../shared/rate-limit-types'
import { useSidebarAgentUsage } from './use-sidebar-agent-usage'

export function SidebarAgentUsageRows({ usage }: { usage: RateLimitState | null }) {
  return (['claude', 'codex'] as const).map((provider) => {
    const quota = usage?.[provider]
    const window = quota?.weekly ?? quota?.session
    const name = provider === 'claude' ? 'Claude' : 'Codex'
    const percent = window ? `${Math.round(window.usedPercent * 10) / 10}%` : 'n/a'
    return (
      <span
        key={provider}
        className="ra-usage-summary"
        title={
          window
            ? `${name} ${quota?.weekly ? 'weekly' : 'session'} usage`
            : `${name} usage unavailable`
        }
      >
        {name}
        <b>{percent}</b>
      </span>
    )
  })
}

export function SidebarAgentUsage() {
  return <SidebarAgentUsageRows usage={useSidebarAgentUsage()} />
}
