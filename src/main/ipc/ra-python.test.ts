import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolvePython } from './ra-python'

describe('resolvePython', () => {
  it('prefers the newest pythoncore interpreter over the WindowsApps alias', () => {
    const root = mkdtempSync(join(tmpdir(), 'ra-python-'))
    for (const dir of ['Python/pythoncore-3.9-64', 'Python/pythoncore-3.14-64', 'Microsoft/WindowsApps']) {
      mkdirSync(join(root, dir), { recursive: true })
    }
    writeFileSync(join(root, 'Python/pythoncore-3.9-64/python.exe'), '')
    writeFileSync(join(root, 'Python/pythoncore-3.14-64/python.exe'), '')
    writeFileSync(join(root, 'Microsoft/WindowsApps/py.exe'), '')
    expect(resolvePython({ LOCALAPPDATA: root, SystemRoot: join(root, 'none') })).toBe(
      join(root, 'Python/pythoncore-3.14-64/python.exe')
    )
  })
})
