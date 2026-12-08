import type { RateLimitState, RateLimitWindow } from '../../../../shared/rate-limit-types'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

const providers = [
  { id: 'claude', label: 'Claude' },
  { id: 'codex', label: 'Codex' }
] as const

function usagePercent(window: RateLimitWindow | null | undefined): string {
  return window ? `${Math.round(window.usedPercent * 10) / 10}%` : '—'
}

function UsageMeter({ value }: { value: number | undefined }) {
  return value === undefined ? (
    <span className="ra-usage-meter" aria-hidden />
  ) : (
    <meter
      className="ra-usage-meter"
      data-high-usage={value > 90 || undefined}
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
      <span
        className="ra-usage-percent"
        data-high-usage={(window && window.usedPercent > 90) || undefined}
      >
        {usagePercent(window)}
      </span>
      <UsageMeter value={window?.usedPercent} />
      <span className="ra-usage-reset">{reset || '—'}</span>
    </>
  )
}

export function SidebarAgentUsageRows({ usage }: { usage: RateLimitState | null }) {
  return (
    <div className="ra-usage-details">
      {providers.map(({ id, label }) => {
        const quota = usage?.[id]
        const weeklyOnly =
          id === 'codex' && quota?.status === 'ok' && quota.weekly && !quota.session
        return (
          <section
            className="ra-usage-agent"
            key={id}
            aria-label={`${id} usage`}
            title={quota?.error ?? undefined}
          >
            <h2>{label}</h2>
            <span className="ra-usage-reset">Resets</span>
            {!weeklyOnly && <UsageWindow label="5h" window={quota?.session ?? null} />}
            <UsageWindow label="7d" window={quota?.weekly ?? null} />
          </section>
        )
      })}
    </div>
  )
}

export function SidebarAgentUsage({
  usage,
  memoryLabel
}: {
  usage: RateLimitState | null
  memoryLabel: string | null
}) {
  const readings = providers.flatMap(({ id, label }) => {
    const quota = usage?.[id]
    const window = quota?.session ?? quota?.weekly
    return quota?.status === 'ok' && window ? [{ id, label, window }] : []
  })

  return (
    <div className="ra-usage-summary-slot">
      {readings.length ? (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="ra-usage-summary"
              aria-label={`Usage details: ${readings.map(({ label, window }) => `${label} ${usagePercent(window)}`).join(', ')}`}
            >
              {readings.map(({ id, label, window }) => (
                <span key={id} data-high-usage={window.usedPercent > 90 || undefined}>
                  <span className="ra-usage-glyph" aria-hidden>
                    <AgentIcon agent={id} size={12} />
                  </span>
                  <span className="ra-usage-name">{label}</span>
                  <span>{usagePercent(window)}</span>
                </span>
              ))}
            </button>
          </PopoverTrigger>
          <PopoverContent
            side="top"
            align="start"
            sideOffset={8}
            className="ra-menu-surface w-56 p-2"
            aria-label="Usage details"
          >
            {memoryLabel ? (
              <div className="px-1 pb-2 text-xs text-muted-foreground">
                {memoryLabel} free on this laptop
              </div>
            ) : null}
            <SidebarAgentUsageRows usage={usage} />
          </PopoverContent>
        </Popover>
      ) : null}
    </div>
  )
}
