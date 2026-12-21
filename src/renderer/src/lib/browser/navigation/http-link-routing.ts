import {
  localhostLabelRouteForHttpLink,
  openLabeledLocalhostLink
} from './http-link-localhost-route'
import type {
  LocalhostLinkRepo,
  LocalhostLinkProject,
  LocalhostLinkWorktree
} from './http-link-localhost-route'
import { translate } from '@/i18n/i18n'
import { toast } from 'sonner'
import type { WorkspacePortScanResult } from '../../../../../shared/workspace-ports'
import type { GlobalSettings } from '../../../../../shared/global-settings-types'
import type { OpenHttpLinkOptions } from './http-link-destinations'

export type HttpLinkSourceOwner =
  | { kind: 'local' }
  | { kind: 'runtime'; runtimeEnvironmentId: string }
  | { kind: 'ssh'; connectionId: string }
  | { kind: 'unknown' }

export type HttpLinkStoreState = {
  settings?: Partial<
    Pick<
      GlobalSettings,
      'openLinksInApp' | 'activeRuntimeEnvironmentId' | 'localhostWorktreeLabelsEnabled'
    >
  > | null
  repos?: readonly LocalhostLinkRepo[]
  projects?: readonly LocalhostLinkProject[]
  worktreesByRepo?: Record<string, LocalhostLinkWorktree[]>
  allWorktrees?: () => LocalhostLinkWorktree[]
  workspacePortScan?: { result: WorkspacePortScanResult } | null
  workspacePortScansByKey?: Record<string, WorkspacePortScanResult>
}

let storeAccessor: (() => HttpLinkStoreState) | null = null

export function registerHttpLinkStoreAccessor(fn: () => HttpLinkStoreState): void {
  storeAccessor = fn
}

async function openSystemHttpLink(url: string): Promise<void> {
  try {
    await window.api.shell.openUrl(url)
  } catch {
    toast.error(translate('auto.lib.workspace.browser.tab.open.urlFailed', 'Unable to open URL.'))
  }
}

export type HttpLinkDestination = 'system-browser' | 'none'

export function openHttpLink(url: string, opts: OpenHttpLinkOptions = {}): HttpLinkDestination {
  if (opts.linkContext?.isCurrentRequest?.() === false) {
    return 'none'
  }
  const { sourceOwner } = opts
  const state = storeAccessor?.()
  const localhostRoute = state ? localhostLabelRouteForHttpLink(url, state, sourceOwner) : null
  if (!localhostRoute) {
    void openSystemHttpLink(url)
    return 'system-browser'
  }
  void openLabeledLocalhostLink(url, localhostRoute, (labeledUrl) => {
    if (opts.linkContext?.isCurrentRequest?.() === false) {
      return
    }
    void openSystemHttpLink(labeledUrl)
  })
  return 'system-browser'
}

export async function resolveLocalhostHttpLinkDisplayUrl(
  url: string,
  sourceOwner?: HttpLinkSourceOwner
): Promise<string | null> {
  const state = storeAccessor?.()
  if (!state) {
    return null
  }
  // Resolve hover and click through the same route so remote loopback cannot borrow a local workspace label.
  const localhostRoute = localhostLabelRouteForHttpLink(url, state, sourceOwner)
  if (!localhostRoute) {
    return null
  }
  try {
    const result = await window.api.localhostWorktreeLabels.register(localhostRoute)
    return result.url
  } catch {
    return null
  }
}
