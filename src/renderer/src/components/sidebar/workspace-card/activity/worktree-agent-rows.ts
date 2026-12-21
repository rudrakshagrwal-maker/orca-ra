import type { Tab } from '../../../../../../shared/tab-types'
import { parseAgentStatusPaneIdentity } from '../../../../../../shared/agent-status/identity/agent-status-worktree-attribution'
import type { DashboardAgentRow } from '@/components/dashboard/useDashboardData'
import {
  isAgentStatusFresh,
  AGENT_STATUS_STALE_AFTER_MS
} from '../../../../../../shared/agent-status/contracts/agent-status-freshness'
import type { RetainedAgentEntry } from '@/store/slices/agent-status/agent-status-contract'

import type {
  AgentStatusEntry,
  AgentStatusOrchestrationContext
} from '../../../../../../shared/agent-status/contracts/agent-status-types'
import {
  makePaneKey,
  parseLegacyNumericPaneKey,
  parsePaneKey
} from '../../../../../../shared/workspace-layout/stable-pane-id'
import type {
  TerminalLayoutSnapshot,
  TerminalPaneLayoutNode,
  TerminalTab
} from '../../../../../../shared/workspace-layout/terminal-tab-types'
import { resolveRuntimePaneTitleLeafId } from '../../../../../../shared/runtime-pane-title-leaf-id'
import { resolveAgentRowState } from '../../../../../../shared/agent-status/presentation/agent-row-decay-state'
import { tabHasLivePty } from '../../../../../../shared/tab-has-live-pty'
import { buildTitleDerivedAgentRows } from './worktree-title-derived-agent-rows'
import type { TitleDerivedPaneForeground } from './title-derived-pane-agent-identity'
import { buildSubagentChildRows } from './worktree-subagent-child-rows'
import { compareWorktreeAgentRows } from './worktree-agent-row-order'
import { tabFromWorktreeAttributedStatusEntry } from './worktree-agent-row-fallback-tab'
import { agentEntrySessionStartedAt as effectiveWorktreeAgentRowStartedAt } from '../../../../../../shared/agent-session/lifecycle/agent-session-start-time'
import { resolveRowAgentType } from './worktree-agent-row-type'
import {
  entryWithRuntimeOrchestration,
  unreportedWorkerRow
} from './worktree-agent-row-orchestration'

function countTerminalLayoutLeaves(node: TerminalPaneLayoutNode | null | undefined): number {
  if (!node) {
    return 0
  }
  if (node.type === 'leaf') {
    return 1
  }
  return countTerminalLayoutLeaves(node.first) + countTerminalLayoutLeaves(node.second)
}

function seenStablePaneKeysForTab(seenPaneKeys: Set<string>, tabId: string): string[] {
  const keys: string[] = []
  for (const paneKey of seenPaneKeys) {
    const parsed = parsePaneKey(paneKey)
    if (parsed?.tabId === tabId) {
      keys.push(paneKey)
    }
  }
  return keys
}

function isRetainedLegacyAliasOfSeenStablePane(args: {
  paneKey: string
  terminalLayoutsByTabId?: Record<string, TerminalLayoutSnapshot | undefined>
  seenPaneKeys: Set<string>
}): boolean {
  const legacy = parseLegacyNumericPaneKey(args.paneKey)
  if (!legacy) {
    return false
  }
  const stablePaneKeys = seenStablePaneKeysForTab(args.seenPaneKeys, legacy.tabId)
  if (stablePaneKeys.length === 0) {
    return false
  }

  const layout = args.terminalLayoutsByTabId?.[legacy.tabId]
  const leafId = resolveRuntimePaneTitleLeafId(layout, legacy.numericPaneId)
  if (leafId) {
    return args.seenPaneKeys.has(makePaneKey(legacy.tabId, leafId))
  }

  // A single stable pane supersedes retained numeric aliases left by old PaneManager remounts.
  return countTerminalLayoutLeaves(layout?.root) === 1 && stablePaneKeys.length === 1
}

function markSeenPaneKeyForCurrentTab(args: {
  paneKey: string | undefined
  currentTabsById: ReadonlyMap<string, TerminalTab>
  seenPaneKeys: Set<string>
}): void {
  const parsed = parseAgentStatusPaneIdentity(args.paneKey)
  if (args.paneKey && parsed && args.currentTabsById.has(parsed.tabId)) {
    args.seenPaneKeys.add(args.paneKey)
  }
}

