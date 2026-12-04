import { SHOW_SESSION_SEARCH, SHOW_SIDEBAR_FILES } from '@/app-shell/fork-surface-visibility'
import { Suspense, type ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useAppStore } from '@/store'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { SidebarFilesSection } from './SidebarFilesSection'

const SessionSearchPanel = lazyWithRetry(() => import('../session-search/SessionSearchPanel'))

export function SidebarViews({ children }: { children: ReactNode }): React.JSX.Element {
  const view = useAppStore((s) =>
    (SHOW_SESSION_SEARCH && s.sidebarView === 'search') ||
    (SHOW_SIDEBAR_FILES && s.sidebarView === 'files')
      ? s.sidebarView
      : 'projects'
  )
  const setView = useAppStore((s) => s.setSidebarView)
  const alternate = view === 'search' || view === 'files'
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {alternate ? (
        <button type="button" className="ra-row" onClick={() => setView('projects')}>
          <ArrowLeft className="ra-icon" />
          Projects
        </button>
      ) : null}
      {view === 'files' ? (
        <SidebarFilesSection />
      ) : view === 'search' ? (
        <Suspense fallback={null}>
          <SessionSearchPanel />
        </Suspense>
      ) : (
        children
      )}
    </div>
  )
}
