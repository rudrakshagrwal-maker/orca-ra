import { defineMethod } from '../../core'
import { getRemoteServerUpdaterSnapshot } from '../../../hosts/management/remote-server-updater'
import { getPublishedHostDescriptor } from '../../../hosts/platform-probe/host-descriptor'
import { StatusGetParams } from '../../../../../shared/rpc-contract/status-params'
import { readHostMachineWithin } from '../../../hosts/platform-probe/runtime-host-machine'
import { MACHINE_NAME_PUBLISH_WAIT_MS } from '../../../hosts/platform-probe/runtime-machine-name'
import { projectRepoVisibilityForClient } from '../../repo-visibility-projection'
import { supportsWorktreeVisibilitySourceDefaults } from '../../worktree-visibility-client-capability'
import { listSessionTabsInventory } from '../session-tabs/session-tabs-inventory'

const STATUS_SNAPSHOT_METHOD = defineMethod({
  name: 'status.snapshot',
  permission: 'workspace',
  params: null,
  handler: async (_params, context) => {
    const { runtime } = context
    const [workspaceList, terminalList, { snapshots }] = await Promise.all([
      runtime.getWorktreePs(
        Number.MAX_SAFE_INTEGER,
        supportsWorktreeVisibilitySourceDefaults(context)
      ),
      runtime.listTerminals(undefined, Number.MAX_SAFE_INTEGER, {
        snapshot: true,
        includeVisualLayouts: true
      }),
      listSessionTabsInventory(context)
    ])
    return {
      projects: runtime.listProjects(),
      repos: runtime
        .listVisibleRepos()
        .map((repo) => projectRepoVisibilityForClient(repo, context)),
      folderWorkspaces: runtime.listVisibleFolderWorkspaces(),
      worktrees: workspaceList.worktrees.map(
        ({ preview: _preview, agents: _agents, ...worktree }) => worktree
      ),
      agents: workspaceList.worktrees.flatMap(({ worktreeId, agents }) =>
        agents.map(({ paneKey, parentPaneKey, state, agentType, conversationName, updatedAt }) => ({
          paneKey,
          parentPaneKey,
          state,
          agentType,
          conversationName,
          updatedAt,
          worktreeId
        }))
      ),
      terminals: terminalList.terminals.map(({ preview: _preview, ...terminal }) => terminal),
      layouts: terminalList.visualLayouts ?? [],
      tabLayouts: snapshots.map(
        ({ worktree, activeGroupId, activeTabId, tabGroups, tabGroupLayout, tabs }) => ({
          worktree,
          activeGroupId,
          activeTabId,
          tabGroups,
          tabGroupLayout,
          tabs: tabs.map(({ id, type, title }) => ({ id, type, title }))
        })
      ),
      workspaceHostScope: workspaceList.hostScope,
      terminalHostScope: terminalList.hostScope,
      truncated: workspaceList.truncated || terminalList.truncated
    }
  }
})

export const STATUS_METHODS = [
  defineMethod({
    name: 'status.get',
    permission: 'workspace',
    params: StatusGetParams,
    handler: async (params, { runtime, pairedDeviceId }) => {
      // Why: a liveness probe needs only an answer; the full status is ~12 KB on every idle probe.
      if (params.probe === true) {
        return { runtimeId: runtime.getRuntimeId() }
      }
      // Bound friendly-name waiting below the CLI status timeout; slow lookup falls back to hostname, never host-down.
      // Hardware shares that bound; a slow first probe omits hostMachine until a later read.
      const [, hostMachine] = await Promise.all([
        runtime.machineNameReady(),
        readHostMachineWithin(MACHINE_NAME_PUBLISH_WAIT_MS)
      ])
      const snapshot = getRemoteServerUpdaterSnapshot(runtime.getRuntimeId())
      const hostDescriptor = getPublishedHostDescriptor(runtime.getRuntimeId())
      return {
        ...runtime.getStatus(),
        ...(hostDescriptor ? { hostDescriptor } : {}),
        ...(hostMachine ? { hostMachine } : {}),
        ...(pairedDeviceId ? { pairedDeviceId } : {}),
        appVersion: snapshot.appVersion,
        remoteUpdateSupport: snapshot.support
      }
    }
  }),
  STATUS_SNAPSHOT_METHOD
] as const
