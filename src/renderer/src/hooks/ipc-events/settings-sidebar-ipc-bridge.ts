// RA: Remove unused surfaces and their startup dependencies from the lean fork.

import { showTerminalShortcutCaptureNotification } from '@/lib/notifications/terminal-shortcut-capture-notification'

import { useAppStore } from '../../store/index'
import { runDesktopCommand } from './desktop-command'

function getShortcutPlatform(): NodeJS.Platform {
  if (navigator.userAgent.includes('Mac')) {
    return 'darwin'
  }
  if (navigator.userAgent.includes('Windows')) {
    return 'win32'
  }
  return 'linux'
}

export function registerSettingsAndSidebarIpcBridge(unsubs: (() => void)[]): void {
  const { onDesktopCommand, replyDesktopCommand } = window.api.ui
  if (onDesktopCommand && replyDesktopCommand) {
    unsubs.push(
      onDesktopCommand(({ requestId, ...command }) => {
        void runDesktopCommand(command).then(
          (result) => replyDesktopCommand({ requestId, result }),
          (error: unknown) =>
            replyDesktopCommand({
              requestId,
              error: error instanceof Error ? error.message : String(error)
            })
        )
      })
    )
  }
  unsubs.push(
    window.api.ui.onOpenSettings((target) => {
      const store = useAppStore.getState()
      store.openSettingsPage()
      if (target) {
        store.openSettingsTarget(target)
      }
    })
  )

  // Why: a tray "Settings…" click can fire before this attaches; consume any queued intent (?. guards stale preload).
  void window.api.ui
    .consumePendingOpenSettings?.()
    .then((open) => {
      if (open) {
        useAppStore.getState().openSettingsPage()
      }
    })
    .catch(() => {})

  // Lost-registry auth loops need a visible remedy on either end; main throttles this notice once per session.

  // Why: View > Appearance toggles settings in main and broadcasts; merge into the store for an immediate re-render.
  unsubs.push(
    window.api.settings.onChanged((updates) => {
      const store = useAppStore.getState()
      if (!store.settings) {
        return
      }
      const { worktreeVisibilityDefaults, ...activeOwnerUpdates } = updates
      const settingsUpdates = store.settings.activeRuntimeEnvironmentId
        ? activeOwnerUpdates
        : updates
      useAppStore.setState({
        settings: {
          ...store.settings,
          ...settingsUpdates,
          notifications: {
            ...store.settings.notifications,
            ...updates.notifications
          }
        },
        ...(worktreeVisibilityDefaults
          ? {
              worktreeVisibilityDefaultsByHost: {
                ...store.worktreeVisibilityDefaultsByHost,
                local: worktreeVisibilityDefaults
              }
            }
          : {})
      })
      if ('worktreeVisibilityDefaults' in updates) {
        void store.fetchAllWorktrees({ visibilityOwnerHostId: 'local' })
      }
    })
  )

  // Why: UI view-state is shared with mobile via ui.set; re-hydrate so mobile changes reflect live in the desktop sidebar.
  unsubs.push(
    window.api.ui.onStateChanged((ui) => {
      useAppStore.getState().hydratePersistedUI(ui, 'sync')
    })
  )

  if (window.api.keybindings) {
    unsubs.push(
      window.api.keybindings.onChanged((snapshot) => {
        useAppStore.getState().setKeybindingSnapshot(snapshot)
      })
    )
  }

  unsubs.push(
    window.api.ui.onToggleLeftSidebar(() => {
      ;(() => useAppStore.getState().toggleSidebar())()
    })
  )

  if (window.api.ui.onSetProjectFold) {
    unsubs.push(
      window.api.ui.onSetProjectFold(({ projectId, open }) => {
        useAppStore.getState().setProjectCardOpen(projectId, open)
      })
    )
  }

  if (window.api.ui.onTerminalShortcutCaptured) {
    unsubs.push(
      window.api.ui.onTerminalShortcutCaptured(({ actionId }) => {
        showTerminalShortcutCaptureNotification({
          actionId,
          platform: getShortcutPlatform(),
          keybindings: useAppStore.getState().keybindings
        })
      })
    )
  }
}
