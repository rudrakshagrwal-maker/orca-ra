import type { DashboardAgentRow } from '@/components/dashboard/useDashboardData'
import { formatShortTimeAgo } from '@/lib/time-format/short-time-ago'
import { resolveAgentRowPaneLiveTitle } from '@/components/dashboard/agent-row-pane-live-title'
import type { AppState } from '@/store/types'
import { basename } from '@/lib/path'
import {
  LOCAL_EXECUTION_HOST_ID,
  getConnectionExecutionHostId,
  getRepoExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host'
import { getFolderWorkspaceHostId } from '../../../../shared/folder-workspaces/folder-workspace-host-id'
import { getPtyExecutionHost } from '../../../../shared/terminal/pty/lifecycle/terminal-execution-host'
import { folderWorkspaceKey } from '../../../../shared/workspace-scope'
import type { Worktree } from '../../../../shared/worktree/types'
import { layoutContainsLeafId } from '../../../../shared/workspace-layout/terminal-pane-tree'
import { parsePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import type { TerminalTab } from '../../../../shared/workspace-layout/terminal-tab-types'
import {
  meaningfulAgentSessionTitle,
  resolveAgentSessionTitle
} from '../../../../shared/tab-title-resolution'
import { agentStatusEvidenceObservedAt } from '../../../../shared/agent-status/contracts/agent-status-freshness'
import { isPaneSleepRecord } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import { parseAskFromStatus } from '../../../../shared/native-chat/input/native-chat-ask'
import { parseNativeChatApprovalEnvelope } from '../../../../shared/native-chat/input/native-chat-approval-envelope'
import type { readSidebarAgentRows } from './use-sidebar-agent-rows'
import type { buildSidebarAgentTree } from './sidebar-agent-tree'
import type { selectRaProjectState } from './ra-project-rows'
import type { SidebarHostOption } from './worktree-list/controls/sidebar-host-options'
import { getAgentDotState } from './workspace-card/activity/worktree-card-agent-summary'

const SIDEBAR_STATES = ['Needs you', 'Working', 'Asleep', 'Done'] as const

export type SidebarRow = {
  id: string
  tab: TerminalTab
  agent?: DashboardAgentRow
  agentType?: string
  shellName?: string
  title: string
  project: string
  worktreeName?: string
  sessionName?: string
  path?: string
  companyId: string
  hostId: ExecutionHostId | null
  ownerHostId?: ExecutionHostId | null
  state: (typeof SIDEBAR_STATES)[number]
  dotState?: ReturnType<typeof getAgentDotState>
  timestamp: number
  pinned: boolean
  closed: boolean
  dismissOnly?: boolean
}

function sidebarHostAliases(hostOptions: SidebarHostOption[]) {
  return new Map(
    hostOptions.flatMap(
      (host) => host.aliasHostIds?.map((alias) => [alias, host.id] as const) ?? []
    )
  )
}

export function buildSidebarProjects(
  projectState: ReturnType<typeof selectRaProjectState>,
  worktrees: ReadonlyMap<string, Worktree>,
  hostOptions: SidebarHostOption[]
) {
  const aliases = sidebarHostAliases(hostOptions)
  const worktreesByRepo = Map.groupBy(worktrees.values(), (worktree) => worktree.repoId)
  return [
    ...projectState.repos.map((repo) => {
      const host = getRepoExecutionHostId(repo)
      const owned = worktreesByRepo.get(repo.id) ?? []
      return {
        id: repo.id,
        label: repo.displayName,
        hostId: aliases.get(host) ?? host,
        target: (owned.find((worktree) => worktree.isMainWorktree) ?? owned[0])?.id
      }
    }),
    ...projectState.folders
      .filter((folder) => !folder.isArchived)
      .map((folder) => {
        const id = folderWorkspaceKey(folder.id)
        const host = getFolderWorkspaceHostId(folder, projectState.groups)
        return { id, label: folder.name, hostId: aliases.get(host) ?? host, target: id }
      })
  ]
}

export function groupSidebarProjects(
  rows: SidebarRow[],
  projects: ReturnType<typeof buildSidebarProjects>,
  includeEmpty: boolean
) {
  const byProject = Map.groupBy(rows, (row) => row.companyId)
  const known = projects.flatMap((project) => {
    const items = byProject.get(project.id) ?? []
    byProject.delete(project.id)
    return items.length || includeEmpty ? [{ ...project, items }] : []
  })
  return [
    ...known,
    ...Array.from(byProject, ([id, items]) => ({
      id,
      label: items[0].project,
      hostId: items[0].hostId,
      target: undefined,
      items
    }))
  ]
}

export function buildSidebarAgentList(
  tree: ReturnType<typeof buildSidebarAgentTree>,
  inputs: ReturnType<typeof readSidebarAgentRows>['inputs'] & {
    dismissed?: ReadonlyMap<string, number | null>
  },
  projectState: ReturnType<typeof selectRaProjectState>,
  worktrees: ReadonlyMap<string, Worktree>,
  hostOptions: SidebarHostOption[],
  sleeping: AppState['sleepingAgentSessionsByPaneKey'],
  windowsShell?: string
): SidebarRow[] {
  const repos = new Map(projectState.repos.map((repo) => [repo.id, repo]))
  const folders = new Map<string, (typeof projectState.folders)[number]>(
    projectState.folders.map((folder) => [folderWorkspaceKey(folder.id), folder])
  )
  const aliasHosts = sidebarHostAliases(hostOptions)
  const sleepByTabId = new Map(
    Object.values(sleeping)
      .filter(isPaneSleepRecord)
      .map((record) => [record.tabId ?? parsePaneKey(record.paneKey)?.tabId, record])
  )
  const tabKey = (workspace: string, id: string) => `${workspace}\0${id}`
  const openTabs = new Set(
    Object.values(inputs.tabsByWorktree)
      .flat()
      .map((tab) => tabKey(tab.worktreeId, tab.id))
  )
  for (const tab of Object.values(inputs.unifiedTabsByWorktree).flat()) {
    if (tab.contentType === 'terminal' || tab.contentType === 'agent-session') {
      openTabs.add(tabKey(tab.worktreeId, tab.id))
      if (tab.contentType === 'terminal') {
        openTabs.add(tabKey(tab.worktreeId, tab.entityId))
      }
    }
  }
  const buildRow = (tab: TerminalTab, agent?: DashboardAgentRow): SidebarRow => {
    const worktree = worktrees.get(tab.worktreeId)
    const repo = worktree && repos.get(worktree.repoId)
    const folder = folders.get(tab.worktreeId)
    const leaf = agent && parsePaneKey(agent.activationPaneKey ?? agent.paneKey)?.leafId
    const layout = inputs.terminalLayoutsByTabId[tab.id]
    const sleep = agent ? sleeping[agent.paneKey] : sleepByTabId.get(tab.id)
    const asleep = agent?.rowSource !== 'subagent' && !!sleep && isPaneSleepRecord(sleep)
    const ptyHost = getPtyExecutionHost((leaf && layout?.ptyIdsByLeafId?.[leaf]) || tab.ptyId)
    const connectionId = agent?.entry.connectionId ?? sleep?.connectionId
    const host =
      (ptyHost === 'foreign' ? null : ptyHost) ??
      (connectionId ? getConnectionExecutionHostId(connectionId) : null) ??
      worktree?.hostId ??
      (folder ? getFolderWorkspaceHostId(folder, projectState.groups) : null) ??
      (repo ? getRepoExecutionHostId(repo) : ptyHost === 'foreign' ? null : LOCAL_EXECUTION_HOST_ID)
    const closed = !!agent && tree.closedParentPaneKeys.has(agent.paneKey)
    const missingPane = !!(leaf && layout?.root && !layoutContainsLeafId(layout.root, leaf))
    const missing = !openTabs.has(tabKey(tab.worktreeId, tab.id))
    const dispatch = agent && inputs.runtimeAgentOrchestrationByPaneKey[agent.paneKey]
    const liveTitle =
      agent &&
      resolveAgentRowPaneLiveTitle(
        layout,
        inputs.runtimePaneTitlesByTabId[tab.id],
        leaf,
        agent.runtimePaneId
      )
    const title =
      agent?.childRow?.name ||
      agent?.entry.orchestration?.displayName ||
      agent?.entry.orchestration?.taskTitle ||
      (liveTitle !== undefined ? meaningfulAgentSessionTitle(liveTitle ?? '') : null) ||
      resolveAgentSessionTitle(
        tab,
        agent?.entry.terminalTitle ?? sleep?.terminalTitle,
        'Untitled session',
        agent?.entry.providerSession?.id
      )
    const dotState = asleep ? 'idle' : agent && getAgentDotState(agent)
    const needsYou = dotState === 'permission' || dotState === 'waiting' || dotState === 'blocked'
    const shell = tab.shellOverride ?? (host === LOCAL_EXECUTION_HOST_ID ? windowsShell : undefined)
    return {
      id: agent?.paneKey ?? tab.id,
      tab,
      agent,
      agentType: agent?.agentType ?? sleep?.agent ?? tab.launchAgent,
      shellName: shell ? basename(shell).replace(/\.exe$/i, '') : undefined,
      title,
      path: tab.startupCwd ?? worktree?.path ?? folder?.folderPath ?? repo?.path,
      project: repo?.displayName ?? folder?.name ?? worktree?.displayName ?? 'Terminals',
      worktreeName: worktree?.displayName,
      sessionName: worktree?.isMainWorktree
        ? repo?.displayName
        : (worktree?.displayName ?? folder?.name),
      companyId: repo?.id ?? tab.worktreeId,
      hostId: host && (aliasHosts.get(host) ?? host),
      ownerHostId: host,
      dotState,
      state: needsYou
        ? 'Needs you'
        : asleep || closed
          ? 'Asleep'
          : dotState === 'done'
            ? 'Done'
            : 'Working',
      timestamp: asleep
        ? sleep.capturedAt
        : agent
          ? agentStatusEvidenceObservedAt(agent.entry)
          : tab.createdAt,
      pinned: !!(tab.isPinned || worktree?.isPinned || folder?.isPinned),
      closed,
      dismissOnly:
        closed ||
        missingPane ||
        agent?.rowSource === 'subagent' ||
        (missing && !dispatch?.dispatchId)
    }
  }
  const agents = [...tree.rootRows, ...[...tree.childrenByParentPaneKey.values()].flat()].filter(
    (row) =>
      !row.tab.botProfile &&
      (row.rowSource !== 'subagent' || row.childRow?.kind === 'agent' || !row.childRow)
  )
  const agentTabs = new Set(agents.map((row) => row.tab.id))
  return [
    ...agents.map((row) => buildRow(row.tab, row)),
    ...Object.values(inputs.tabsByWorktree)
      .flat()
      .filter((tab) => !tab.botProfile && !agentTabs.has(tab.id))
      .map((tab) => buildRow(tab))
  ].filter((row) => {
    if (folders.get(row.tab.worktreeId)?.isArchived) {
      return false
    }
    if (!row.agent || !inputs.dismissed?.has(row.id)) {
      return true
    }
    const stamp = row.closed ? null : row.agent.entry.stateStartedAt
    return (
      (!row.dismissOnly && openTabs.has(tabKey(row.tab.worktreeId, row.tab.id))) ||
      inputs.dismissed.get(row.id) !== stamp
    )
  })
}

export function sidebarQuestion(row: SidebarRow): string | undefined {
  const entry = row.agent?.entry
  if (row.state !== 'Needs you' || !entry?.interactivePrompt) {
    return undefined
  }
  const asks = parseAskFromStatus(entry.interactivePrompt, entry.toolName)
  const approval = parseNativeChatApprovalEnvelope(entry.interactivePrompt, row.agentType)
  return (
    asks?.questions[0]?.question ?? approval?.summary ?? (approval ? entry.toolInput : undefined)
  )
}

export const SIDEBAR_ACTIVITY_PRIORITY = ['Needs you', 'Failed', 'Working', 'Done', 'Idle'] as const
export type SidebarActivityStatus = (typeof SIDEBAR_ACTIVITY_PRIORITY)[number]

export function sidebarActivityStatus(row: SidebarRow): SidebarActivityStatus {
  if (row.state === 'Needs you') {
    return 'Needs you'
  }
  if (row.dotState === 'failed') {
    return 'Failed'
  }
  if (row.state === 'Done') {
    return 'Done'
  }
  return row.dotState === 'working' || row.dotState === 'monitoring' ? 'Working' : 'Idle'
}

export function sidebarActivityDetails(row: SidebarRow, now: number) {
  return {
    status: sidebarActivityStatus(row),
    age: formatShortTimeAgo(row.agent?.entry.stateStartedAt || row.timestamp, now)
  }
}

export function groupSidebarRows(
  rows: SidebarRow[],
  group: 'State' | 'Time',
  now: number
): [string, SidebarRow[]][] {
  if (group === 'State') {
    return SIDEBAR_STATES.map((state) => [state, rows.filter((row) => row.state === state)])
  }
  const today = new Date(now).setHours(0, 0, 0, 0)
  const yesterday = new Date(today).setDate(new Date(today).getDate() - 1)
  return [
    ['Today', rows.filter((row) => row.timestamp >= today)],
    ['Yesterday', rows.filter((row) => row.timestamp >= yesterday && row.timestamp < today)],
    ['Older', rows.filter((row) => row.timestamp < yesterday)]
  ]
}
