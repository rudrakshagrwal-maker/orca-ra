import type { Terminal } from '@xterm/xterm'
import { stripTerminalSelectionGutter } from '../../../../../shared/terminal/output/terminal-selection-gutter'

// RA: standalone terminals cannot import the whole desktop store for one preference.
let trimsGutter: () => boolean | undefined = () => true
export function registerTerminalGutterPreference(read: typeof trimsGutter) {
  trimsGutter = read
}

/**
 * The selection text every terminal clipboard path should write: screen cells
 * minus the left gutter the agent CLI painted them behind (#19770).
 */
export function readTerminalClipboardSelection(terminal: Pick<Terminal, 'getSelection'>): string {
  const selection = terminal.getSelection()
  // Missing legacy settings retain the default trimming behavior.
  if (trimsGutter() === false) {
    return selection
  }
  return stripTerminalSelectionGutter(selection)
}
