// RA: a project viewer owns only visible emulators. No desktop hydration, spawning or session writes.
import { useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { FitAddon } from '@xterm/addon-fit'
import type { ProjectViewer } from '../../preload/api-types'
import type { ProjectView } from '../../shared/project-window'
import type { TerminalPaneLayoutNode } from '../../shared/workspace-layout/terminal-tab-types'
import { TerminalKittyKeyboardModeTracker } from '../../shared/terminal/protocol/input-modes/terminal-kitty-keyboard-mode-tracker'
import { openStandaloneTerminal } from './components/standalone-terminal/open-standalone-terminal'
import { buildPreviewTerminalOptions } from './components/standalone-terminal/preview-terminal-options'
import './assets/main.css'

const viewer = (window as unknown as { viewer: ProjectViewer }).viewer
const { preview } = viewer
const fail = () => viewer.close()
window.addEventListener('error', fail)
window.addEventListener('unhandledrejection', fail)
const root = createRoot(document.getElementById('root')!, { onUncaughtError: fail })
let view: ProjectView
let selectPane: ((id: string) => void) | undefined
viewer.onFocus((id) => selectPane?.(id))
viewer.onView((next) => {
  view = next
  document.documentElement.classList.toggle('dark', view.dark)
  document.title = view.name
  root.render(<Project project={view} />)
})

function Pane({
  id,
  focused,
  select
}: {
  id: string
  focused: boolean
  select: (id: string) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const focus = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    const container = ref.current!
    let disposed = false
    let syncing = false
    let again = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const windows = navigator.userAgent.includes('Windows')
    const input = windows
      ? ({
          hostPlatform: 'win32',
          localWindowsConpty: true,
          kittyKeyboardAdvertised: false,
          ctrlEnterCsiU: false,
          windowsShiftEnterEncoding: 'alt-enter'
        } as const)
      : null
    const modes = new TerminalKittyKeyboardModeTracker({ kittyKeyboard: !windows })
    const pane = openStandaloneTerminal({
      container,
      sessionKey: id,
      kittyKeyboardModes: modes,
      answersQueries: false,
      // RA: keep workspace settings private and apply the desktop's resolved xterm values.
      options: {
        ...buildPreviewTerminalOptions({
          settings: null,
          theme: view.appearance.theme,
          themeMode: view.dark ? 'dark' : 'light',
          terminalInput: input,
          cols: 80,
          rows: 24,
          scrollback: 1000,
          macOptionIsMeta: false
        }),
        allowTransparency: true,
        fontFamily: view.appearance.fontFamily,
        fontSize: view.appearance.fontSize,
        minimumContrastRatio: view.appearance.minimumContrastRatio
      },
      getKeybindings: () => view.keybindings,
      getSettings: () => null,
      getMacOptionAsAlt: () => 'false',
      getTerminalInput: () => input,
      linkHandlers: { activate: () => {} },
      requestClose: fail,
      sendInput: async (data) => {
        if (disposed || !document.hasFocus() || !container.contains(document.activeElement)) {
          return false
        }
        return preview.input(id, data).catch(() => false)
      }
    })
    if (!pane) {
      fail()
      return
    }
    const { terminal } = pane
    const fit = new FitAddon()
    terminal.loadAddon(fit)
    focus.current = () => {
      viewer.active(id)
      terminal.focus()
    }
    const write = (data: string, live: boolean, bytes?: number) => {
      pane.write(data, {
        live,
        onDone: () => {
          if (!disposed && bytes) {
            void preview.ack(id, bytes).catch(() => undefined)
          }
        }
      })
    }
    async function connect() {
      if (syncing) {
        again = true
        return
      }
      syncing = true
      for (let attempts = 0; !disposed && attempts < 4; attempts++) {
        again = false
        const result = await preview.connect(id, { scrollbackRows: 1000 }).catch(() => null)
        if (disposed) {
          return
        }
        if (!result || result.resyncRequired || again || !result.snapshot) {
          continue
        }
        const snap = result.snapshot
        terminal.reset()
        terminal.resize(snap.cols, snap.rows)
        modes.resetForSnapshot()
        write((snap.scrollbackAnsi ?? '') + snap.data + (snap.pendingEscapeTailAnsi ?? ''), false)
        if (snap.kittyKeyboardFlags !== undefined) {
          modes.restoreSnapshotFlags(snap.kittyKeyboardFlags)
        }
        for (const chunk of result.replay) {
          write(chunk.data, chunk.mode === 'live')
        }
        syncing = false
        // RA: one live snapshot can show the viewer while another split is ending.
        viewer.ready()
        return
      }
      syncing = false
    }
    const unsubscribe = preview.onData((payload) => {
      if (payload.ptyId !== id || disposed) {
        return
      }
      if (payload.type === 'resync') {
        void connect()
        return
      }
      write(payload.data, true, payload.bytes)
    })
    let lastGrid = ''
    const resize = async () => {
      const size = fit.proposeDimensions()
      if (!size || disposed) {
        return
      }
      const grid = `${size.cols}x${size.rows}`
      if (lastGrid === grid) {
        return
      }
      lastGrid = grid
      const applied = await preview.fit(id, size.cols, size.rows).catch(() => null)
      if (!disposed && grid === lastGrid && !applied) {
        lastGrid = ''
      }
    }
    const observer = new ResizeObserver(() => {
      clearTimeout(timer)
      timer = setTimeout(() => void resize(), 100)
    })
    void resize().then(() => {
      if (!disposed) {
        observer.observe(container)
        void connect()
      }
    })
    return () => {
      disposed = true
      clearTimeout(timer)
      observer.disconnect()
      unsubscribe()
      void preview.unsubscribe(id).catch(() => undefined)
      pane.dispose()
    }
  }, [id])
  useLayoutEffect(() => {
    if (focused) {
      focus.current?.()
    }
  }, [focused, id])
  return (
    <div
      ref={ref}
      className="h-full w-full overflow-hidden p-1 focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring"
      onFocus={() => select(id)}
      onPointerDown={() => select(id)}
    />
  )
}

