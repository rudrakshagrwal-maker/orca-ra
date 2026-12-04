import {
  CommandDialog,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command'
import { useTranslate } from '@/i18n/use-translate'
import { dispatchAppCommand } from '@/lib/app-commands/app-command-dispatch'
import { useAppStore } from '@/store'

export default function CommandPalette(): React.JSX.Element {
  const t = useTranslate()
  const close = useAppStore((s) => s.closeModal)
  return (
    <CommandDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          close()
        }
      }}
    >
      <CommandInput placeholder={t('ra.palette.search', 'Search commands…')} />
      <CommandList className="p-2">
        <CommandEmpty>{t('ra.palette.empty', 'No matching commands.')}</CommandEmpty>
        <CommandItem
          keywords={['search', 'sessions', 'history', 'claude', 'codex']}
          onSelect={() => dispatchAppCommand('sidebar.sessionSearch', 'palette')}
        >
          {t('keybindings.title.sessionSearch', 'Search agent chats')}
        </CommandItem>
      </CommandList>
    </CommandDialog>
  )
}
