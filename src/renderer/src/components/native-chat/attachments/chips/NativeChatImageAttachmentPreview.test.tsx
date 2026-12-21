// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NativeChatImageAttachments } from '../../media/images/NativeChatImageAttachments'
import { NativeChatImageAttachmentPreview } from './NativeChatImageAttachmentPreview'
import type { NativeChatComposerImageAttachment } from './native-chat-image-attachment'

const mocks = vi.hoisted(() => ({
  useLocalImageSrc: vi.fn(),
  getConnectionIdForFile: vi.fn(() => {
    throw new Error('Image preview fixtures must not resolve editor file connections')
  })
}))

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, string>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => options?.[name] ?? '')
}))

vi.mock('@/lib/workspace/ownership/connection-context', () => ({
  getConnectionIdForFile: mocks.getConnectionIdForFile
}))

vi.mock('@/components/editor/document-images/useLocalImageSrc', () => ({
  getLocalImageCacheKey: (path: string) => path,
  useLocalImageSrc: mocks.useLocalImageSrc
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  mocks.useLocalImageSrc.mockReset()
  expect(mocks.getConnectionIdForFile).not.toHaveBeenCalled()
  mocks.getConnectionIdForFile.mockClear()
})

function renderPreview(
  attachment: NativeChatComposerImageAttachment,
  hostEnvironmentId?: string
): void {
  vi.stubGlobal('IntersectionObserver', undefined)
  render(
    <NativeChatImageAttachmentPreview
      number={1}
      attachment={attachment}
      hostEnvironmentId={hostEnvironmentId}
      onRemove={vi.fn()}
    />
  )
}

describe('NativeChatImageAttachmentPreview', () => {
  it('opens the original image with the system app even when a thumbnail is available', () => {
    const openFilePath = vi.fn(async () => true)
    vi.stubGlobal('api', { shell: { openFilePath } })
    mocks.useLocalImageSrc.mockReturnValue('blob:on-disk-1')
    renderPreview({ id: 'a1', path: '/tmp/example.png', previewUrl: 'data:thumbnail' })
    fireEvent.click(screen.getByRole('button', { name: /example.png/ }))
    expect(openFilePath).toHaveBeenCalledWith('/tmp/example.png', 'local')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('opens a transcript file even if the browser cannot render a thumbnail', () => {
    const openFilePath = vi.fn(async () => true)
    vi.stubGlobal('api', { shell: { openFilePath } })
    vi.stubGlobal('IntersectionObserver', undefined)
    render(
      <NativeChatImageAttachments
        blocks={[{ type: 'image-ref', path: 'C:\\photos\\album #1.HEIC' }]}
        runtimeContext={{ target: { kind: 'local' }, worktreeId: 'wt', worktreePath: 'C:\\photos' }}
      />
    )
    fireEvent.click(screen.getByRole('button'))
    expect(openFilePath).toHaveBeenCalledWith('C:\\photos\\album #1.HEIC', 'local')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
