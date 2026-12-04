import { app, BrowserWindow, ipcMain, nativeImage, shell, type WebContents } from 'electron'
import { constants, existsSync, lstatSync, readFileSync, rmSync } from 'node:fs'
import { copyFile, lstat, mkdir, readdir } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import {
  filePreviewExtension,
  filePreviewForPath
} from '../../shared/file-preview/file-preview-kind'
import { assertLocalPreviewRasterHeader } from '../media/preview-raster-header-check'
import { isPathAbsentError } from './filesystem/access/filesystem-path-containment'
import { MAX_PREVIEWABLE_BINARY_SIZE } from './filesystem/filesystem-file-content-inspection'
import { openLocalRegularFile, readLocalFileBounded } from './filesystem/local-regular-file-read'
import { writeFileAtomically } from '../filesystem/atomic-file-publication'
import { showSingleFlightOpenDialog } from './single-flight-open-dialog'

const PAINTING_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp']

function paintingDirectory(): string {
  const profile =
    process.platform === 'win32' ? join(app.getPath('appData'), 'Orca-RA') : app.getPath('userData')
  return join(profile, 'backgrounds')
}

function paintingStem(name: string): string {
  const stem = basename(name, extname(name))
  return process.platform === 'linux' ? stem : stem.toLowerCase()
}

async function paintingFiles(directory: string, extensions: string[]): Promise<string[]> {
  try {
    if (!(await lstat(directory)).isDirectory()) {
      throw new Error('Invalid painting folder')
    }
    return (await readdir(directory, { withFileTypes: true }))
      .filter((file) => file.isFile() && extensions.includes(filePreviewExtension(file.name)))
      .map((file) => file.name)
      .sort()
  } catch (error) {
    if (isPathAbsentError(error)) {
      return []
    }
    throw error
  }
}

async function ensurePaintingDirectory(directory: string): Promise<void> {
  await mkdir(directory, { recursive: true })
  if (!(await lstat(directory)).isDirectory()) {
    throw new Error('Invalid painting folder')
  }
}

function recordedPaintingSource(target: string): string | undefined {
  const record = `${target}.source`
  try {
    const stats = lstatSync(record)
    return stats.isFile() && stats.size <= 4096 ? readFileSync(record, 'utf-8') : undefined
  } catch (error) {
    if (!isPathAbsentError(error)) {
      throw error
    }
    return undefined
  }
}

async function windowPaintingLibrary() {
  const directory = paintingDirectory()
  const blurred = join(directory, 'blurred')
  const originals = await paintingFiles(directory, PAINTING_EXTENSIONS)
  const baked = await paintingFiles(blurred, ['.jpg', '.jpeg'])
  const recorded = new Map(
    baked.map((name) => [name, recordedPaintingSource(join(blurred, name))] as const)
  )
  const legacyStems = new Set(baked.filter((name) => !recorded.get(name)).map(paintingStem))
  const sources = new Set(recorded.values())
  const dismissed = new Set(await paintingFiles(blurred, ['.removed']))
  const pending = originals.filter(
    (name) =>
      !sources.has(name) &&
      !legacyStems.has(paintingStem(name)) &&
      !dismissed.has(`${name}.removed`)
  )
  return { directory, blurred, originals, baked, pending, recorded }
}

async function readPainting(directory: string, name: string): Promise<Buffer> {
  const preview = filePreviewForPath(name)
  const path = join(directory, name)
  const expected = await lstat(path)
  if (!expected.isFile() || preview?.kind !== 'image') {
    throw new Error('Invalid painting file')
  }
  const { handle, stats } = await openLocalRegularFile(path)
  try {
    if (stats.ino !== expected.ino || stats.dev !== expected.dev) {
      throw new Error('Painting file changed')
    }
    await assertLocalPreviewRasterHeader(preview, handle, stats.size)
    return await readLocalFileBounded(handle, MAX_PREVIEWABLE_BINARY_SIZE, stats.size)
  } finally {
    await handle.close()
  }
}

