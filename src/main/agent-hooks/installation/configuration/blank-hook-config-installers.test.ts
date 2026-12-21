import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { readHooksJsonWithRaw } from './hooks-json-read'
import { writeHooksJson } from './hooks-json-write'
import { writeHooksJsonAsync } from './hooks-json-write-async'

let dir: string
let file: string
const backup = '{"userSetting":"kept"}'
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'orca-blank-hook-'))
  file = join(dir, 'settings.json')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it.each([writeHooksJson, writeHooksJsonAsync])(
  'restores a damaged config without rotating its backup using %s',
  async (write) => {
    writeFileSync(file, '\0 \0')
    writeFileSync(`${file}.bak`, backup)
    const snapshot = readHooksJsonWithRaw(file)
    expect(snapshot).toEqual({ raw: '\0 \0', config: { userSetting: 'kept' } })
    await write(file, { ...snapshot.config, hooks: {} })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ userSetting: 'kept', hooks: {} })
    expect(readFileSync(`${file}.bak`, 'utf8')).toBe(backup)
  }
)

it.each(['', '  ', '{broken', 'not\0blank'])('does not restore over a user edit %j', (raw) => {
  writeFileSync(file, raw)
  writeFileSync(`${file}.bak`, backup)
  expect(readHooksJsonWithRaw(file)).toEqual({ raw, config: null })
})
it.each(['', '[]', 'null', '\0', '{'])('refuses a damaged or non-object backup %j', (raw) => {
  writeFileSync(file, '\0')
  writeFileSync(`${file}.bak`, raw)
  expect(readHooksJsonWithRaw(file)).toEqual({ raw: '\0', config: null })
})
it.skipIf(process.platform === 'win32')('does not follow a symlinked backup', () => {
  writeFileSync(file, '\0')
  writeFileSync(`${file}.user`, backup)
  symlinkSync(`${file}.user`, `${file}.bak`)
  expect(readHooksJsonWithRaw(file).config).toBeNull()
})
