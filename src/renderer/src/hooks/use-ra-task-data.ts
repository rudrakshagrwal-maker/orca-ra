import { useEffect, useState } from 'react'
import { needsYou, taskDay, type Idea, type TaskSnapshot } from '../../../shared/ra-tasks'
import { useNowSnapshot } from '@/hooks/use-now'

// RA: the sidebar reuses the last count. It never starts a Python process.
const countKey = 'ra:needs-you'
export function updateTaskCount(open?: TaskSnapshot['open']) {
  if (open) {
    localStorage.setItem(countKey, String(open.filter(needsYou).length))
  } else {
    localStorage.removeItem(countKey)
  }
  window.dispatchEvent(new Event(countKey))
}

export function useTaskCount() {
  const [count, setCount] = useState(() => localStorage.getItem(countKey))
  useEffect(() => {
    const update = () => setCount(localStorage.getItem(countKey))
    window.addEventListener(countKey, update)
    return () => window.removeEventListener(countKey, update)
  }, [])
  return count
}

type Data = { snapshot?: TaskSnapshot; ideas?: Idea[]; error: string }
export function useRaTaskData(includeIdeas = false) {
  const [data, setData] = useState<Data>({ error: '' })
  const [attempt, retry] = useState(0)
  const day = useNowSnapshot(60_000, taskDay, true)
  useEffect(() => {
    const api = window.api.raTasks
    if (!api) {
      setData({ error: 'Open the shared task list on the Windows desktop.' })
      return
    }
    let revision = 0
    const refresh = async () => {
      const request = ++revision
      const [tasks, ideas] = await Promise.allSettled([
        api.getSnapshot(),
        includeIdeas ? api.getIdeas() : undefined
      ])
      if (request !== revision) {
        return
      }
      const snapshot = tasks.status === 'fulfilled' ? tasks.value : undefined
      const errors = [
        tasks.status === 'rejected' &&
          `Could not read tasks.py. ${tasks.reason.message ?? tasks.reason}`,
        ideas.status === 'rejected' &&
          `Could not read Seeds.md. ${ideas.reason.message ?? ideas.reason}`
      ]
      setData({
        snapshot,
        ideas: ideas.status === 'fulfilled' ? ideas.value : undefined,
        error: errors.filter(Boolean).join(' ')
      })
      updateTaskCount(snapshot?.open)
    }
    const off = api.onChanged(() => void refresh())
    void refresh()
    return () => {
      revision++
      off()
    }
  }, [day, includeIdeas, attempt])
  return { ...data, reload: () => retry((n) => n + 1) }
}

export async function addRaTask(task: string): Promise<void> {
  if (!window.api.raTasks) {
    throw new Error('Tasks are unavailable.')
  }
  await window.api.raTasks.run({ command: 'add', task: task.trim() })
}
