import { useCallback, useEffect, useRef, useState } from 'react'
import { syncWindowPaintings, windowPaintingChanges } from '@/app-shell/appearance/window-paintings'
import { useConfirmationDialog } from '@/components/confirmation-dialog-context'
import { Button } from '@/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { useTranslate } from '@/i18n/use-translate'
import type { PreloadApi } from '../../../../../preload/api-types'

type WindowPaintingPickerProps = {
  library: NonNullable<PreloadApi['ui']['windowPaintings']>
  selected?: string | null
  enabled: boolean
  onSelect: (name: string | null | undefined) => void
}

export function WindowPaintingPicker({
  library,
  selected,
  enabled,
  onSelect
}: WindowPaintingPickerProps): React.JSX.Element {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const [paintings, setPaintings] = useState<{ name: string; src: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const inFlight = useRef(false)

  const refresh = useCallback(
    async (action?: () => Promise<boolean>): Promise<void> => {
      if (inFlight.current) {
        return
      }
      inFlight.current = true
      setBusy(true)
      setError(false)
      let success = true
      try {
        if (action) {
          success = await action()
        }
      } catch {
        success = false
      }
      try {
        success = (await syncWindowPaintings()) && success
        setPaintings(await library.thumbnails())
      } catch {
        success = false
      } finally {
        inFlight.current = false
        setBusy(false)
        setError(!success)
      }
    },
    [library]
  )

  useEffect(() => {
    const onFocus = (): void => void refresh()
    onFocus()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refresh])

  const tileClass = 'h-14 w-24 shrink-0 aria-pressed:ring-1 aria-pressed:ring-foreground'
  const removeLabel = t('settings.appearance.paintingRemove', 'Remove')

  return (
    <div className="space-y-2 pb-3" aria-busy={busy}>
      <div className="scrollbar-sleek flex gap-2 overflow-x-auto p-1">
        <Button
          variant="outline"
          size="xs"
          className={tileClass}
          aria-pressed={!enabled}
          onClick={() => onSelect(undefined)}
        >
          {t('settings.appearance.paintingNone', 'None')}
        </Button>
        <Button
          variant="outline"
          size="xs"
          className={tileClass}
          aria-pressed={enabled && !paintings.some(({ name }) => name === selected)}
          onClick={() => onSelect(null)}
        >
          {t('settings.appearance.paintingRotate', 'Rotate hourly')}
        </Button>
        {paintings.map(({ name, src }) => (
          <ContextMenu key={name}>
            <ContextMenuTrigger asChild>
              <Button
                variant="outline"
                size="xs"
                className={`${tileClass} overflow-hidden p-0`}
                aria-label={name}
                aria-pressed={enabled && name === selected}
                title={name}
                onClick={() => onSelect(name)}
              >
                <img src={src} alt="" draggable={false} className="size-full object-cover" />
              </Button>
            </ContextMenuTrigger>
            <ContextMenuContent>
              <ContextMenuItem
                disabled={busy}
                variant="destructive"
                onSelect={() =>
                  void refresh(async () => {
                    const confirmed = await confirm({
                      title: t('settings.appearance.paintingConfirmRemove', 'Remove {{name}}?', {
                        name
                      }),
                      description: t(
                        'settings.appearance.paintingConfirmRemoveDescription',
                        'This deletes the saved JPEG and its source if Orca recorded one.'
                      ),
                      confirmLabel: removeLabel,
                      confirmVariant: 'destructive'
                    })
                    if (confirmed && (await library.remove(name))) {
                      if (name === selected) {
                        onSelect(enabled ? null : undefined)
                      }
                      windowPaintingChanges.dispatchEvent(
                        new CustomEvent('change', { detail: name })
                      )
                    }
                    return true
                  })
                }
              >
                {removeLabel}
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void refresh(library.add)}
        >
          {t('settings.appearance.paintingAdd', 'Add painting')}
        </Button>
        <Button
          variant="link"
          size="inline"
          onClick={() => void library.openFolder().catch(() => setError(true))}
        >
          {t('settings.appearance.paintingOpenFolder', 'Open folder')}
        </Button>
      </div>
      {error && (
        <p className="text-settings-detail text-destructive" role="alert">
          {t(
            'settings.appearance.paintingError',
            'Some painting files could not be opened or updated.'
          )}
        </p>
      )}
    </div>
  )
}
