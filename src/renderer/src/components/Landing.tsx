import { useOptionalShortcutLabel } from '@/hooks/useShortcutLabel'
import { useTranslate } from '@/i18n/use-translate'

// RA 9 Dec: the empty screen is empty until a terminal or agent opens: one small sign in the middle.
export default function Landing({ embedded = false }: { embedded?: boolean }): React.JSX.Element {
  const t = useTranslate()
  const shortcut = useOptionalShortcutLabel('app.newAgentBar')

  return (
    <div className={`ra-landing absolute inset-0${embedded ? ' ra-landing--embedded' : ''}`}>
      <div className="ra-landing-sign">
        <span className="ra-landing-face" aria-hidden="true">
          (－_－) zzZ
        </span>
        <span>{t('ra.landing.empty', 'No agents running')}</span>
        <button
          type="button"
          className="ra-landing-hint hover:underline focus-visible:outline-1 focus-visible:outline-ring"
          onClick={() => window.dispatchEvent(new Event('ra:open-new-agent'))}
        >
          {t('ra.landing.newAgent', 'Wake one up')}
          {shortcut ? ` ${shortcut}` : ''}
        </button>
      </div>
    </div>
  )
}
