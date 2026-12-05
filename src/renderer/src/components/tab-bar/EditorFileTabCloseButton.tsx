import { X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

export function EditorFileTabCloseButton({
  showsSelectionChrome,
  label,
  className,
  onClose
}: {
  showsSelectionChrome: boolean
  label?: string
  className?: string
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <button
      // RA: Active tabs always expose close, including dirty files; inactive buttons take no title space.
      className={cn(
        'items-center justify-center w-4 h-4 rounded-sm text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:text-foreground focus-visible:bg-muted',
        showsSelectionChrome ? 'flex' : 'hidden group-hover:flex group-focus-within:flex',
        className
      )}
      type="button"
      // Share the real close affordance with simulator tabs so E2E exercises their actual button.
      data-tab-close-button="true"
      aria-label={
        label ?? t('auto.components.tab.bar.EditorFileTabCloseButton.4655cf570e', 'Close tab')
      }
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => {
        if (e.button === 0) {
          e.stopPropagation()
        }
      }}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }}
    >
      <X className="w-3 h-3" />
    </button>
  )
}
