import { existsSync, readFileSync } from 'node:fs'
import { writeSecureFile } from '../../../../shared/secure-storage/secure-file'
import { hashProfileStatePayload } from '../documents/profile-state-document-validation'

export function backupUnreadableProfileState(dataFile: string, contents: string): void {
  const backup = `${dataFile}.unreadable.${hashProfileStatePayload(contents)}.bak`
  if (existsSync(backup)) {
    if (readFileSync(backup, 'utf8') !== contents) {
      throw new Error(`Unreadable profile backup has different contents: ${backup}`)
    }
    return
  }
  writeSecureFile(backup, contents, { durable: true })
  console.warn('[persistence] Backed up unreadable profile state to', backup)
}
