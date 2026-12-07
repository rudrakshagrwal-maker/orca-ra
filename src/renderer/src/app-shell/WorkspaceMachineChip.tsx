import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, Globe, Laptop, Plus } from 'lucide-react'
import { useAppStore } from '@/store'
import { selectFolderWorkspaces } from '@/store/workspaces/catalog/workspace-record-fields'
import { useWorktreeMap } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { useSidebarHostScopeOptions } from '@/components/sidebar/worktree-list/controls/use-sidebar-host-scope-options'
import { sidebarMachineName } from '@/components/sidebar/SidebarToolbar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator
} from '@/components/ui/command'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import { getResourceExecutionHostIdForWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { textInputOwnsComposition } from '../../../shared/text-input-shortcut-policy'
import { lazyWithRetry } from './startup/lazy-with-retry'
import {
  ALL_EXECUTION_HOSTS_SCOPE,
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../shared/execution-host'
import {
  indexExecutionHostsById,
  pickerExecutionHosts
} from '../../../shared/execution-host/managed-orcad-execution-host'
import { getFolderWorkspaceHostId } from '../../../shared/folder-workspaces/folder-workspace-host-id'
import { folderWorkspaceKey, getActiveSidebarWorkspaceId } from '../../../shared/workspace-scope'
import { parseHostAccessLink } from '../../../shared/remote-runtime/pairing/remote-pairing-address'
import type { AddRemoteHostMode } from '@/components/sidebar/host-admission/ssh/AddRemoteHostDialog'

const AddRemoteHost = lazyWithRetry(() =>
  import('@/components/sidebar/host-admission/ssh/AddRemoteHostDialog').then((module) => ({
    default: module.AddRemoteHostDialog
  }))
)

export function WorkspaceMachineChip(): React.JSX.Element {
  const activeId = useAppStore((s) =>
    getActiveSidebarWorkspaceId(s.activeWorkspaceKey, s.activeWorktreeId)
  )
  const activeHostId = useAppStore((s) => s.activeWorkspaceExecutionHostId)
  const repos = useAppStore((s) => s.repos)
  const hostScope = useAppStore((s) => s.workspaceHostScope)
  const visibleHostIds = useAppStore((s) => s.visibleWorkspaceHostIds)
  const setHostScope = useAppStore((s) => s.setWorkspaceHostScope)
  const worktrees = useWorktreeMap()
  const folders = useAppStore(selectFolderWorkspaces)
  const projectGroups = useAppStore((s) => s.projectGroups)
  const { hostOptions } = useSidebarHostScopeOptions()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [addingHost, setAddingHost] = useState(false)
  const [connection, setConnection] = useState<{ mode: AddRemoteHostMode; address: string } | null>(
    null
  )
  const content = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const handoffFocus = useRef(false)
  const mac = getShortcutPlatform() === 'darwin'
  const hosts = useMemo(() => pickerExecutionHosts(hostOptions), [hostOptions])
  const hostsById = useMemo(() => indexExecutionHostsById(hostOptions), [hostOptions])
  const sessions = useMemo(() => {
    const state = useAppStore.getState()
    const entries = [
      ...[...worktrees.values()]
        .filter((workspace) => !workspace.isArchived)
        .map((workspace) => ({
          id: workspace.id,
          // RA 7 Dec: list sessions by project name, never by git branch.
          name: (() => {
            const project = repos.find((repo) => repo.id === workspace.repoId)?.displayName
            if (!project) {
              return workspace.displayName
            }
            return project
          })(),
          path: workspace.path,
          hostId: workspace.hostId ?? getResourceExecutionHostIdForWorktree(state, workspace.id)
        })),
      ...folders
        .filter((folder) => !folder.isArchived)
        .map((folder) => ({
          id: folderWorkspaceKey(folder.id),
          name: folder.name,
          path: folder.folderPath,
          hostId: getFolderWorkspaceHostId(folder, projectGroups)
        }))
    ]
    const hostOrder = new Map(hosts.map((host, index) => [host.id, index]))
    return entries
      .map((entry) => ({
        ...entry,
        ownerHostId: entry.hostId,
        hostId: hostsById.get(entry.hostId)?.id ?? entry.hostId
      }))
      .sort(
        (a, b) =>
          (hostOrder.get(a.hostId) ?? hosts.length) - (hostOrder.get(b.hostId) ?? hosts.length) ||
          a.name.localeCompare(b.name)
      )
      .map((entry, index) => ({ ...entry, shortcut: index + 1 }))
  }, [folders, hosts, hostsById, projectGroups, repos, worktrees])
  const session =
    sessions.find(
      (item) =>
        item.id === activeId && item.hostId === hostsById.get(activeHostId ?? item.hostId)?.id
    ) ?? sessions.find((item) => item.id === activeId)
  const activeRepoId = activeId ? worktrees.get(activeId)?.repoId : undefined
  const projectName = repos.find((repo) => repo.id === activeRepoId)?.displayName ?? session?.name
  const hostId = activeHostId ?? session?.hostId ?? LOCAL_EXECUTION_HOST_ID
  const host = hostsById.get(hostId)
  const Icon = hostId === LOCAL_EXECUTION_HOST_ID ? Laptop : Globe
  const machineName = host
    ? sidebarMachineName(host)
    : hostId === LOCAL_EXECUTION_HOST_ID
      ? 'This laptop'
      : 'Unknown machine'

  function changeOpen(next: boolean): void {
    if (next) {
      setQuery('')
      setAddingHost(false)
    }
    setOpen(next)
  }

  function select(item: (typeof sessions)[number]): void {
    handoffFocus.current = true
    setOpen(false)
    activateAndRevealWorkspace(item.id, {
      executionHostId: item.ownerHostId,
      navigationIntent: 'user-open'
    })
  }

  function create(onHost: ExecutionHostId): void {
    handoffFocus.current = true
    setOpen(false)
    useAppStore
      .getState()
      .openModal('add-repo', { sessionHostId: onHost, sessionName: query.trim() })
  }

  useEffect(() => {
    if (!open || addingHost) {
      return
    }
    const onKey = (event: KeyboardEvent): void => {
      if (
        !(event.target instanceof Node) ||
        !content.current?.contains(event.target) ||
        textInputOwnsComposition(event) ||
        (mac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        !/^[1-9]$/.test(event.key)
      ) {
        return
      }
      const item = sessions[Number(event.key) - 1]
      if (item) {
        event.preventDefault()
        event.stopImmediatePropagation()
        select(item)
      }
    }
    addAppKeyListener('keydown', onKey, { first: true })
    return () => removeAppKeyListener('keydown', onKey)
  }, [addingHost, mac, open, sessions])

  const groups = Map.groupBy(
    sessions.filter((item) => {
      const owner = hostsById.get(item.hostId)
      return [item.name, item.path, owner?.label].some((value) =>
        value?.toLowerCase().includes(query.trim().toLowerCase())
      )
    }),
    (item) => item.hostId
  )

  return (
    <>
      <Popover open={open} onOpenChange={changeOpen}>
        <PopoverTrigger asChild>
          <button type="button" className="ra-machine-chip" aria-label="Choose session">
            <Icon size={16} aria-hidden="true" />
            <span className="ra-machine-chip-copy">
              <strong title={projectName}>{projectName ?? 'No session'}</strong>
              <small>{machineName}</small>
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent
          ref={content}
          align="start"
          aria-label={addingHost ? 'Add remote host' : 'Choose session'}
          className="ra-menu-surface ra-session-picker w-[300px] max-w-[calc(100vw-12px)] p-1.5"
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            input.current?.focus()
          }}
          onCloseAutoFocus={(event) => {
            if (handoffFocus.current) {
              event.preventDefault()
              handoffFocus.current = false
            }
          }}
        >
          {addingHost ? (
            <RemoteHostSearch
              onBack={() => {
                setAddingHost(false)
                requestAnimationFrame(() => input.current?.focus())
              }}
              onSelect={(mode, address) => {
                handoffFocus.current = true
                setOpen(false)
                setConnection({ mode, address })
              }}
            />
          ) : (
            <Command shouldFilter={false} density="menu" aria-label="Sessions">
              <CommandInput
                ref={input}
                value={query}
                onValueChange={setQuery}
                iconClassName="hidden"
                placeholder="Filter or create..."
              />
              <CommandList>
                {[...groups].map(([id, items]) => {
                  const owner = hostsById.get(id)
                  const Device = id === LOCAL_EXECUTION_HOST_ID ? Laptop : Globe
                  const title = owner ? sidebarMachineName(owner) : 'Unknown machine'
                  return (
                    <CommandGroup
                      key={id}
                      heading={
                        <span className="flex items-center gap-2">
                          <Device className="size-3.5 shrink-0" />
                          <span className="min-w-0 flex-1 truncate">{title}</span>
                          <button
                            type="button"
                            className="rounded-sm p-0.5 hover:bg-accent"
                            title={`New session on ${title}`}
                            aria-label={`New session on ${title}`}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.stopPropagation()
                              }
                            }}
                            onClick={() => create(id)}
                          >
                            <Plus className="size-3.5" />
                          </button>
                        </span>
                      }
                    >
                      {items.map((item) => (
                        <CommandItem
                          key={`${item.hostId}:${item.id}`}
                          value={`${item.hostId}:${item.id}`}
                          onSelect={() => select(item)}
                        >
                          <Check
                            className={`size-3.5 ${item === session ? '' : 'invisible'}`}
                            aria-label={item === session ? 'Current session' : undefined}
                          />
                          <span className="min-w-0 flex-1 truncate" title={item.path}>
                            {item.name}
                          </span>
                          {item.shortcut <= 9 ? (
                            <kbd className="shrink-0 font-sans text-[11px] text-ra-meta">
                              {mac ? '⌘' : 'Ctrl'} {item.shortcut}
                            </kbd>
                          ) : null}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  )
                })}
                <CommandSeparator alwaysRender />
                <CommandItem value="new-session" onSelect={() => create(hostId)}>
                  <Plus className="size-3.5" />
                  <span className="truncate">
                    {query.trim() ? `New session “${query.trim()}”` : 'New session'}
                  </span>
                </CommandItem>
                <CommandItem value="remote-host" onSelect={() => setAddingHost(true)}>
                  <Globe className="size-3.5" /> Add remote host...
                </CommandItem>
                <CommandSeparator alwaysRender />
                <CommandGroup heading="Sidebar host filter">
                  {([ALL_EXECUTION_HOSTS_SCOPE, LOCAL_EXECUTION_HOST_ID] as const).map((scope) => {
                    const checked =
                      scope === hostScope &&
                      (scope !== ALL_EXECUTION_HOSTS_SCOPE || visibleHostIds === null)
                    return (
                      <CommandItem
                        key={scope}
                        value={`host-filter:${scope}`}
                        onSelect={() => setHostScope(scope)}
                      >
                        <Check className={`size-3.5 ${checked ? '' : 'invisible'}`} aria-hidden />
                        {scope === ALL_EXECUTION_HOSTS_SCOPE ? 'All hosts' : 'This laptop'}
                        {checked ? <span className="sr-only"> (current filter)</span> : null}
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
              </CommandList>
            </Command>
          )}
        </PopoverContent>
      </Popover>
      {connection ? (
        <Suspense fallback={null}>
          <AddRemoteHost
            mode={connection.mode}
            initialAddress={connection.address}
            onOpenChange={() => setConnection(null)}
          />
        </Suspense>
      ) : null}
    </>
  )
}

function RemoteHostSearch({
  onBack,
  onSelect
}: {
  onBack: () => void
  onSelect: (mode: AddRemoteHostMode, address: string) => void
}): React.JSX.Element {
  const [value, setValue] = useState('')
  const address = value.trim()
  const pairingLink =
    /^(?:https?:|wss?:|orca:)/i.test(address) || (address !== '' && parseHostAccessLink(address).ok)
  return (
    <Command shouldFilter={false} density="menu" aria-label="Remote host address">
      <CommandInput
        autoFocus
        value={value}
        onValueChange={setValue}
        placeholder="SSH address or pairing link"
      />
      <CommandList>
        {!pairingLink ? (
          <CommandItem value="ssh" onSelect={() => onSelect('ssh', address)}>
            <Globe className="size-3.5" />{' '}
            <span className="truncate">{address ? `Add SSH host ${address}` : 'Add SSH host'}</span>
          </CommandItem>
        ) : null}
        {!address || pairingLink ? (
          <CommandItem value="server" onSelect={() => onSelect('server', address)}>
            <Globe className="size-3.5" /> Pair Orca server
          </CommandItem>
        ) : null}
        <CommandItem value="back" onSelect={onBack}>
          <ArrowLeft className="size-3.5" /> Back to sessions
        </CommandItem>
      </CommandList>
    </Command>
  )
}
