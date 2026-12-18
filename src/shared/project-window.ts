// RA: the child gets the terminal tree and titles, never a workspace session.
import type { TerminalPaneLayoutNode } from './workspace-layout/terminal-tab-types'
import type { KeybindingOverrides } from './keybindings/types'
import type { ITheme } from '@xterm/xterm'

export type ProjectView = {
  id: string
  name: string
  dark: boolean
  // RA: only resolved display values cross into the viewer.
  appearance: {
    theme: ITheme | null
    fontFamily: string
    fontSize: number
    minimumContrastRatio: number
  }
  keybindings: KeybindingOverrides
  selected: string | null
  tabs: {
    id: string
    title: string
    worktreeId: string
    root: TerminalPaneLayoutNode
    activeLeafId: string | null
    ptys: Record<string, string>
  }[]
}

export type ProjectWindowApi = {
  menu: (view: ProjectView | string) => Promise<'open' | 'settings' | null>
  open: (view: ProjectView, drag: boolean) => Promise<boolean>
  update: (view: ProjectView | null) => void
  focus: (ptyId?: string) => void
  onChange: (handler: (id: string | null) => void) => () => void
}
