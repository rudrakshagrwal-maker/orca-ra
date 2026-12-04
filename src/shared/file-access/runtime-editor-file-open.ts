import type { RuntimeNavigationTarget } from '../runtime-navigation'

export type RuntimeFileOpenResult = {
  worktree: string
  relativePath: string
  kind: 'markdown' | 'text' | 'binary' | 'image'
  opened: boolean
}

export type RuntimeFileOpenPosition = {
  line: number
  column?: number
}

/** A runtime file-open request or the details of a main-owned open the window should show. */
export type RuntimeEditorFileOpen = {
  worktreeId: string
  filePath: string
  relativePath: string
  runtimeEnvironmentId?: string | null
  navigation?: RuntimeNavigationTarget
  position?: RuntimeFileOpenPosition
  sourcePlacement?: { groupId: string; afterTabId: string }
}

export type RuntimeEditorDiffOpen = Omit<RuntimeEditorFileOpen, 'position'> & {
  staged: boolean
  oldPath?: string
}

/** `frameSeq`: the layout stream position whose frame draws the tab. */
export type RuntimeEditorTabReveal = RuntimeEditorFileOpen & { tabId: string; frameSeq?: number }
