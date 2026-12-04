import {
  REQUEST_ACTIVE_TERMINAL_PANE_SPLIT_EVENT,
  type RequestActiveTerminalPaneSplitDetail
} from '@/constants/terminal'

const pendingSplits = new Map<string, RequestActiveTerminalPaneSplitDetail>()

export function takePendingTerminalPaneSplit(tabId: string): RequestActiveTerminalPaneSplitDetail | undefined {
  const detail = pendingSplits.get(tabId)
  pendingSplits.delete(tabId)
  return detail
}

export function requestActiveTerminalPaneSplit(detail: RequestActiveTerminalPaneSplitDetail): void {
  if (detail.tabId) pendingSplits.set(detail.tabId, detail)
  window.dispatchEvent(
    new CustomEvent<RequestActiveTerminalPaneSplitDetail>(
      REQUEST_ACTIVE_TERMINAL_PANE_SPLIT_EVENT,
      { detail }
    )
  )
}
