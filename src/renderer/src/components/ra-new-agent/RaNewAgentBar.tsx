import { useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { ShortcutKeyCombo } from '@/components/ShortcutKeyCombo'
import { useAppStore } from '@/store'
import { useWorktreeMap } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { openNewTerminalTabInWorkspace } from '@/store/terminals/terminal-active-workspace-creation'
import { getResourceExecutionHostIdForWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { activateAndRevealWorkspaceWithOutcome } from '@/lib/workspace/activation/worktree-activation'
import { launchAgentInNewTabWithOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab'
import { settleAgentTabLaunch } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab-host-agents'
import { createNonSecureContextUuid } from '../../../../shared/non-secure-context-uuid'
import { getActiveSidebarWorkspaceId } from '../../../../shared/workspace-scope'
import { UNRESOLVED_OWNER_HOST_ID, type ExecutionHostId } from '../../../../shared/execution-host'
import {
  buildRaProjects,
  selectLiveSidebarAgents,
  selectRaProjectState
} from '../sidebar/ra-project-rows'
import { useSidebarAgentRows } from '../sidebar/use-sidebar-agent-rows'
import { useSidebarHostScopeOptions } from '../sidebar/worktree-list/controls/use-sidebar-host-scope-options'
import { sidebarMachineName } from '../sidebar/SidebarToolbar'
import { isImeCompositionKeyDown } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { RA_AGENT_LAUNCH_OPTIONS as AGENTS } from './ra-agent-launch-options'

const LABELS = ['Company', 'Agent', 'On']
const KEY_CAP = 'ra-launch-key'

export function RaNewAgentBar({
  targetGroupId,
  initialWorkspaceId,
  onClose
}: {
  targetGroupId: string | null
  // RA 7 Dec: a project's + in the sidebar opens the bar on that project.
  initialWorkspaceId?: string
  onClose: (launched?: boolean) => void
}): React.JSX.Element {
  const [prompt, setPrompt] = useState('')
  const [companyId, setCompanyId] = useState<string>()
  const [agent, setAgent] = useState<(typeof AGENTS)[number]['id']>('claude')
  const [hostId, setHostId] = useState<ExecutionHostId>()
  const [option, setOption] = useState(-1)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const submitted = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const activeId = useAppStore((s) =>
    getActiveSidebarWorkspaceId(s.activeWorkspaceKey, s.activeWorktreeId)
  )
  const projectState = useAppStore(useShallow(selectRaProjectState))
  const worktrees = useWorktreeMap()
  const agentRows = useSidebarAgentRows()
  const showSessionWarning =
    agent !== 'terminal' &&
    selectLiveSidebarAgents(agentRows).filter((row) => row.rowSource === 'live').length >= 3
  const { hostOptions } = useSidebarHostScopeOptions()
  const store = useAppStore.getState()
  const projects = buildRaProjects(
    { ...projectState, filterRepoIds: [], hostIds: null, hostScope: 'all' },
    worktrees,
    agentRows
  )
  const company =
    projects.find((item) => item.id === companyId) ??
    (initialWorkspaceId ? projects.find((item) => item.owns(initialWorkspaceId)) : undefined) ??
    projects.find((item) => activeId && item.owns(activeId)) ??
    projects[0]
  const registry = new Map(hostOptions.map((host) => [host.id, sidebarMachineName(host)]))
  const companyWorktrees = (
    company ? [...worktrees.values()].filter((worktree) => company.owns(worktree.id)) : []
  ).sort(
    (a, b) =>
      Number(b.id === activeId) - Number(a.id === activeId) ||
      Number(b.isMainWorktree) - Number(a.isMainWorktree)
  )
  const hosts = new Map<ExecutionHostId, { label: string; workspaceId: string }>()
  const candidates = companyWorktrees.map((worktree) => ({
    id: worktree.id,
    owner: worktree.hostId
  }))
  if (company?.target && !candidates.some(({ id }) => id === company.target)) {
    candidates.push({ id: company.target, owner: undefined })
  }
  for (const candidate of candidates) {
    const id = candidate.owner ?? getResourceExecutionHostIdForWorktree(store, candidate.id)
    if (id !== UNRESOLVED_OWNER_HOST_ID && !hosts.has(id)) {
      hosts.set(id, { label: registry.get(id) ?? id, workspaceId: candidate.id })
    }
  }
  const chosenHost = hostId && hosts.has(hostId) ? hostId : hosts.keys().next().value
  const target = chosenHost ? hosts.get(chosenHost) : undefined
  const values = [
    company?.name ?? 'No project',
    agent === 'antigravity' ? 'agy' : AGENTS.find(({ id }) => id === agent)?.label,
    target?.label ?? 'No machine'
  ]

  function cycle(index: number, step: number): void {
    setError('')
    if (index === 0 && projects.length) {
      const current = projects.findIndex(({ id }) => id === company?.id)
      setCompanyId(projects[(current + step + projects.length) % projects.length].id)
    }
    if (index === 1) {
      const current = AGENTS.findIndex(({ id }) => id === agent)
      setAgent(AGENTS[(current + step + AGENTS.length) % AGENTS.length].id)
    }
    if (index === 2 && hosts.size) {
      const ids = [...hosts.keys()]
      const current = chosenHost ? ids.indexOf(chosenHost) : -1
      setHostId(ids[(current + step + ids.length) % ids.length])
    }
  }

  async function launch(): Promise<void> {
    if (submitted.current) {
      return
    }
    if (!target || !chosenHost) {
      setError('Choose a project with a workspace on a machine.')
      return
    }
    submitted.current = true
    setPending(true)
    setError('')
    try {
      const { workspaceId } = target
      const result = activateAndRevealWorkspaceWithOutcome(workspaceId, {
        navigationIntent: 'user-open',
        providesInitialSurface: true,
        executionHostId: chosenHost
      })
      if (!('opened' in result)) {
        throw new Error('Could not open the project.')
      }
      const groupId =
        workspaceId === activeId
          ? (targetGroupId ?? store.activeGroupIdByWorktree[workspaceId])
          : undefined
      if (agent === 'terminal') {
        await openNewTerminalTabInWorkspace(useAppStore.getState, workspaceId, groupId)
      } else {
        const launchResult = launchAgentInNewTabWithOutcome({
          requestId: createNonSecureContextUuid(),
          agent,
          worktreeId: workspaceId,
          groupId,
          selectedExecutionHostId: chosenHost,
          workspaceExecutionHostId: chosenHost,
          requestedSurface: 'terminal',
          prompt: prompt.trim(),
          promptDelivery: 'submit-after-ready'
        })
        const outcome = await settleAgentTabLaunch(launchResult)
        if (outcome.kind === 'cancelled' || outcome.kind === 'failed') {
          throw new Error('Could not start the agent on this machine.')
        }
      }
      onClose(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not open a new tab.')
      submitted.current = false
      setPending(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) {
          onClose()
        }
      }}
    >
      <DialogContent
        className="ra-new-agent"
        overlayClassName="ra-new-agent-scrim"
        showCloseButton={false}
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          input.current?.focus()
        }}
        onCloseAutoFocus={(event) => {
          if (submitted.current) {
            event.preventDefault()
          }
        }}
        onKeyDown={(event) => {
          if (isImeCompositionKeyDown(event) || pending) {
            return
          }
          if (event.key === 'Tab') {
            event.preventDefault()
            const delta = event.shiftKey ? -1 : 1
            setOption(option === -1 ? (delta === 1 ? 0 : 2) : (option + delta + 3) % 3)
          } else if (option >= 0 && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
            event.preventDefault()
            cycle(option, event.key === 'ArrowRight' ? 1 : -1)
          } else if (event.key === 'Enter') {
            event.preventDefault()
            void launch()
          }
        }}
      >
        <DialogTitle className="sr-only">New agent</DialogTitle>
        <input
          ref={input}
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          placeholder="What should the agent do?"
          aria-label="What should the agent do?"
          aria-describedby={option >= 0 ? `ra-launch-option-${option}` : undefined}
          autoComplete="off"
          readOnly={pending}
        />
        <div className="ra-launch-options">
          {LABELS.map((label, index) => (
            <button
              key={label}
              id={`ra-launch-option-${index}`}
              type="button"
              tabIndex={-1}
              data-current={option === index}
              disabled={pending}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => {
                setOption(index)
                cycle(index, 1)
                input.current?.focus()
              }}
            >
              {label}
              <strong>{values[index]}</strong>
            </button>
          ))}
        </div>
        {error ? (
          <p className="ra-launch-error" role="alert">
            {error}
          </p>
        ) : null}
        {showSessionWarning && (
          <p className="text-xs text-muted-foreground" role="status">
            Three or more agent sessions are open. Starting another can increase memory use.
          </p>
        )}
        <div className="ra-launch-footer">
          <button type="button" tabIndex={-1} disabled={pending} onClick={() => void launch()}>
            <ShortcutKeyCombo keys={['Enter']} keyCapClassName={KEY_CAP} />{' '}
            {pending ? 'starting' : 'start'}
          </button>
          <span>
            <ShortcutKeyCombo keys={['Tab']} keyCapClassName={KEY_CAP} /> next option
          </span>
          <span>
            <ShortcutKeyCombo keys={['←→']} keyCapClassName={KEY_CAP} /> change
          </span>
          <button type="button" tabIndex={-1} disabled={pending} onClick={() => onClose()}>
            <ShortcutKeyCombo keys={['Esc']} keyCapClassName={KEY_CAP} /> close
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
