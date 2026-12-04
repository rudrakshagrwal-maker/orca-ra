import { expect, it } from 'vitest'
import { getAgentsPaneSearchEntries } from './agents/agents-search'
import { getAppearancePaneSearchEntries } from './appearance/appearance-search'
import { getGeneralPaneSearchEntries } from './general/general-search'
import { matchesSettingsSearch } from './search/settings-search'

it('does not offer search results for retired controls', () => {
  const entries = [
    ...getAgentsPaneSearchEntries(),
    ...getAppearancePaneSearchEntries(),
    ...getGeneralPaneSearchEntries()
  ]
  for (const query of [
    'Tab order', 'Left sidebar appearance', 'Workspace card layout',
    'Also show pinned worktrees in their original lists', 'Titlebar app name',
    'Claude subagent navigation', 'Prompt cache timer'
  ]) {
    expect(matchesSettingsSearch(query, entries), query).toBe(false)
  }
})
