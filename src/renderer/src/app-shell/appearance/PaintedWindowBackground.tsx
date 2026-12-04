import { useEffect, useRef } from 'react'
import { useAppStore } from '@/store'
import './painted-window-background.css'

const ROTATION_MS = 60 * 60 * 1000
const FADE_MS = 1000

export function PaintedWindowBackground(): React.JSX.Element {
  const enabled = useAppStore((state) => state.settings?.paintedBackground === true)
  const layerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const nextPainting = window.api?.ui?.nextWindowPainting
    const layer = layerRef.current
    if (!enabled || !nextPainting || !layer) {
      return undefined
    }
    let stopped = false
    let loading = false
    let current: { name: string; image: HTMLImageElement } | undefined
    const rotate = async (): Promise<void> => {
      if (loading) {
        return
      }
      loading = true
      try {
        const next = await nextPainting(current?.name)
        if (!next || stopped) {
          return
        }
        const image = new Image()
        image.alt = ''
        image.src = next.src
        await image.decode()
        if (stopped) {
          return
        }
        const previous = current?.image
        layer.append(image)
        current = { name: next.name, image }
        if (previous) {
          const fade = image.animate([{ opacity: 0 }, { opacity: 1 }], FADE_MS)
          fade.onfinish = () => previous.remove()
        }
      } catch (error) {
        console.warn('[painted background] Unable to load image', error)
      } finally {
        loading = false
      }
    }

    void rotate()
    const interval = window.setInterval(() => void rotate(), ROTATION_MS)
    return () => {
      stopped = true
      window.clearInterval(interval)
      layer.replaceChildren()
    }
  }, [enabled])

  return <div ref={layerRef} className="ra-painted-background" aria-hidden="true" />
}
