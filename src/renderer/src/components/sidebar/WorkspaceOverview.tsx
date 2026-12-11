import {
  ArrowUpRight,
  Folder,
  Globe,
  Laptop,
  PanelRightClose,
  PanelRightOpen,
  Server
} from 'lucide-react'
import { useState } from 'react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { Button } from '@/components/ui/button'
import { getExecutionHostHealthLabel } from '@/runtime/hosts/display/runtime-host-copy'
import { useAppStore } from '@/store'
import { selectRepoByIdForActiveWorkspace } from '@/store/repos/active-workspace-repository'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host'
import { pickerExecutionHosts } from '../../../../shared/execution-host/managed-orcad-execution-host'
import type { RateLimitState } from '../../../../shared/rate-limit-types'
import { UsageMeter, usagePercent } from './SidebarAgentUsage'
import { sidebarMachineName } from './SidebarToolbar'
import { useSidebarAgentUsage } from './use-sidebar-agent-usage'
import type { SidebarHostOption } from './worktree-list/controls/sidebar-host-options'
import { useSidebarHostScopeOptions } from './worktree-list/controls/use-sidebar-host-scope-options'
import './workspace-overview.css'

const providers = [
  { id: 'claude', label: 'Claude' },
  { id: 'codex', label: 'Codex' },
  { id: 'antigravity', label: 'agy' }
] as const

function openComputers(): void {
  const state = useAppStore.getState()
  state.openSettingsTarget({ pane: 'servers', repoId: null })
  state.openSettingsPage()
}

