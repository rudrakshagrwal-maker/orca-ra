import { constants, copyFileSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'

/** The desktop's orchestration database inside a profile's userData directory. */
export function orchestrationDbFile(userDataPath: string): string {
  return join(userDataPath, 'orchestration.db')
}

/** Copies a corrupt database and its WAL sidecars aside under one timestamped name, closes the
 *  connection, then removes the originals; returns that name. */
export function setAsideUnusableOrchestrationDb(dbPath: string, close: () => void): string {
  const aside = `${dbPath}.corrupt-${Date.now()}`
  const suffixes = ['', '-wal', '-shm']
  // Closing can checkpoint and remove the WAL, so copy first and keep the originals on failure.
  try {
    for (const suffix of suffixes) {
      if (!suffix || existsSync(`${dbPath}${suffix}`)) {
        copyFileSync(`${dbPath}${suffix}`, `${aside}${suffix}`, constants.COPYFILE_EXCL)
      }
    }
  } finally {
    close()
  }
  for (const suffix of suffixes) {
    rmSync(`${dbPath}${suffix}`, { force: true })
  }
  return aside
}
