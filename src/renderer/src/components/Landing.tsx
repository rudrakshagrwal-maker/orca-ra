import { useOptionalShortcutLabel } from '@/hooks/useShortcutLabel'
import { useTranslate } from '@/i18n/use-translate'

// RA 7 Dec: the empty screen is an empty terminal pane, no logo.
export default function Landing({ embedded = false }: { embedded?: boolean }): React.JSX.Element {
  const t = useTranslate()
  const shortcut = useOptionalShortcutLabel('app.newAgentBar')

  return (
    <div className={`ra-landing absolute inset-0${embedded ? ' ra-landing--embedded' : ''}`}>
      <div className="ra-landing-pane">
        <span>{t('ra.landing.empty', 'No agent open.')} </span>
        <button
          type="button"
          className="hover:underline focus-visible:outline-1 focus-visible:outline-ring"
          onClick={() => window.dispatchEvent(new Event('ra:open-new-agent'))}
        >
          {t('ra.landing.newAgent', 'New agent')}
        </button>
        {shortcut ? <span> {shortcut}</span> : null}
      </div>
    </div>
  )
}
