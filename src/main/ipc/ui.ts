// RA: Remove unused surfaces and their startup dependencies from the lean fork.

import { app, BrowserWindow, ipcMain, webContents, type WebContents } from 'electron'
import { freemem } from 'node:os'
import { lstat, readdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host'
import { filePreviewForPath } from '../../shared/file-preview/file-preview-kind'
import { assertLocalPreviewRasterHeader } from '../media/preview-raster-header-check'
import { isPathAbsentError } from './filesystem/access/filesystem-path-containment'
import { MAX_PREVIEWABLE_BINARY_SIZE } from './filesystem/filesystem-file-content-inspection'
import { openLocalRegularFile, readLocalFileBounded } from './filesystem/local-regular-file-read'
import type { Store } from '../persistence/loading-store/store'
import type { PersistedUIState } from '../../shared/persisted-ui-state-types'
import { isFeatureInteractionId } from '../../shared/feature-interactions'
import { isWslMoveWindowWriteHeld } from '../persistence/moving-wsl-projects/quiescence/wsl-move-window-write-hold'
import { isTrustedMainRendererSender } from './main-renderer-sender-trust'

let trustedUIRendererWebContentsId: number | null = null

export function setTrustedUIRendererWebContentsId(webContentsId: number | null): void {
  trustedUIRendererWebContentsId = webContentsId
}

export function clearTrustedUIRendererWebContentsId(webContentsId: number): void {
  if (trustedUIRendererWebContentsId === webContentsId) {
    trustedUIRendererWebContentsId = null
  }
}

export function sendToTrustedUIRenderer(
  channel: string,
  payload: unknown,
  excludedWebContentsId?: number
): void {
  const renderer = getTrustedUIRendererWebContents(excludedWebContentsId)
  renderer?.send(channel, payload)
}

export function getTrustedUIRendererWebContents(
  excludedWebContentsId?: number
): WebContents | null {
  // Target only trusted app UI; retained browser/utility windows cannot consume these events.
  const rendererId = trustedUIRendererWebContentsId
  if (rendererId == null || rendererId === excludedWebContentsId) {
    return null
  }
  const renderer = webContents.fromId(rendererId)
  if (!renderer || renderer.isDestroyed()) {
    return null
  }
  return renderer
}

export function getTrustedUIRendererWindow(): BrowserWindow | null {
  const renderer = getTrustedUIRendererWebContents()
  return renderer ? BrowserWindow.fromWebContents(renderer) : null
}

export function registerUIHandlers(store: Store): void {
  store.onUIChanged((ui) => sendToTrustedUIRenderer('ui:stateChanged', ui))

  ipcMain.handle('ui:localFreeMemory', (event, hostId: unknown) =>
    hostId === LOCAL_EXECUTION_HOST_ID &&
    event.senderFrame &&
    event.senderFrame === event.sender.mainFrame &&
    isTrustedUIRenderer(event.sender)
      ? freemem()
      : null
  )

  ipcMain.handle('ui:nextWindowPainting', async (event, previous: unknown) => {
    if (
      !event.senderFrame ||
      event.senderFrame !== event.sender.mainFrame ||
      !isTrustedUIRenderer(event.sender)
    ) {
      return null
    }
    const profile =
      process.platform === 'win32'
        ? join(app.getPath('appData'), 'Orca-RA')
        : app.getPath('userData')
    const directory = join(profile, 'backgrounds', 'blurred')
    try {
      const root = await realpath(directory)
      const entries = await readdir(root, { withFileTypes: true })
      const names = entries
        .filter(
          (entry) => entry.isFile() && /\.jpe?g$/i.test(entry.name) && entry.name !== previous
        )
        .map((entry) => entry.name)
      while (names.length > 0) {
        const [name] = names.splice(Math.floor(Math.random() * names.length), 1)
        const preview = filePreviewForPath(name)
        if (preview?.kind !== 'image') {
          continue
        }
        try {
          const path = join(root, name)
          const expected = await lstat(path)
          if (!expected.isFile()) {
            continue
          }
          const { handle, stats } = await openLocalRegularFile(path)
          try {
            if (stats.ino !== expected.ino || stats.dev !== expected.dev) {
              continue
            }
            await assertLocalPreviewRasterHeader(preview, handle, stats.size)
            const bytes = await readLocalFileBounded(
              handle,
              MAX_PREVIEWABLE_BINARY_SIZE,
              stats.size
            )
            return { name, src: `data:image/jpeg;base64,${bytes.toString('base64')}` }
          } finally {
            await handle.close()
          }
        } catch {
          // The file can disappear or be replaced after the listing.
        }
      }
    } catch (error) {
      if (!isPathAbsentError(error)) {
        throw error
      }
    }
    return null
  })

  ipcMain.handle('ui:get', () => {
    return store.getUI()
  })

  ipcMain.handle('ui:set', (_event, args: Partial<PersistedUIState>) => {
    // A window a WSL move rewrote under is stale until main reloads it.
    if (!isWslMoveWindowWriteHeld()) {
      store.updateUI(args)
    }
  })

  ipcMain.handle('ui:recordFeatureInteraction', (_event, id: unknown) => {
    if (!isFeatureInteractionId(id)) {
      throw new Error('invalid_feature_interaction_id')
    }
    return store.recordFeatureInteraction(id)
  })

  ipcMain.removeAllListeners('ui:performNativePaste')
  ipcMain.on('ui:performNativePaste', (event, options?: { mode?: unknown }) => {
    if (!isTrustedUIRenderer(event.sender)) {
      return
    }
    // Unclaimed app-menu paste falls back only to the requesting window.
    const webContents = BrowserWindow.fromWebContents(event.sender)?.webContents
    if (options?.mode === 'paste-and-match-style') {
      webContents?.pasteAndMatchStyle()
      return
    }
    webContents?.paste()
  })

  ipcMain.removeAllListeners('ui:performNativeSelectionAction')
  ipcMain.on('ui:performNativeSelectionAction', (event, action: unknown) => {
    if (!isTrustedUIRenderer(event.sender)) {
      return
    }
    const target = BrowserWindow.fromWebContents(event.sender)?.webContents
    if (action === 'copy') {
      target?.copy()
    } else if (action === 'select-all') {
      target?.selectAll()
    }
  })
}

export function isTrustedUIRenderer(sender: WebContents): boolean {
  return isTrustedMainRendererSender(sender, trustedUIRendererWebContentsId)
}
