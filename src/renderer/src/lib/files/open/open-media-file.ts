import { toast } from 'sonner'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { translate } from '@/i18n/i18n'
import { filePreviewForPath } from '../../../../../shared/file-preview/file-preview-kind'
import type { RuntimeFileReadArgs } from '@/runtime/files/runtime-file-client-types'
import { openRuntimeFileWithDefaultApp } from '@/runtime/files/reads/runtime-file-default-app-open'

export function opensInDefaultApp(path: string): boolean {
  const kind = filePreviewForPath(path)?.kind
  return (
    !isPairedWebClientWindow() &&
    (kind === 'image' || kind === 'video' || kind === 'pdf' || /\.heic$/i.test(path))
  )
}

export async function openMediaFile(source: RuntimeFileReadArgs): Promise<void> {
  const opened = await openRuntimeFileWithDefaultApp(source).catch(() => false)
  if (!opened) {
    toast.error(
      translate('mediaPreview.openFailed', 'Could not open this file in the default app.')
    )
  }
}
