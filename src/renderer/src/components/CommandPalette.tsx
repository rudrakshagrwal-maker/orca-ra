import {
  CommandDialog,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command'
import { useTranslate } from '@/i18n/use-translate'
import { SHOW_SESSION_SEARCH } from '@/app-shell/fork-surface-visibility'
import type { KeybindingActionId } from '../../../shared/keybindings/types'
import { dispatchAppCommand } from '@/lib/app-commands/app-command-dispatch'
import { useAppStore } from '@/store'
import { openProjectBoardFromUi } from '@/lib/editor/file-operations/open-project-board'

export default function CommandPalette(): React.JSX.Element {
  const t = useTranslate()
  const close = useAppStore((s) => s.closeModal)
  const inWorkspace = useAppStore((s) => s.activeView === 'terminal' && Boolean(s.activeWorktreeId))
  const run = (action: KeybindingActionId): void => {
    close()
    requestAnimationFrame(() => dispatchAppCommand(action, 'palette'))
  }
  return (
    <CommandDialog
      open
      contentClassName="ra-command-palette"
      overlayClassName="ra-command-palette-scrim"
      onOpenChange={(open) => {
        if (!open) {
          close()
        }
      }}
    >
      <CommandInput placeholder={t('ra.palette.search', 'Search commands…')} />
      <CommandList>
        <CommandEmpty>{t('ra.palette.empty', 'No matching commands.')}</CommandEmpty>
        <CommandItem onSelect={() => run('app.newAgentBar')}>New agent</CommandItem>
        <CommandItem onSelect={() => run('app.openAgentsBoard')}>All agents</CommandItem>
        <CommandItem onSelect={() => run('app.settings')}>Settings</CommandItem>
        <CommandItem
          onSelect={() => {
            close()
            useAppStore.getState().openModal('add-repo')
          }}
        >
          Add project
        </CommandItem>
        {inWorkspace ? (
          <>
            <CommandItem onSelect={() => run('worktree.quickOpen')}>Go to File</CommandItem>
            <CommandItem
              keywords={['drawing', 'diagram', 'whiteboard']}
              onSelect={() => {
                close()
                openProjectBoardFromUi()
              }}
            >
              Open Excalidraw board
            </CommandItem>
          </>
        ) : null}
        {SHOW_SESSION_SEARCH ? (
          <CommandItem
            keywords={['search', 'sessions', 'history', 'claude', 'codex']}
            onSelect={() => run('sidebar.sessionSearch')}
          >
            {t('keybindings.title.sessionSearch', 'Search agent chats')}
          </CommandItem>
        ) : null}
      </CommandList>
    </CommandDialog>
  )
}
