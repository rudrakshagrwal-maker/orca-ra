import { Ellipsis } from 'lucide-react'
import { EditorFileTabCloseButton } from './EditorFileTabCloseButton'

export function TerminalTabActions({
  active,
  closeLabel,
  onClose
}: {
  active: boolean
  closeLabel: string
  onClose: () => void
}): React.JSX.Element {
  return (
    <>
      <button
        type="button"
        className="ra-tab-actions-button"
        aria-label="Tab actions"
        aria-haspopup="menu"
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation()
          const { left, bottom } = event.currentTarget.getBoundingClientRect()
          event.currentTarget.dispatchEvent(
            new MouseEvent('contextmenu', {
              bubbles: true,
              cancelable: true,
              clientX: left,
              clientY: bottom
            })
          )
        }}
      >
        <Ellipsis size={15} />
      </button>
      <EditorFileTabCloseButton
        showsSelectionChrome={active}
        className="relative z-10 shrink-0"
        label={closeLabel}
        onClose={onClose}
      />
    </>
  )
}
