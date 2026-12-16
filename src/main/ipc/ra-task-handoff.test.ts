import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { taskHandoff } from './ra-task-handoff'

it('round trips one block without changing existing project instructions', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'orca-handoff-'))
  const file = join(folder, 'AGENTS.md')
  try {
    expect(await taskHandoff(folder)).toBe(false)
    await taskHandoff(folder, true)
    expect(await taskHandoff(folder)).toBe(true)
    for (const original of ['\uFEFFRA\r\nहिन्दी\r\n', 'a\nb', '', 'first\r\nsecond\n']) {
      await writeFile(file, original)
      await taskHandoff(folder, true)
      await taskHandoff(folder, true)
      expect((await readFile(file, 'utf8')).match(/orca:extra-tasks:start/g)).toHaveLength(1)
      await taskHandoff(folder, false)
      expect(await readFile(file)).toEqual(Buffer.from(original))
    }
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})