export function registerWindowPaintingHandlers(
  isTrustedUIRenderer: (sender: WebContents) => boolean
): void {
  function handle(
    channel: string,
    handler: (event: Electron.IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>
  ): void {
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      if (
        !event.senderFrame ||
        event.senderFrame !== event.sender.mainFrame ||
        !isTrustedUIRenderer(event.sender)
      ) {
        throw new Error('Painting controls require the main window')
      }
      return handler(event, ...args)
    })
  }

  handle('ui:nextWindowPainting', async (_event, previous, selected) => {
    const { blurred, baked } = await windowPaintingLibrary()
    const names = baked.filter((name) => (selected ? name === selected : name !== previous))
    while (names.length > 0) {
      const [name] = names.splice(Math.floor(Math.random() * names.length), 1)
      const bytes = await readPainting(blurred, name).catch(() => null)
      if (bytes) {
        return { name, src: `data:image/jpeg;base64,${bytes.toString('base64')}` }
      }
    }
    return null
  })

  handle('ui:windowPaintings:pending', async () => (await windowPaintingLibrary()).pending)

  handle('ui:windowPaintings:thumbnails', async () => {
    const { blurred, baked } = await windowPaintingLibrary()
    const thumbnails: { name: string; src: string }[] = []
    for (const name of baked) {
      const bytes = await readPainting(blurred, name).catch(() => null)
      const image = bytes && nativeImage.createFromBuffer(bytes)
      if (image && !image.isEmpty()) {
        const { width, height } = image.getSize()
        const jpeg = image.resize(width >= height ? { width: 160 } : { height: 100 }).toJPEG(84)
        thumbnails.push({ name, src: `data:image/jpeg;base64,${jpeg.toString('base64')}` })
      }
    }
    return thumbnails
  })

  handle('ui:windowPaintings:readOriginal', async (_event, name) => {
    const { directory, pending } = await windowPaintingLibrary()
    const original = pending.find((file) => file === name)
    return original ? readPainting(directory, original) : null
  })

  handle('ui:windowPaintings:write', async (_event, name, data) => {
    if (!(data instanceof ArrayBuffer) || data.byteLength > MAX_PREVIEWABLE_BINARY_SIZE) {
      throw new Error('Invalid baked painting')
    }
    const jpeg = new Uint8Array(data)
    if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) {
      throw new Error('Invalid baked painting')
    }
    const { blurred, pending } = await windowPaintingLibrary()
    const original = pending.find((file) => file === name)
    if (!original) {
      return false
    }
    await ensurePaintingDirectory(blurred)
    const stem = basename(original, extname(original))
    let target = join(blurred, `${stem}.jpg`)
    for (let suffix = 2; existsSync(target); suffix++) {
      if (recordedPaintingSource(target) === original) {
        return false
      }
      target = join(blurred, `${stem} (${suffix}).jpg`)
    }
    writeFileAtomically(`${target}.source`, original)
    writeFileAtomically(target, jpeg)
    return true
  })

  handle('ui:windowPaintings:add', async (event) => {
    const { canceled, filePaths } = await showSingleFlightOpenDialog(
      {
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Images', extensions: PAINTING_EXTENSIONS.map((ext) => ext.slice(1)) }]
      },
      BrowserWindow.fromWebContents(event.sender)
    )
    if (canceled) {
      return true
    }
    const { directory, blurred, originals, baked } = await windowPaintingLibrary()
    await ensurePaintingDirectory(directory)
    const used = new Set([...originals, ...baked].map(paintingStem))
    let success = true
    for (const path of filePaths) {
      try {
        if (!PAINTING_EXTENSIONS.includes(filePreviewExtension(path))) {
          throw new Error('Invalid painting file')
        }
        const extension = extname(path)
        const stem = basename(path, extension)
        let name = basename(path)
        for (let suffix = 2; used.has(paintingStem(name)); suffix++) {
          name = `${stem} (${suffix})${extension}`
        }
        await copyFile(path, join(directory, name), constants.COPYFILE_EXCL)
        rmSync(join(blurred, `${name}.removed`), { force: true })
        used.add(paintingStem(name))
      } catch {
        success = false
      }
    }
    return success
  })

  handle('ui:windowPaintings:remove', async (_event, name) => {
    const { directory, blurred, originals, baked, recorded } = await windowPaintingLibrary()
    const selected = baked.find((file) => file === name)
    if (!selected) {
      return false
    }
    const source = recorded.get(selected)
    const target = join(blurred, selected)
    if (source && originals.includes(source)) {
      // Recycle Bin, never a hard delete: the original may be RA's only copy.
      await shell.trashItem(join(directory, source))
    } else if (!source) {
      // Legacy JPEGs lack provenance. Keep the originals and suppress their automatic rebake.
      for (const original of originals.filter(
        (file) => paintingStem(file) === paintingStem(selected)
      )) {
        writeFileAtomically(join(blurred, `${original}.removed`), '')
      }
    }
    rmSync(target, { force: true })
    rmSync(`${target}.source`, { force: true })
    return true
  })

  handle('ui:windowPaintings:openFolder', async () => {
    const directory = paintingDirectory()
    await ensurePaintingDirectory(directory)
    const error = await shell.openPath(directory)
    if (error) {
      throw new Error(error)
    }
  })
}
