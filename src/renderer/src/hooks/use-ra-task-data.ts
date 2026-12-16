import { useEffect, useState } from 'react'
import { taskDay, type TaskSnapshot } from '../../../shared/ra-tasks'
import { useNowSnapshot } from '@/hooks/use-now'

// RA: read the CLI only while a task surface is open, including the IST day rollover.
export function useRaTaskData() {
  const [snapshot, setSnapshot] = useState<TaskSnapshot>()
  const [error, setError] = useState('')
  const day = useNowSnapshot(60_000, taskDay, true)
  useEffect(() => {
    const api = window.api.raTasks
    if (!api) {
      setError('Open the shared task list on the Windows desktop.')
      return
    }
    let revision = 0
    const refresh = () => {
      const request = ++revision
      void api.getSnapshot().then(
        (data) => {
          if (request === revision) {
            setSnapshot(data)
            setError('')
          }
        },
        (reason: Error) => {
          if (request === revision) {
            setError(reason.message)
          }
        }
      )
    }
    const off = api.onChanged(refresh)
    refresh()
    return () => {
      revision++
      off()
    }
  }, [day])
  return { snapshot, error }
}

export async function addRaTask(task: string): Promise<void> {
  if (!window.api.raTasks) {
    throw new Error('Tasks are unavailable.')
  }
  await window.api.raTasks.run({ command: 'add', task: task.trim() })
}
