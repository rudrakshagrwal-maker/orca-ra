// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { SettingsSidebar } from './SettingsSidebar'

vi.mock('@/hooks/useShortcutLabel', () => ({ useShortcutKeyComboDetails: () => [] }))
vi.mock('@/store/index', () => ({
  useAppStore: (
    select: (state: { settingsSearchInputQuery: string; isFullScreen: boolean }) => unknown
  ) => select({ settingsSearchInputQuery: '', isFullScreen: false })
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('labels dev builds and copies the installed build date and short commit', async () => {
  const writeClipboardText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('api', { ui: { writeClipboardText } })
  vi.stubGlobal('ORCA_BUILD_DATE', '20 Dec 2026')
  const props = {
    activeSectionId: 'general',
    settings: null,
    generalGroups: [],
    repoSections: [],
    hasRepos: false,
    onBack: vi.fn(),
    onSelectSection: vi.fn()
  }
  const { unmount } = render(<SettingsSidebar {...props} />)
  expect(screen.getByText('Dev build')).toBeTruthy()

  unmount()

  vi.stubEnv('DEV', false)
  render(<SettingsSidebar {...props} />)
  const label = '20 Dec 2026 · 0000000'
  fireEvent.click(screen.getByRole('button', { name: label }))
  expect(writeClipboardText).toHaveBeenCalledWith(label)
  expect(await screen.findByText('Copied')).toBeTruthy()
})
