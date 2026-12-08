import { useRef, useState } from 'react'
import { Excalidraw, serializeAsJSON } from '@excalidraw/excalidraw'
import type { ExcalidrawInitialDataState } from '@excalidraw/excalidraw/types'
import '@excalidraw/excalidraw/index.css'
import { Button } from '@/components/ui/button'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'

function readScene(content: string): ExcalidrawInitialDataState | null {
  if (!content.trim()) {
    return {}
  }
  try {
    const scene = JSON.parse(content)
    return scene?.type === 'excalidraw' && Array.isArray(scene.elements) ? scene : null
  } catch {
    return null
  }
}

export default function ExcalidrawEditor({
  content,
  readOnly,
  dirty,
  onChange,
  onSave
}: {
  content: string
  readOnly: boolean
  dirty: boolean
  onChange: (content: string) => void
  onSave: (content: string) => Promise<boolean>
}): React.JSX.Element {
  const [initialData] = useState(() => readScene(content))
  const latest = useRef<string | null>(null)

  if (!initialData) {
    return (
      <div className="p-4 text-sm text-muted-foreground">
        This file is not a valid Excalidraw drawing.
      </div>
    )
  }

  return (
    <div className="ra-excalidraw dark relative h-full min-h-0 w-full bg-[var(--ra-window)]">
      <Excalidraw
        theme="dark"
        initialData={{ ...initialData, scrollToContent: true }}
        viewModeEnabled={readOnly}
        validateEmbeddable={false}
        onLinkOpen={(element, event) => {
          if (element.link?.startsWith('#')) {
            return
          }
          event.preventDefault()
          if (element.link && /^https?:\/\//i.test(element.link)) {
            openAppHttpLink(element.link)
          }
        }}
        UIOptions={{
          canvasActions: { loadScene: false, saveToActiveFile: false, toggleTheme: false }
        }}
        onChange={(elements, appState, files) => {
          if (appState.isLoading || readOnly) {
            return
          }
          const next = serializeAsJSON(elements, appState, files, 'local')
          const previous = latest.current
          latest.current = next
          if (previous !== null && previous !== next) {
            onChange(next)
          }
        }}
      />
      {!readOnly && dirty ? (
        <Button
          variant="secondary"
          size="sm"
          className="absolute bottom-3 right-3 z-10"
          onClick={() => void onSave(latest.current ?? content)}
        >
          Save diagram
        </Button>
      ) : null}
    </div>
  )
}
