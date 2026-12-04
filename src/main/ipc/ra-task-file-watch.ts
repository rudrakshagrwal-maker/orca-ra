import { unwatchFile, watchFile } from 'node:fs'

export function watchRaTaskFile(path: string, onChanged: () => void): () => void {
  // Poll the path so the CLI's atomic replacements stay visible to this watcher.
  watchFile(path, { interval: 750, persistent: false }, onChanged)
  return () => unwatchFile(path, onChanged)
}
