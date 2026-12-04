import { useId, useState } from 'react'
import type { RateLimitState, RateLimitWindow } from '../../../../shared/rate-limit-types'
import { useSidebarAgentUsage } from './use-sidebar-agent-usage'

function usagePercent(window: RateLimitWindow | null | undefined): string {
  return window ? `${Math.round(window.usedPercent * 10) / 10}%` : '—'
}

function UsageMeter({ value }: { value: number | undefined }) {
  return value === undefined ? (
    <span className="ra-usage-meter" aria-hidden />
  ) : (
    <meter
      className="ra-usage-meter"
      min={0}
      max={100}
      low={80}
      high={95}
      optimum={0}
      value={value}
      aria-hidden
    />
  )
}

function UsageWindow({ label, window }: { label: string; window: RateLimitWindow | null }) {
  const date = window?.resetsAt ? new Date(window.resetsAt) : null
  const reset =
    date && Number.isFinite(date.getTime())
      ? `${window && window.windowMinutes >= 10080 ? `${date.toLocaleDateString(undefined, { weekday: 'short' })} ` : ''}${date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false })}`
      : window?.resetDescription
  return (
    <>
      <span className="ra-usage-window">{label}</span>
      <span className="ra-usage-percent">{usagePercent(window)}</span>
      <UsageMeter value={window?.usedPercent} />
      <span className="ra-usage-reset">{reset || '—'}</span>
    </>
  )
}

export function SidebarAgentUsageRows({ usage }: { usage: RateLimitState | null }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className="ra-usage" data-open={open}>
      <button
        type="button"
        className="ra-usage-toggle"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        {(['claude', 'codex'] as const).map((provider) => (
          <span key={provider} className="ra-usage-summary">
            <UsageMeter value={usage?.[provider]?.weekly?.usedPercent} />
            <span>
              {provider === 'claude' ? 'Claude' : 'Codex'}{' '}
              <b>{usagePercent(usage?.[provider]?.weekly)}</b>
            </span>
          </span>
        ))}
      </button>
      <div className="ra-fold" id={id} inert={!open}>
        <div>
          {(['claude', 'codex'] as const).map((provider) => {
            const quota = usage?.[provider]
            const weeklyOnly =
              provider === 'codex' && quota?.status === 'ok' && quota.weekly && !quota.session
            return (
              <section
                className="ra-usage-agent"
                key={provider}
                aria-label={`${provider} usage`}
                title={quota?.error ?? undefined}
              >
                <h2>{provider === 'claude' ? 'Claude' : 'Codex'}</h2>
                <span className="ra-usage-reset">Resets</span>
                {!weeklyOnly && <UsageWindow label="5h" window={quota?.session ?? null} />}
                <UsageWindow label="7d" window={quota?.weekly ?? null} />
              </section>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export function SidebarAgentUsage() {
  return <SidebarAgentUsageRows usage={useSidebarAgentUsage()} />
}
