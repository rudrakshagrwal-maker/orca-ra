import {
  guardPinnedTabClose,
  isUnifiedTabPinned,
  shouldConfirmPinnedTabClose
} from '@/store/slices/tabs/closing/pinned-tab-close-guard'
import { useRunningTerminalCloseConfirmStore } from '@/store/slices/tabs/closing/running-terminal-close-confirm'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { resolveTerminalCloseRoute } from '@/lib/workspace/ownership/terminal-close-route'
import { parsePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { layoutContainsLeafId } from '../../../../shared/workspace-layout/terminal-pane-tree'
import type {
  RuntimeTerminalResolvePane,
  RuntimeTerminalClose
} from '../../../../shared/runtime-terminal-contracts'
import { parseRemoteRuntimePtyId } from '../../../../shared/remote-runtime/remote-runtime-pty-id'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import {
  canonicalOrchestrationForRow,
  hasLaterPaneActivity,
  orchestrationProducer
} from '@/runtime/agent-orchestration/visible-agent-orchestration'
import {
  getTerminalPtyOwnershipIdentity,
  hasTerminalPtyOwnerOutsidePane
} from '@/store/terminals/terminal-tab-retirement'
import { detachTerminalLayoutLeaf } from '../terminal-pane/layout/detach/terminal-layout-leaf-detach'
import { stopWorker, isSettledWorker } from './worker-tab-stop'

// The sidebar can address a parked pane with no mounted pane manager.
async function closeStandalonePane(
  worktreeId: string,
  tabId: string,
  paneKey: string,
  ptyId?: string,
  confirmLive?: () => Promise<boolean>
) {
  const pane = parsePaneKey(paneKey)
  const state = useAppStore.getState()
  const route = resolveTerminalCloseRoute(state, worktreeId, tabId)
  if (!pane || pane.tabId !== tabId || !route) {
    return false
  }
  const { leafId } = pane
  const remote = ptyId ? parseRemoteRuntimePtyId(ptyId) : null
  if (remote?.environmentId && remote.environmentId !== route.runtimeEnvironmentId) {
    return false
  }
  const target = route.runtimeEnvironmentId
    ? { kind: 'environment' as const, environmentId: route.runtimeEnvironmentId }
    : { kind: 'local' as const }
  const terminal =
    remote ??
    (await callRuntimeRpc<{ terminal: RuntimeTerminalResolvePane }>(
      target,
      'terminal.resolvePane',
      { paneKey, worktreeId }
    ).then(
      (result) => result.terminal,
      (error: unknown) => {
        if (
          !ptyId &&
          error &&
          typeof error === 'object' &&
          'code' in error &&
          error.code === 'terminal_not_found'
        ) {
          return null
        }
        throw error
      }
    ))
  if (terminal && confirmLive && !(await confirmLive())) {
    return
  }
  const latest = useAppStore.getState()
  const current = latest.terminalLayoutsByTabId[tabId]
  if (
    !layoutContainsLeafId(current?.root ?? null, leafId) ||
    current?.ptyIdsByLeafId?.[leafId] !== ptyId ||
    canonicalOrchestrationForRow(latest, paneKey)?.dispatchId ||
    resolveTerminalCloseRoute(latest, worktreeId, tabId)?.runtimeEnvironmentId !==
      route.runtimeEnvironmentId
  ) {
    return false
  }
  if (!terminal) {
    const detached = detachTerminalLayoutLeaf(current, leafId)
    if (!detached || detached.ptyId) {
      return false
    }
    latest.setTabLayout(tabId, detached.sourceLayout)
    latest.dropAgentStatus(paneKey, { paneRemoved: true })
    return true
  }
  if (!terminal.handle || (ptyId && 'ptyId' in terminal && terminal.ptyId !== ptyId)) {
    return false
  }
  const bound = ptyId ?? ('ptyId' in terminal ? terminal.ptyId : null)
  if (
    bound &&
    hasTerminalPtyOwnerOutsidePane(
      latest,
      getTerminalPtyOwnershipIdentity(latest, bound, worktreeId),
      tabId,
      leafId
    )
  ) {
    return false
  }
  const { close } = await callRuntimeRpc<{ close: RuntimeTerminalClose }>(
    target,
    'terminal.close',
    { terminal: terminal.handle }
  )
  return close.handle === terminal.handle && !close.ptyStopVerdict
}

// A pane request must never expand to all the dispatches in its tab.
export function requestWorkerPaneClose(
  worktreeId: string,
  tabId: string,
  paneKey: string,
  tabLabelOverride?: string,
  dismissRow?: () => void
): boolean {
  const state = useAppStore.getState()
  const context = canonicalOrchestrationForRow(state, paneKey)
  const dispatch = context?.dispatchId
  // Mounted non-workers already have the pane manager's close path.
  if (!dispatch && !dismissRow) {
    return false
  }
  const tab = state.tabsByWorktree[worktreeId]?.find((item) => item.id === tabId)
  const tabLabel = tabLabelOverride || tab?.customTitle || tab?.title || 'Worker'
  const owner = context && orchestrationProducer(context)
  const pane = parsePaneKey(paneKey)
  const ptyId = pane && state.terminalLayoutsByTabId[tabId]?.ptyIdsByLeafId?.[pane.leafId]
  const pinned = isUnifiedTabPinned(state, worktreeId, tabId) && shouldConfirmPinnedTabClose(state)
  const confirm = (onConfirm: () => void, onCancel?: () => void) =>
    useRunningTerminalCloseConfirmStore.getState().requestRunningTerminalCloseConfirm({
      terminalTabId: paneKey,
      tabLabel,
      copyKind: 'agent',
      onConfirm,
      onCancel
    })
  const close = async () => {
    if (dispatch && owner) {
      const current = canonicalOrchestrationForRow(useAppStore.getState(), paneKey)
      if (current?.dispatchId !== dispatch || orchestrationProducer(current) !== owner) {
        return
      }
      const result = await stopWorker(dispatch, owner, () => {
        const active = canonicalOrchestrationForRow(useAppStore.getState(), paneKey)
        return active?.dispatchId === dispatch &&
          orchestrationProducer(active) === owner &&
          isSettledWorker(active.dispatchStatus)
          ? paneKey
          : undefined
      })
      const latest = useAppStore.getState()
      const remaining = canonicalOrchestrationForRow(latest, paneKey)
      if (
        remaining &&
        (remaining.dispatchId !== dispatch || orchestrationProducer(remaining) !== owner)
      ) {
        return
      }
      if (result.processAction === 'closed_agent_terminal') {
        latest.dropAgentStatus(paneKey, { paneRemoved: true })
      } else if (latest.tabsByWorktree[worktreeId]?.some((tab) => tab.id === tabId)) {
        throw new Error('Orca could not confirm the worker terminal closed.')
      }
    } else {
      const confirmLive =
        !pinned && !ptyId
          ? () =>
              new Promise<boolean>((resolve) =>
                confirm(
                  () => resolve(true),
                  () => resolve(false)
                )
              )
          : undefined
      const closed = await closeStandalonePane(
        worktreeId,
        tabId,
        paneKey,
        ptyId ?? undefined,
        confirmLive
      )
      if (closed === undefined) {
        return
      }
      if (!closed) {
        throw new Error('Orca could not confirm the pane closed.')
      }
    }
    dismissRow?.()
  }
  const run = () =>
    void close().catch((error: unknown) =>
      toast.error(error instanceof Error ? error.message : 'Could not close the pane.')
    )
  if (pinned) {
    guardPinnedTabClose({ isPinned: true, tabLabel, onClose: run })
  } else if (
    dispatch
      ? isSettledWorker(context?.dispatchStatus) &&
        !hasLaterPaneActivity(state, paneKey, context?.dispatchCompletedAt)
      : !ptyId
  ) {
    run()
  } else {
    confirm(run)
  }
  return true
}
