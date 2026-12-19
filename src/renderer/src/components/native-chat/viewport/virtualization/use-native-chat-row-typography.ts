import { useCallback, useMemo, useState, useRef, type RefObject } from 'react'
import { nativeChatColumnWidthBucket } from '../../appearance/native-chat-appearance-style'
import { useNativeChatStoreAppearanceStyle } from '../../appearance/use-native-chat-store-appearance-style'

export function useNativeChatRowTypography(contentRef: RefObject<HTMLDivElement | null>) {
  const [columnWidthPx, setColumnWidthPx] = useState<number | null>(null)
  const commitWidth = useCallback((width: number | null) => {
    setColumnWidthPx(nativeChatColumnWidthBucket(width))
  }, [])
  const measureWidth = useMeasuredWidth(commitWidth)
  const measureContent = useCallback(
    (node: HTMLDivElement | null) => {
      contentRef.current = node
      measureWidth(node)
    },
    [contentRef, measureWidth]
  )
  const style = useNativeChatStoreAppearanceStyle(columnWidthPx)
  const lineHeightPx = style['--chat-estimated-line-height']
  const charsPerLine = style['--chat-estimated-chars-per-line']
  const spacingScale = style['--chat-estimated-spacing-scale']
  const typography = useMemo(
    () => ({ lineHeightPx, charsPerLine, spacingScale }),
    [lineHeightPx, charsPerLine, spacingScale]
  )
  return { measureContent, typography }
}

function useMeasuredWidth(onWidth: (width: number | null) => void) {
  const observerRef = useRef<ResizeObserver | null>(null)
  const widthRef = useRef<number | null>(null)

  return useCallback(
    (node: HTMLDivElement | null) => {
      observerRef.current?.disconnect()
      observerRef.current = null

      const commitWidth = (width: number | null): void => {
        if (Object.is(widthRef.current, width)) {
          return
        }
        widthRef.current = width
        onWidth(width)
      }

      if (!node || typeof ResizeObserver === 'undefined') {
        commitWidth(node ? node.getBoundingClientRect().width : null)
        return
      }

      const updateWidth = (): void => {
        commitWidth(node.getBoundingClientRect().width)
      }
      updateWidth()
      const observer = new ResizeObserver(updateWidth)
      observer.observe(node)
      observerRef.current = observer
    },
    [onWidth]
  )
}
