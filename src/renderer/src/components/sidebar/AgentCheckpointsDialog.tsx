import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { findWorktreeById } from '@/store/github/refresh/worktree-refresh'
import { runtimeTargetForWorkspaceOwner } from '@/lib/workspace/ownership/resolve-owner'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import type { ExecutionHostId } from '../../../../shared/execution-host'
import type { GitCheckpoint } from '../../../../shared/git/git-checkpoint'
import type { GitCommitCompareResult } from '../../../../shared/git/diff/git-diff-compare-types'

export function AgentCheckpointsDialog({
  worktreeId,
  hostId,
  agent,
  onClose
}: {
  worktreeId: string
  hostId?: ExecutionHostId
  agent: string
  onClose: () => void
}): React.JSX.Element {
  const [entries, setEntries] = useState<GitCheckpoint[] | null>(null)
  const [rewind, setRewind] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [target] = useState(() =>
    runtimeTargetForWorkspaceOwner(useAppStore.getState(), { workspaceId: worktreeId, hostId })
  )
  const worktree = toRuntimeWorktreeSelector(worktreeId)

  useEffect(() => {
    if (!target) {
      return
    }
    const controller = new AbortController()
    void callRuntimeRpc<GitCheckpoint[]>(
      target,
      'checkpoint.list',
      { worktree, agent },
      {
        signal: controller.signal
      }
    ).then(setEntries, (cause: unknown) => {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : 'Could not load checkpoints.')
      }
    })
    return () => controller.abort()
  }, [agent, target, worktree])

  async function act(number: number, restore: boolean): Promise<void> {
    if (!target) {
      return
    }
    setBusy(true)
    setError('')
    try {
      if (restore) {
        const backup = await callRuntimeRpc<GitCheckpoint>(
          target,
          'checkpoint.rewind',
          { worktree, agent, number },
          { timeoutMs: 60_000 }
        )
        toast.success(
          `Restored checkpoint ${number}. Your previous files are saved in checkpoint ${backup.number}.`
        )
      } else {
        const result = await callRuntimeRpc<GitCommitCompareResult>(target, 'checkpoint.diff', {
          worktree,
          agent,
          number
        })
        if (result.summary.status !== 'ready') {
          throw new Error(result.summary.errorMessage ?? 'Could not load the diff.')
        }
        const state = useAppStore.getState()
        const checkout = findWorktreeById(state, worktreeId, hostId)
        if (!checkout) {
          throw new Error('This worktree is no longer available.')
        }
        state.setActiveWorktree(worktreeId, hostId)
        useAppStore
          .getState()
          .openCommitAllDiffs(
            worktreeId,
            checkout.path,
            result.summary,
            result.entries,
            `Checkpoint ${number}`,
            undefined,
            {
              executionHostId: hostId,
              runtimeEnvironmentId: target.kind === 'environment' ? target.environmentId : undefined
            }
          )
      }
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Checkpoint action failed.')
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          onClose()
        }
      }}
    >
      <DialogContent scrollable showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>
            {rewind === null ? 'Checkpoints' : `Rewind to checkpoint ${rewind}?`}
          </DialogTitle>
          <DialogDescription>
            {rewind === null
              ? 'Choose a checkpoint to see its changes.'
              : 'Orca will save your current files before restoring this checkpoint.'}
          </DialogDescription>
        </DialogHeader>
        {error || !target ? (
          <p role="alert" className="text-sm text-destructive">
            {error || 'This worktree is unavailable.'}
          </p>
        ) : null}
        {rewind === null ? (
          entries?.length ? (
            <ul className="divide-y divide-border">
              {entries.map(({ number, time, changedFiles, reason }) => (
                <li className="flex items-center justify-between gap-2 py-1" key={number}>
                  <Button
                    className="h-auto min-w-0 flex-col items-start gap-0 py-2 text-left"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => void act(number, false)}
                  >
                    <span>
                      #{number}
                      {reason === 'rewind' ? ' Before rewind' : ''}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {new Date(time).toLocaleString()} · {changedFiles}{' '}
                      {changedFiles === 1 ? 'file' : 'files'}
                    </span>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      setError('')
                      setRewind(number)
                    }}
                  >
                    Rewind to here
                  </Button>
                </li>
              ))}
            </ul>
          ) : !error && target ? (
            <p className="text-sm text-muted-foreground">
              {entries ? 'No checkpoints yet.' : 'Loading checkpoints…'}
            </p>
          ) : null
        ) : (
          <DialogFooter>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setError('')
                setRewind(null)
              }}
            >
              Cancel
            </Button>
            <Button disabled={busy} onClick={() => void act(rewind, true)}>
              {busy ? 'Rewinding…' : 'Rewind'}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}
