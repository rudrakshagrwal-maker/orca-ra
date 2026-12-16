import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  installMonacoTsWorkerIdleStop,
  type MonacoTsWorkerHost
} from './monaco-ts-worker-idle-stop'

describe('installMonacoTsWorkerIdleStop', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('stops the TypeScript worker when models detach into parked state and cancels on reattach', () => {
    vi.useFakeTimers()
    let attached = true
    const attachedListeners = new Set<() => void>()
    const createListeners = new Set<
      (model: ReturnType<MonacoTsWorkerHost<object>['editor']['getModels']>[number]) => void
    >()
    const setTsOptions = vi.fn()
    const setJsOptions = vi.fn()
    const model = {
      getLanguageId: () => 'typescript',
      isAttachedToEditor: () => attached,
      onDidChangeAttached: (listener: () => void) => {
        attachedListeners.add(listener)
        return { dispose: () => attachedListeners.delete(listener) }
      }
    }
    const host: MonacoTsWorkerHost<{ jsx: number }> = {
      editor: {
        getModels: () => [model],
        onDidCreateModel: (listener) => {
          createListeners.add(listener)
          return { dispose: () => createListeners.delete(listener) }
        },
        onWillDisposeModel: () => ({ dispose: () => {} }),
        onDidChangeModelLanguage: () => ({ dispose: () => {} })
      },
      typescript: {
        typescriptDefaults: {
          getCompilerOptions: () => ({ jsx: 1 }),
          setCompilerOptions: setTsOptions
        },
        javascriptDefaults: {
          getCompilerOptions: () => ({ jsx: 1 }),
          setCompilerOptions: setJsOptions
        }
      }
    }

    const uninstall = installMonacoTsWorkerIdleStop(host, 1_000)
    try {
      attached = false
      for (const notify of attachedListeners) {
        notify()
      }
      vi.advanceTimersByTime(500)
      attached = true
      for (const notify of attachedListeners) {
        notify()
      }
      vi.advanceTimersByTime(1_000)
      expect(setTsOptions).not.toHaveBeenCalled()

      attached = false
      for (const notify of attachedListeners) {
        notify()
      }
      vi.advanceTimersByTime(1_000)
      expect(setTsOptions).toHaveBeenCalledExactlyOnceWith({ jsx: 1 })
      expect(setJsOptions).not.toHaveBeenCalled()
    } finally {
      uninstall()
    }
  })
})
