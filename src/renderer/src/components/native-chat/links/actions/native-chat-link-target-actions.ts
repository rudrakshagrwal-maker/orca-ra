import {
  buildHttpLinkActions,
  systemBrowserDestination,
  openRoutedHttpLink
} from '@/lib/browser/navigation/http-link-destinations'
import {
  buildFileLinkActions,
  type FileLinkActions,
  type TerminalFileLinkActionDeps
} from '@/components/terminal-pane/links/files/terminal-file-link-actions'
import { routeNativeChatHref } from '../../../../../../shared/native-chat/native-chat-href-routing'
import { useAppStore } from '../../../../store/index'
import { resolveNativeChatFileLink, type NativeChatResolvedFileLink } from './native-chat-file-link'
import type { NativeChatFileLinkContext } from './native-chat-file-link-context'
import { resolveNativeChatHttpLinkSourceOwner } from './native-chat-http-link-source-owner'
import { showFileLinkOpenFailureToast } from '@/lib/files/open/file-link-open-failure-toast'
import type { Translate } from '@/i18n/use-translate'

/** How a chat file link opens; an underlined link must answer every open, so a miss says why. */
export function nativeChatFileOpenDeps(
  target: NativeChatResolvedFileLink,
  context: NativeChatFileLinkContext
): TerminalFileLinkActionDeps {
  return {
    worktreeId: context.worktreeId,
    worktreePath: context.worktreePath,
    runtimeEnvironmentId: context.runtimeEnvironmentId,
    hostFileOnly: true,
    sourceTabId: context.sourceTabId,
    onOpenFailure: (failure) => showFileLinkOpenFailureToast(target.absolutePath, failure)
  }
}

export function nativeChatFileLinkActions(
  target: NativeChatResolvedFileLink,
  context: NativeChatFileLinkContext,
  t?: Translate
): FileLinkActions {
  return buildFileLinkActions(
    target.absolutePath,
    target.line,
    target.column,
    { ...nativeChatFileOpenDeps(target, context), omitOpenInNewTab: true },
    resolveNativeChatHttpLinkSourceOwner(useAppStore.getState(), context.worktreeId),
    t,
    target.isDirectoryHint ? { directoryHint: true } : undefined
  )
}

export function nativeChatLinkActions(
  href: string,
  context: NativeChatFileLinkContext | null,
  t?: Translate
): FileLinkActions | null {
  if (!context) {
    return null
  }
  const route = routeNativeChatHref(href)
  if (route.kind === 'file') {
    const target = resolveNativeChatFileLink(href, context)
    return target ? nativeChatFileLinkActions(target, context, t) : null
  }
  if (route.kind !== 'web' || !/^https?:/i.test(route.url)) {
    return null
  }
  const sourceOwner = resolveNativeChatHttpLinkSourceOwner(
    useAppStore.getState(),
    context.worktreeId
  )
  return {
    destination: route.url,
    kind: 'url',
    ...buildHttpLinkActions(
      systemBrowserDestination,
      () => openRoutedHttpLink(route.url, { worktreeId: context.worktreeId, sourceOwner }),
      t
    )
  }
}
