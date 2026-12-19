import { NativeChatSessionGate } from './host-access/NativeChatSessionGate'
import { NativeChatResolvedView } from './NativeChatResolvedView'
import { useNativeChatStatusEntry } from './session/status/use-native-chat-status-entry'
import type { NativeChatBridgeViewProps } from './native-chat-view-types'
import { NativeChatPaneFileDropSurface } from './attachments/intake/NativeChatPaneFileDropSurface'
import { NativeChatFileLinkExistenceProvider } from './links/actions/use-native-chat-file-link-existence'
import { NativeChatMarkdownImageOwnerProvider } from './media/images/native-chat-markdown-image-owner'

export default function NativeChatView(props: NativeChatBridgeViewProps): React.JSX.Element {
  return (
    <NativeChatPaneFileDropSurface className="relative flex h-full min-h-0 min-w-0 w-full">
      <NativeChatBridgeView {...props} />
    </NativeChatPaneFileDropSurface>
  )
}

function NativeChatBridgeView({
  terminalTabId,
  isVisible,
  isFocusedGroup,
  paneKey: preferredPaneKey,
  targetPtyId = null,
  launchAgent,
  resolvedAgent,
  ownsTabWideLaunchDraft,
  onSwitchToTerminal,
  readTerminalScreen,
  readTerminalDraft,
  contextMenuActions
}: NativeChatBridgeViewProps): React.JSX.Element {
  const { entry: agentStatusEntry, paneKey } = useNativeChatStatusEntry(
    terminalTabId,
    preferredPaneKey
  )
  return (
    <NativeChatSessionGate
      paneKey={paneKey}
      launchAgent={launchAgent}
      resolvedAgent={resolvedAgent}
      agentStatusEntry={agentStatusEntry}
      ptyId={targetPtyId}
    >
      {(resolution) => (
        <NativeChatFileLinkExistenceProvider tabId={terminalTabId}>
          <NativeChatMarkdownImageOwnerProvider
            sessionId={resolution.sessionId}
            tabId={terminalTabId}
            isVisible={isVisible}
          >
            <NativeChatResolvedView
              paneKey={resolution.paneKey}
              agent={resolution.agent}
              sessionId={resolution.sessionId}
              transcriptPath={resolution.transcriptPath}
              isVisible={isVisible}
              isFocusedGroup={isFocusedGroup}
              targetPtyId={targetPtyId}
              terminalTabId={terminalTabId}
              ownsTabWideLaunchDraft={ownsTabWideLaunchDraft}
              onSwitchToTerminal={onSwitchToTerminal}
              readTerminalScreen={readTerminalScreen}
              readTerminalDraft={readTerminalDraft}
              contextMenuActions={contextMenuActions}
            />
          </NativeChatMarkdownImageOwnerProvider>
        </NativeChatFileLinkExistenceProvider>
      )}
    </NativeChatSessionGate>
  )
}