function markCompletedWorkerParentPaneKeysSeen(args: {
  entries: AgentStatusEntry[]
  retained: RetainedAgentEntry[]
  runtimeAgentOrchestrationByPaneKey?: Record<string, AgentStatusOrchestrationContext>
  currentTabsById: ReadonlyMap<string, TerminalTab>
  seenPaneKeys: Set<string>
}): void {
  const markEntry = (entry: AgentStatusEntry): void => {
    const rowEntry = entryWithRuntimeOrchestration(entry, args.runtimeAgentOrchestrationByPaneKey)
    if (rowEntry.state !== 'done') {
      return
    }
    // Completed workers may own a visible parent pane’s stale spinner title.
    markSeenPaneKeyForCurrentTab({
      paneKey: rowEntry.orchestration?.parentPaneKey,
      currentTabsById: args.currentTabsById,
      seenPaneKeys: args.seenPaneKeys
    })
  }

  for (const entry of args.entries) {
    markEntry(entry)
  }
  for (const retained of args.retained) {
    markEntry(retained.entry)
  }
}

export function buildWorktreeAgentRows(args: {
  tabs: TerminalTab[]
  representedTabs?: ReadonlyMap<string, Tab>
  entries: AgentStatusEntry[]
  retained: RetainedAgentEntry[]
  runtimePaneTitlesByTabId?: Record<string, Record<number, string>>
  ptyIdsByTabId?: Record<string, string[]>
  terminalLayoutsByTabId?: Record<string, TerminalLayoutSnapshot | undefined>
  runtimeAgentOrchestrationByPaneKey?: Record<string, AgentStatusOrchestrationContext>
  paneForegroundAgentByPaneKey?: Record<string, TitleDerivedPaneForeground>
  now: number
  keepWorkingTitleEvidence?: boolean
}): DashboardAgentRow[] {
  const rows: DashboardAgentRow[] = []
  const seenPaneKeys = new Set<string>()
  const currentTabsById = new Map(args.tabs.map((tab) => [tab.id, tab] as const))
  const retained = args.retained.filter(
    (row) => currentTabsById.has(row.tab.id) || args.representedTabs?.has(row.entry.paneKey)
  )

  const entriesByTabId = new Map<string, AgentStatusEntry[]>()
  for (const entry of args.entries) {
    const parsed = parseAgentStatusPaneIdentity(
      entry.paneKey,
      args.representedTabs?.get(entry.paneKey)
    )
    if (!parsed) {
      continue
    }
    const bucket = entriesByTabId.get(parsed.tabId)
    if (bucket) {
      bucket.push(entry)
    } else {
      entriesByTabId.set(parsed.tabId, [entry])
    }
  }

  const ptyIdsByTabId = args.ptyIdsByTabId ?? {}

  for (const tab of args.tabs) {
    const explicitEntries = entriesByTabId.get(tab.id) ?? []
    const hasLivePty = tabHasLivePty(ptyIdsByTabId, tab.id)
    for (const entry of explicitEntries) {
      const rowEntry = entryWithRuntimeOrchestration(entry, args.runtimeAgentOrchestrationByPaneKey)
      const isFresh = isAgentStatusFresh(rowEntry, args.now, AGENT_STATUS_STALE_AFTER_MS)
      const startedAt = effectiveWorktreeAgentRowStartedAt(rowEntry)
      rows.push({
        paneKey: rowEntry.paneKey,
        entry: rowEntry,
        tab,
        agentType: resolveRowAgentType(rowEntry, tab),
        rowSource: 'live',
        state: resolveAgentRowState(rowEntry, args.now, hasLivePty),
        startedAt
      })
      rows.push(...buildSubagentChildRows({ parentEntry: rowEntry, tab, parentIsFresh: isFresh }))
      seenPaneKeys.add(rowEntry.paneKey)
    }
  }

  const completedWorkerParentKeys = new Set<string>()
  markCompletedWorkerParentPaneKeysSeen({
    entries: args.entries,
    retained,
    runtimeAgentOrchestrationByPaneKey: args.runtimeAgentOrchestrationByPaneKey,
    currentTabsById,
    seenPaneKeys: completedWorkerParentKeys
  })
  for (const paneKey of completedWorkerParentKeys) {
    seenPaneKeys.add(paneKey)
  }

  const titleRows = buildTitleDerivedAgentRows({ ...args, seenPaneKeys })
  const suppressedTitleKeys = new Set<string>()
  for (const paneKey of seenPaneKeys) {
    const legacy = parseLegacyNumericPaneKey(paneKey)
    if (!legacy) {
      continue
    }
    const slot = Number(legacy.numericPaneId)
    const slotRow = titleRows.find(
      (row) => row.tab.id === legacy.tabId && row.runtimePaneId === slot
    )
    const leafId = slotRow
      ? null
      : resolveRuntimePaneTitleLeafId(
          args.terminalLayoutsByTabId?.[legacy.tabId],
          legacy.numericPaneId
        )
    const row =
      slotRow ??
      (leafId
        ? titleRows.find(
            (candidate) =>
              candidate.runtimePaneId === undefined &&
              candidate.paneKey === makePaneKey(legacy.tabId, leafId)
          )
        : undefined)
    const liveRow = rows.find((candidate) => candidate.paneKey === paneKey)
    if (row && liveRow) {
      liveRow.runtimePaneId = row.runtimePaneId
      liveRow.activationPaneKey = row.paneKey
    }
    if (
      row &&
      (!args.keepWorkingTitleEvidence ||
        completedWorkerParentKeys.has(paneKey) ||
        (row.state !== 'working' && row.state !== 'waiting'))
    ) {
      suppressedTitleKeys.add(row.paneKey)
    }
  }
  rows.push(...titleRows.filter((row) => !suppressedTitleKeys.has(row.paneKey)))

  // Main can attribute workers before tabs hydrate; keep them visible without waiting for local membership.
  for (const entry of args.entries) {
    if (seenPaneKeys.has(entry.paneKey)) {
      continue
    }
    const rowEntry = entryWithRuntimeOrchestration(entry, args.runtimeAgentOrchestrationByPaneKey)
    const startedAt = effectiveWorktreeAgentRowStartedAt(rowEntry)
    const tab = tabFromWorktreeAttributedStatusEntry(
      rowEntry,
      startedAt,
      args.representedTabs?.get(rowEntry.paneKey)
    )
    if (!tab) {
      continue
    }
    const isFresh = isAgentStatusFresh(rowEntry, args.now, AGENT_STATUS_STALE_AFTER_MS)
    rows.push({
      paneKey: rowEntry.paneKey,
      entry: rowEntry,
      tab,
      agentType: resolveRowAgentType(rowEntry, tab),
      rowSource: 'live',
      // Even synthesized tabs use available PTY evidence to distinguish idle from unverifiable decay.
      state: resolveAgentRowState(rowEntry, args.now, tabHasLivePty(ptyIdsByTabId, tab.id)),
      startedAt
    })
    rows.push(...buildSubagentChildRows({ parentEntry: rowEntry, tab, parentIsFresh: isFresh }))
    seenPaneKeys.add(rowEntry.paneKey)
  }

  for (const [key, context] of Object.entries(args.runtimeAgentOrchestrationByPaneKey ?? {})) {
    if (!seenPaneKeys.has(key)) {
      const row = unreportedWorkerRow(key, context, currentTabsById, args.terminalLayoutsByTabId)
      if (row) {
        rows.push(row)
        seenPaneKeys.add(key)
      }
    }
  }

  for (const ra of retained) {
    if (seenPaneKeys.has(ra.entry.paneKey)) {
      continue
    }
    if (
      isRetainedLegacyAliasOfSeenStablePane({
        paneKey: ra.entry.paneKey,
        terminalLayoutsByTabId: args.terminalLayoutsByTabId,
        seenPaneKeys
      })
    ) {
      continue
    }
    const rowEntry = entryWithRuntimeOrchestration(
      ra.entry,
      args.runtimeAgentOrchestrationByPaneKey
    )
    const tab = currentTabsById.get(ra.tab.id) ?? ra.tab
    rows.push({
      paneKey: rowEntry.paneKey,
      entry: rowEntry,
      tab,
      agentType: resolveRowAgentType(rowEntry, tab),
      rowSource: 'retained',
      state: 'done',
      startedAt: ra.startedAt
    })
  }

  // Status pings can reorder entries; sort equal-start agents deterministically.
  rows.sort(compareWorktreeAgentRows)
  return rows
}
