import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeFileAtomicallyIfUnchanged } from '../filesystem/atomic-file-publication'

const begin = '<!-- orca:extra-tasks:start -->'
const end = '<!-- orca:extra-tasks:end -->'
const instructions = [
  begin,
  'If RA gives you another independent task while you are busy, do not queue it in your head.',
  'Workers never delegate. Keep follow-ups and questions with you. Anything that posts, sends, spends, deploys or deletes waits for RA.',
  'Add the new task with py C:/Users/Rudraksh/Documents/Workspace/Projects/Agents/tasks/tasks.py add <company> <owner> "<task>".',
  'Check free RAM and active workers first. At most 2 workers on this laptop. Below 2 GB free or at the limit, leave the task Ready and tell RA.',
  'For code and files use orca orchestration worker-start --worktree current --agent codex --spec "<task id and brief>" --json.',
  'For research, web and review use orca orchestration worker-start --worktree current --agent agy --spec "<task id and brief>" --json.',
  'Keep working on your task. Report the result when the worker finishes.',
  end
]

// RA: the added separator belongs to the block, even after a file without a final newline.
export async function taskHandoff(folder: string, enabled?: boolean): Promise<boolean> {
  const file = join(folder, 'AGENTS.md')
  const stat = await lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') {
      throw error
    }
    return null
  })
  if (stat && !stat.isFile()) {
    throw new Error('AGENTS.md must be a regular file.')
  }
  const bytes = stat ? await readFile(file) : null
  const text = bytes?.toString('utf8') ?? ''
  if (bytes && (!bytes.equals(Buffer.from(text)) || text.includes('\0'))) {
    throw new Error('AGENTS.md must use UTF-8.')
  }
  const newline = text.includes('\r\n') ? '\r\n' : '\n'
  const block = ['', ...instructions, ''].join(newline)
  const active = text.includes(block)
  const rest = text.replace(block, '')
  if (rest.includes(begin) || rest.includes(end)) {
    throw new Error('Check the edited Orca block in AGENTS.md before changing this setting.')
  }
  if (enabled === undefined || enabled === active) {
    return active
  }
  if (
    !writeFileAtomicallyIfUnchanged(file, bytes ? text : null, enabled ? text + block : rest, {
      mode: stat?.mode
    })
  ) {
    throw new Error('AGENTS.md changed. Reopen project settings and try again.')
  }
  return enabled
}
