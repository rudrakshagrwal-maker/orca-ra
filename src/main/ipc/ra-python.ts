import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

// The WindowsApps py.exe is an app-execution alias that a spawned child cannot launch,
// so prefer the real interpreter from the Python install manager, newest version first.
export function resolvePython(env: NodeJS.ProcessEnv = process.env): string {
  const localAppData = env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local')
  const pythonRoot = join(localAppData, 'Python')
  const cores = existsSync(pythonRoot)
    ? readdirSync(pythonRoot)
        .filter((name) => name.startsWith('pythoncore-'))
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
    : []
  const candidates = [
    ...cores.map((name) => join(pythonRoot, name, 'python.exe')),
    join(localAppData, 'Programs', 'Python', 'Launcher', 'py.exe'),
    join(env.SystemRoot ?? 'C:\\Windows', 'py.exe'),
    join(localAppData, 'Microsoft', 'WindowsApps', 'py.exe')
  ]
  return candidates.find((path) => existsSync(path)) ?? 'python'
}
