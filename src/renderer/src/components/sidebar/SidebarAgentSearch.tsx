import { useLayoutEffect, type RefObject } from 'react'
import { Search } from 'lucide-react'

export function SidebarAgentSearch({
  inputRef,
  query,
  onChange,
  onClose
}: {
  inputRef: RefObject<HTMLInputElement | null>
  query: string
  onChange: (query: string) => void
  onClose: () => void
}): React.JSX.Element {
  useLayoutEffect(() => {
    inputRef.current?.focus()
  }, [inputRef])

  return (
    <label className="ra-side-search">
      <Search size={13} aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        autoComplete="off"
        aria-label="Search agents"
        placeholder="Search agents"
        value={query}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            onClose()
          }
        }}
      />
    </label>
  )
}
