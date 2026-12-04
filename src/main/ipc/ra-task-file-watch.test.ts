import { mkdtemp, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { watchRaTaskFile } from './ra-task-file-watch'

it('notifies snapshot readers after consecutive atomic task-file replacements', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'orca-ra-task-watch-'))
  const path = join(directory, 'Tasks.md')
  const replacement = join(directory, 'replacement.md')
  try {
    await writeFile(path, 'Todo')
    let changed = Promise.withResolvers<string>()
    const stop = watchRaTaskFile(path, () => {
      const { resolve, reject } = changed
      void readFile(path, 'utf8').then(resolve, reject)
    })
    try {
      await writeFile(replacement, 'Doing')
      await rename(replacement, path)
      await expect(changed.promise).resolves.toBe('Doing')

      changed = Promise.withResolvers<string>()
      await writeFile(replacement, 'Blocked')
      await rename(replacement, path)
      await expect(changed.promise).resolves.toBe('Blocked')
    } finally {
      stop()
    }
  } finally {
    await rm(replacement, { force: true })
    await rm(path, { force: true })
    await rmdir(directory)
  }
})
