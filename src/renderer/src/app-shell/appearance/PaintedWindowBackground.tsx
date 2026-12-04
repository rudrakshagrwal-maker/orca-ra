import { useEffect, useRef } from 'react'
import { useAppStore } from '@/store'
import {
  installWindowVisibilityInterval,
  isWindowVisible,
  subscribeWindowVisibility
} from '@/lib/window-activity/window-visibility-interval'
import { syncWindowPaintings, windowPaintingChanges } from './window-paintings'
import './painted-window-background.css'

const ROTATION_MS = 60 * 60 * 1000
const FADE_MS = 1000

export function PaintedWindowBackground(): React.JSX.Element {
  const enabled = useAppStore((state) => state.settings?.paintedBackground === true)
  const selected = useAppStore((state) => state.settings?.windowPainting ?? undefined)
  const layerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const sync = (): void => {
      void syncWindowPaintings().catch((error) => {
        console.warn('[painted background] Unable to sync paintings', error)
      })
    }
    if (isWindowVisible()) {
      sync()
      return undefined
    }
    const stop = subscribeWindowVisibility(() => {
      if (isWindowVisible()) {
        stop()
        sync()
      }
    })
    return stop
  }, [])

  useEffect(() => {
    const nextPainting = window.api?.ui?.nextWindowPainting
    const layer = layerRef.current
    if (!enabled || !nextPainting || !layer) {
      return undefined
    }
    let stopped = false
    let request = 0
    let current: { name: string; image: HTMLImageElement } | undefined
    let decoding: HTMLImageElement | undefined
    let fading: { animation: Animation; previous: HTMLImageElement } | undefined
    let lastRotation = -Infinity
    const invalidate = (): void => {
      request++
      decoding?.removeAttribute('src')
      decoding = undefined
    }
    const settleFade = (): void => {
      if (fading) {
        fading.animation.onfinish = null
        fading.animation.cancel()
        fading.previous.remove()
        fading = undefined
      }
    }
    const rotate = async (): Promise<void> => {
      if (!isWindowVisible() || (current && current.name === selected)) {
        return
      }
      invalidate()
      const generation = request
      const isCurrent = (): boolean => !stopped && generation === request && isWindowVisible()
      try {
        const locked = selected ? await nextPainting(undefined, selected) : null
        if (!isCurrent()) {
          return
        }
        const next = locked ?? (await nextPainting(current?.name))
        if (!isCurrent()) {
          return
        }
        if (!next) {
          lastRotation = Date.now()
          return
        }
        const image = new Image()
        image.alt = ''
        image.src = next.src
        decoding = image
        try {
          await image.decode()
        } finally {
          if (decoding === image) {
            decoding = undefined
          }
        }
        if (!isCurrent()) {
          return
        }
        settleFade()
        const previous = current?.image
        layer.append(image)
        current = { name: next.name, image }
        lastRotation = Date.now()
        if (previous && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          const animation = image.animate([{ opacity: 0 }, { opacity: 1 }], FADE_MS)
          fading = { animation, previous }
          animation.onfinish = settleFade
        } else {
          previous?.remove()
        }
      } catch (error) {
        if (isCurrent()) {
          console.warn('[painted background] Unable to load image', error)
        }
      }
    }

    const refresh = (event: Event): void => {
      if (current && event instanceof CustomEvent && event.detail === current.name) {
        invalidate()
        settleFade()
        layer.replaceChildren()
        current = undefined
      }
      if (!current || (selected && current.name !== selected)) {
        void rotate()
      }
    }
    windowPaintingChanges.addEventListener('change', refresh)
    const stop = installWindowVisibilityInterval({
      intervalMs: ROTATION_MS,
      run: () => void rotate(),
      runOnVisible: () => {
        if (
          !current ||
          (selected && current.name !== selected) ||
          Date.now() - lastRotation >= ROTATION_MS
        ) {
          void rotate()
        }
      },
      onHidden: () => {
        invalidate()
        settleFade()
      }
    })
    return () => {
      stopped = true
      invalidate()
      stop()
      settleFade()
      windowPaintingChanges.removeEventListener('change', refresh)
      layer.replaceChildren()
    }
  }, [enabled, selected])

  return <div ref={layerRef} className="ra-painted-background" aria-hidden="true" />
}
