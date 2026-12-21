import { isSystemSessionEnding } from '../../crash-reporting/process-exits/expected-teardown-state'
import { isHostShuttingDown } from '../../startup/quit/host-shutdown-state'
import { AgentHookServerRowOwnership } from './server-row-ownership'

export abstract class AgentHookServerPaneExit extends AgentHookServerRowOwnership {
  private systemSessionQueryEndsAt = 0

  noteSystemSessionQueryEnding(): void {
    this.systemSessionQueryEndsAt = Date.now() + 15_000
  }

  protected clearSystemSessionQueryEnding(): void {
    this.systemSessionQueryEndsAt = 0
  }

  protected noteTerminalInput(paneKey: string, fromUser: boolean): void {
    if (fromUser) {
      this.clearSystemSessionQueryEnding()
    }
    this.programStatusFacets.noteInput(paneKey)
  }

  protected isEnding(): boolean {
    return (
      isHostShuttingDown() || isSystemSessionEnding() || Date.now() < this.systemSessionQueryEndsAt
    )
  }
}
