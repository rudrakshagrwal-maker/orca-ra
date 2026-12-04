import { basename, extname } from 'node:path'
import { buildImageDataUri } from '../../shared/file-preview/image-data-uri'
import { MAX_REPO_ICON_UPLOAD_BYTES } from '../../shared/repo-icon'
import { repoIconPickFailure, type RepoIconPickResult } from '../../shared/repo-icon-pick-failure-copy'
import { detectImageFileSignature } from '../media/image-file-signature'
import {
  FileTooLargeError,
  openLocalRegularFile,
  readLocalFileBounded
} from '../ipc/filesystem/local-regular-file-read'

export async function readRepoIconUpload(filePath: string): Promise<NonNullable<RepoIconPickResult>> {
  if (extname(filePath).toLowerCase() !== '.png') {
    return repoIconPickFailure('notPng')
  }
  const { handle, stats } = await openLocalRegularFile(filePath)
  try {
    if (stats.size > MAX_REPO_ICON_UPLOAD_BYTES) {
      return repoIconPickFailure('tooLarge')
    }
    const image = await readLocalFileBounded(handle, MAX_REPO_ICON_UPLOAD_BYTES, stats.size)
    if (detectImageFileSignature(image)?.mimeType !== 'image/png') {
      return repoIconPickFailure('notPng')
    }
    const dataUrl = buildImageDataUri('image/png', image.toString('base64'))
    return dataUrl ? { dataUrl, fileName: basename(filePath) } : repoIconPickFailure('tooLarge')
  } catch (error) {
    if (error instanceof FileTooLargeError) {
      return repoIconPickFailure('tooLarge')
    }
    throw error
  } finally {
    await handle.close()
  }
}
