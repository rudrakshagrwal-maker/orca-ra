import type { Ref } from 'react'
import { Search } from 'lucide-react'

export function SidebarAgentSearch({
  inputRef,
  query,
  onChange,
  onClose
}: {
  inputRef: Ref<HTMLInputElement>
  query: string
  onChange: (query: string) => void
  onClose: () => void
}): React.JSX.Element {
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
