import { beginLinkOpenRequest } from '../../links/link-open-request'
import { translate } from '@/i18n/i18n'
import { openHttpLink } from './http-link-routing'
import type { HttpLinkSourceOwner } from '@/lib/browser/navigation/http-link-routing'
import type { BrowserLinkOpenContext } from './browser-link-destination'
import type { Translate } from '@/i18n/use-translate'

export type OpenHttpLinkOptions = {
  worktreeId?: string | null
  allowRemoteInApp?: boolean
  forceSystemBrowser?: boolean
  forceInApp?: boolean
  modifierHeld?: boolean
  sourceOwner?: HttpLinkSourceOwner
  linkContext?: BrowserLinkOpenContext
}

export type HttpLinkDestination = 'orca' | 'system'

export type HttpLinkActionDestinations = {
  primary: HttpLinkDestination
  alternate?: HttpLinkDestination
}

export type HttpLinkAction = {
  external?: boolean
  label: string
  run: () => void | Promise<void>
}

export const systemBrowserDestination: HttpLinkActionDestinations = { primary: 'system' }

export function httpLinkDirectClickDestination(
  destinations: HttpLinkActionDestinations,
  shiftKey: boolean
): HttpLinkDestination {
  return shiftKey ? (destinations.alternate ?? destinations.primary) : destinations.primary
}

export function httpLinkDestinationLabel(
  destination: HttpLinkDestination,
  t: Translate = translate
): string {
  return destination === 'orca'
    ? t('auto.components.terminal.pane.TerminalLinkActionPopover.orcaBrowser', 'Orca Browser')
    : t('auto.components.terminal.pane.TerminalLinkActionPopover.systemBrowser', 'System Browser')
}

export function buildHttpLinkActions(
  destinations: HttpLinkActionDestinations | undefined,
  open: (destination: HttpLinkDestination | undefined) => void | Promise<void>,
  t: Translate = translate
): { primary: HttpLinkAction; alternate?: HttpLinkAction } {
  const primaryDestination = destinations?.primary
  const primary: HttpLinkAction = {
    external: primaryDestination === 'system',
    label: primaryDestination
      ? httpLinkDestinationLabel(primaryDestination, t)
      : t('auto.components.terminal.pane.TerminalLinkActionPopover.openLink', 'Open link'),
    run: () => open(primaryDestination)
  }
  const alternateDestination = destinations?.alternate
  if (!alternateDestination) {
    return { primary }
  }
  return {
    primary,
    alternate: {
      external: alternateDestination === 'system',
      label: httpLinkDestinationLabel(alternateDestination, t),
      run: () => open(alternateDestination)
    }
  }
}

export type RoutedHttpLinkOptions = {
  worktreeId: string
  sourceTabId?: string | null
  sourceOwner?: HttpLinkSourceOwner
  modifierHeld?: boolean
}

export function openRoutedHttpLink(url: string, deps: RoutedHttpLinkOptions): void {
  const isCurrentRequest = beginLinkOpenRequest()
  openHttpLink(url, {
    sourceOwner: deps.sourceOwner ?? { kind: 'local' },
    linkContext: { linkIntent: null, isCurrentRequest }
  })
}