function Project({ project }: { project: ProjectView }) {
  const [selected, setSelected] = useState(project.selected)
  const [active, setActive] = useState<string | null>(null)
  const tab = project.tabs.find((t) => t.id === selected) ?? project.tabs[0]!
  const focus =
    active && Object.values(tab.ptys).includes(active)
      ? active
      : (tab.ptys[tab.activeLeafId ?? ''] ?? Object.values(tab.ptys)[0])
  useLayoutEffect(() => {
    selectPane = (id) => {
      const target = project.tabs.find((t) => Object.values(t.ptys).includes(id))
      if (target) {
        setSelected(target.id)
        setActive(id)
      }
    }
    return () => {
      selectPane = undefined
    }
  }, [project])
  function render(node: TerminalPaneLayoutNode): React.JSX.Element {
    if (node.type === 'leaf') {
      const id = tab.ptys[node.leafId]!
      return <Pane key={id} id={id} focused={id === focus} select={setActive} />
    }
    const vertical = node.direction === 'vertical'
    const percent = `${(node.ratio ?? 0.5) * 100}%`
    return (
      <div className={`flex h-full w-full ${vertical ? 'flex-row' : 'flex-col'}`}>
        <div
          className={`min-w-0 min-h-0 ${vertical ? 'border-r' : 'border-b'}`}
          style={{ flexBasis: percent }}
        >
          {render(node.first)}
        </div>
        <div className="min-h-0 min-w-0 flex-1">{render(node.second)}</div>
      </div>
    )
  }
  return (
    <main className="flex h-screen flex-col bg-background text-foreground">
      <nav className="flex shrink-0 overflow-x-auto border-b bg-muted">
        {project.tabs.map((t) => (
          <button
            key={t.id}
            aria-pressed={tab === t}
            className="max-w-64 shrink-0 truncate px-3 py-2 text-xs text-muted-foreground hover:bg-accent aria-pressed:bg-background aria-pressed:text-foreground"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setSelected(t.id)
              setActive(null)
            }}
          >
            {t.title}
          </button>
        ))}
      </nav>
      <div key={JSON.stringify([tab.id, project.appearance])} className="min-h-0 flex-1">
        {render(tab.root)}
      </div>
    </main>
  )
}
