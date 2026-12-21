import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { readIpcErrorMessage } from '@/runtime/errors/ipc-error'
import { useNowSnapshot } from '@/hooks/use-now'
import { updateTaskCount } from '@/hooks/use-ra-task-data'
import {
  taskDay,
  type PlansPage,
  type PlanChange,
  type PlanResult
} from '../../../../../shared/ra-tasks'
import { selectLiveSidebarAgents } from '@/components/sidebar/ra-project-rows'
import { useSidebarAgentRows } from '@/components/sidebar/use-sidebar-agent-rows'
import { activateWorktreeAgentPane } from '@/components/sidebar/workspace-card/activity/use-worktree-agent-activation'
import { liveTaskId } from '@/components/ra-new-agent/ra-task-start'
import type { Save } from './ra-task-list'

export function usePlansPage(
  paused: boolean,
  saved: (action: PlanChange) => void,
  showConflict: (id: string) => void
) {
  const [page, setPage] = useState<PlansPage>()
  const [error, setError] = useState<'failed' | 'retrying'>()
  const [busy, setBusy] = useState(false)
  const [undo, setUndo] = useState<string>()
  const [revision, refresh] = useState(0)
  const day = useNowSnapshot(60_000, taskDay, true)
  const read = useRef('')
  const writing = useRef(false)
  const notice = useRef<string | number>(undefined)
  const api = window.api.raTasks
  const reload = () => {
    setError('retrying')
    refresh((n) => n + 1)
  }
  useEffect(() => {
    const off = api?.onChanged(() => refresh((n) => n + 1))
    return () => {
      off?.()
      if (notice.current !== undefined) {
        toast.dismiss(notice.current)
      }
    }
  }, [api])

  const hold = error ? error === 'failed' : Boolean(page && (busy || paused || undo))
  useEffect(() => {
    const key = `${day}/${revision}`
    if (hold || key === read.current) {
      return
    }
    if (!api) {
      setError('failed')
      return
    }
    let stale = false
    void api.getPage().then(
      (next) => {
        if (stale || writing.current) {
          return
        }
        read.current = key
        setPage(next)
        setError(undefined)
        updateTaskCount(next.tasks)
      },
      (cause) => {
        if (stale || writing.current) {
          return
        }
        if (!page) {
          setError('failed')
        } else {
          setError(undefined)
          toast.error(readIpcErrorMessage(cause) ?? 'Could not refresh tasks and ideas.', {
            action: { label: 'Try again', onClick: reload }
          })
        }
      }
    )
    return () => {
      stale = true
    }
  }, [api, day, revision, hold, page])

  const save: Save = async (action, message) => {
    if (writing.current || !api) {
      return
    }
    writing.current = true
    setBusy(true)
    let result: PlanResult | undefined
    try {
      result = await api.changePage(action)
      const next = await api.getPage()
      saved(action)
      setPage(next)
      setError(undefined)
      updateTaskCount(next.tasks)
      if (action.route === 'task/quick') {
        if (!result.undo) {
          message = 'Already on the list'
        } else if (result.warnings?.length) {
          message = 'No company matched. Filed under Setup.'
        }
      }
      if (action.route === 'seed/make-task') {
        message = next.tasks.some((t) => t.id === result?.task_id && t.lane === 'today')
          ? 'Now a task, under Today'
          : 'Now a task, under More for you'
      }
    } catch (cause) {
      reload()
      if (!result) {
        if (action.route === 'undo') {
          setUndo(undefined)
        } else if ('review' in action) {
          showConflict(action.id)
        }
        toast.error(readIpcErrorMessage(cause) ?? 'Could not save this change.')
        return
      }
      saved(action)
      message = 'Saved. Refresh failed.'
    } finally {
      writing.current = false
      setBusy(false)
    }
    if (!message) {
      setUndo(undefined)
      if (notice.current !== undefined) {
        toast.dismiss(notice.current)
        notice.current = undefined
      }
      return
    }
    const token = result.undo
    setUndo(token)
    const clear = () => setUndo((current) => (current === token ? undefined : current))
    notice.current = toast.success(message, {
      id: notice.current,
      duration: 5000,
      onDismiss: clear,
      onAutoClose: clear,
      action: token
        ? { label: 'Undo', onClick: () => save({ route: 'undo', token }, 'Undone') }
        : undefined
    })
  }
  return { page, error, busy: busy || error === 'retrying', save, reload }
}

export function useLiveTaskAgents() {
  const agents = selectLiveSidebarAgents(useSidebarAgentRows())
  const links = new Map<string, () => void>()
  for (const row of agents) {
    const id = liveTaskId(row.tab.quickCommandLabel, row.entry.prompt)
    if (!id || links.has(id)) {
      continue
    }
    links.set(id, () => {
      window.dispatchEvent(new Event('ra:close-all-agents'))
      activateWorktreeAgentPane(
        row.tab.worktreeId,
        row.tab.id,
        row.activationPaneKey ?? row.paneKey
      )
    })
  }
  return links
}