export function WorkspaceOverviewContent({
  hosts,
  workspaceHost,
  repoName,
  repoRemote,
  usage,
  models
}: {
  hosts: SidebarHostOption[]
  workspaceHost?: SidebarHostOption
  repoName?: string
  repoRemote?: string
  usage: RateLimitState | null
  models: Partial<Record<(typeof providers)[number]['id'], string>>
}) {
  return (
    <div className="ra-overview-content scrollbar-sleek">
      <section>
        <h3>Workspace</h3>
        <div className="ra-overview-card">
          <div className="ra-overview-row">
            {workspaceHost?.kind === 'local' ? <Laptop size={15} /> : <Server size={15} />}
            <span>{workspaceHost ? sidebarMachineName(workspaceHost) : 'Unknown machine'}</span>
            {workspaceHost ? (
              <small>
                {workspaceHost.kind === 'local'
                  ? 'Local'
                  : workspaceHost.kind === 'ssh'
                    ? 'SSH'
                    : 'Server'}
              </small>
            ) : null}
          </div>
          {repoRemote ? (
            <a
              href={`https://${repoRemote}`}
              className="ra-overview-row"
              title={repoRemote}
              onClick={(event) => {
                event.preventDefault()
                void window.api.shell.openUrl(event.currentTarget.href)
              }}
            >
              <Globe size={15} />
              <span>{repoName ?? repoRemote}</span>
              <ArrowUpRight size={13} />
            </a>
          ) : (
            <div className="ra-overview-row">
              <Folder size={15} />
              <span>{repoName ?? 'No project selected'}</span>
            </div>
          )}
        </div>
      </section>
      <section>
        <div className="ra-overview-section-heading">
          <h3>Computers</h3>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Manage computers"
            title="Manage computers"
            onClick={openComputers}
          >
            <Server size={13} />
          </Button>
        </div>
        <div className="ra-overview-card">
          {hosts.map((host) => (
            <div className="ra-overview-row" key={host.id}>
              <span
                className="ra-overview-host-dot"
                data-online={host.health === 'local' || host.health === 'available'}
              />
              <span title={sidebarMachineName(host)}>{sidebarMachineName(host)}</span>
              <small title={host.failureReason}>
                {host.kind === 'ssh' ? 'SSH · ' : ''}
                {getExecutionHostHealthLabel(
                  host.health,
                  host.blockedReason,
                  undefined,
                  host.vmState
                )}
              </small>
            </div>
          ))}
          {!hosts.some((host) => /mac\s*mini/i.test(sidebarMachineName(host))) ? (
            <div className="ra-overview-row">
              <span className="ra-overview-host-dot" />
              <span>Mac mini</span>
              <small>Not paired</small>
            </div>
          ) : null}
        </div>
      </section>
      <section>
        <h3>Agents</h3>
        <div className="ra-overview-card">
          {providers.map(({ id, label }) => {
            const quota = usage?.[id]
            const model = models[id]
            const buckets = quota?.buckets?.filter(
              ({ name }) => name.toLowerCase() === model?.toLowerCase()
            )
            const windows = [
              {
                label: '5h',
                value: quota?.session ?? buckets?.find((bucket) => bucket.windowMinutes === 300)
              },
              {
                label: 'Weekly',
                value: quota?.weekly ?? buckets?.find((bucket) => bucket.windowMinutes === 10080)
              }
            ]
            return (
              <div className="ra-overview-agent" key={id}>
                <div className="ra-overview-row">
                  <AgentIcon agent={id} size={15} />
                  <span>{label}</span>
                  <small title={model}>{model ?? 'Model unavailable'}</small>
                </div>
                {windows.map(({ label: windowLabel, value }) => (
                  <div
                    className="ra-overview-usage"
                    key={windowLabel}
                    aria-label={`${label} ${windowLabel} usage`}
                  >
                    <span>{windowLabel}</span>
                    <UsageMeter value={value?.usedPercent} />
                    <span>{value ? usagePercent(value) : 'Unavailable'}</span>
                  </div>
                ))}
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}

function ActiveWorkspaceOverview() {
  const { hostOptions } = useSidebarHostScopeOptions()
  const repo = useAppStore((state) => selectRepoByIdForActiveWorkspace(state, state.activeRepoId))
  const hostId =
    useAppStore((state) => state.activeWorkspaceExecutionHostId) ?? LOCAL_EXECUTION_HOST_ID
  const entries = useAppStore((state) => state.agentStatusByPaneKey)
  const usage = useSidebarAgentUsage()
  const hosts = pickerExecutionHosts(hostOptions)
  const workspaceHost = hosts.find(
    (host) => host.id === hostId || host.aliasHostIds?.includes(hostId)
  )
  const models = Object.fromEntries(
    providers.map(({ id }) => [
      id,
      Object.values(entries)
        .filter((entry) => entry.agentType === id && entry.model)
        .reduce<(typeof entries)[string] | undefined>(
          (latest, entry) => (!latest || entry.updatedAt > latest.updatedAt ? entry : latest),
          undefined
        )?.model
    ])
  )
  const remote = repo?.gitRemoteIdentity?.canonicalKey
  const repoRemote =
    remote && /^[a-z0-9][a-z0-9.-]*(?::\d+)?\/[\w./%-]+$/i.test(remote) ? remote : undefined
  return (
    <WorkspaceOverviewContent
      hosts={hosts}
      workspaceHost={workspaceHost}
      repoName={repo?.displayName}
      repoRemote={repoRemote}
      usage={usage}
      models={models}
    />
  )
}

export function WorkspaceOverview() {
  const [open, setOpen] = useState(true)
  const Icon = open ? PanelRightClose : PanelRightOpen
  return (
    <aside aria-label="Overview" className="ra-overview" data-collapsed={!open || undefined}>
      <header>
        {open ? <h2>Overview</h2> : null}
        <Button
          variant="ghost"
          size="icon-xs"
          aria-expanded={open}
          aria-controls={open ? 'workspace-overview-content' : undefined}
          aria-label={open ? 'Hide overview' : 'Show overview'}
          title={open ? 'Hide overview' : 'Show overview'}
          onClick={() => setOpen(!open)}
        >
          <Icon size={15} />
        </Button>
      </header>
      {open ? (
        <div id="workspace-overview-content">
          <ActiveWorkspaceOverview />
        </div>
      ) : null}
    </aside>
  )
}
