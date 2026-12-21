import { motion, type PanInfo, PresenceContext, useDragControls } from 'motion/react'
import { createContext, type KeyboardEvent, type ReactNode, useContext, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { EASE_SHARP } from './motion'
import { strings } from '../../shared/strings'

interface Props {
  labelledBy: string // id of the element holding the title
  onClose: () => void
  className: string // size, background and corners; the rest is the same for every dialog
  sheet?: 'front' | 'behind' // a phone's sheet: rises from the bottom edge and goes when dragged down by its handle; behind: another sheet is open over it
  onKeyDown?: (event: KeyboardEvent<HTMLDialogElement>) => void // a click on plain content focuses the dialog itself, so keys land here
  children: ReactNode
}

const ZOOM = {
  initial: { opacity: 0, scale: 0.96 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, scale: 0.96 },
  transition: { duration: 0.2, ease: EASE_SHARP },
}

const SHEET = {
  initial: { y: '100%' },
  exit: { y: '100%' },
  transition: { duration: 0.3, ease: EASE_SHARP },
}
// behind: stepped back and up a little, so its top edge shows above the sheet over it
const SHEET_AT = { front: { y: 0, scale: 1 }, behind: { y: -20, scale: 0.92 } } as const
const CLOSING_DRAG_PX = 100

const EnclosingPresenceId = createContext<string | null>(null)

/**
 * Native <dialog>: modal focus trap and a backdrop for free. Esc or a click on the backdrop closes it.
 * It zooms in and out (a sheet slides) while the backdrop fades, so its owner renders it straight inside an AnimatePresence.
 */
export function Dialog({ labelledBy, onClose, className, sheet, onKeyDown, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const pressedBackdrop = useRef(false)
  const dragControls = useDragControls()
  const presence = useContext(PresenceContext)
  const enclosingPresenceId = useContext(EnclosingPresenceId)

  const isNested = enclosingPresenceId !== null
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (typeof dialog.showModal !== 'function') {
      dialog.setAttribute('open', '') // jsdom has no showModal
      return
    }
    if (!isNested) return dialog.showModal()
    // children's effects run before their parent's: opened together with the dialog it sits in, it would end up under it
    queueMicrotask(() => {
      if (dialog.isConnected && !dialog.open) dialog.showModal()
    })
  }, [isNested])

  // AGENTS.md「动画」: without its own AnimatePresence the owner unmounts the dialog before it can animate out
  if (!presence || presence.id === enclosingPresenceId) throw new Error(strings().ui.dialogOutsidePresence)
  const isClosing = !presence.isPresent
  const moves = sheet
    ? {
        ...SHEET,
        animate: SHEET_AT[sheet],
        drag: 'y' as const,
        dragControls,
        dragListener: false, // only the handle starts a drag: the content scrolls
        dragConstraints: { top: 0, bottom: 0 },
        dragElastic: { top: 0, bottom: 1 },
        onDragEnd: (_event: PointerEvent, info: PanInfo) => info.offset.y > CLOSING_DRAG_PX && onClose(),
      }
    : ZOOM

  return createPortal(
    <EnclosingPresenceId value={presence.id}>
      <motion.dialog
        {...moves}
        ref={ref}
        aria-labelledby={labelledBy}
        data-closing={isClosing || undefined}
        data-sheet={sheet}
        inert={isClosing}
        onClose={onClose}
        onKeyDown={onKeyDown}
        onCancel={(event) => {
          // Esc would hide the dialog at once; the owner unmounts it instead, after the exit animation
          event.preventDefault()
          // React bubbles events through portals, so Esc in a dialog opened from another dialog would close both
          event.stopPropagation()
          onClose()
        }}
        // A drag from a child can fire click on <dialog> when released on its backdrop.
        onPointerDown={(event) => {
          pressedBackdrop.current = event.button === 0 && event.target === event.currentTarget
        }}
        onClick={(event) => {
          const startedOnBackdrop = pressedBackdrop.current
          pressedBackdrop.current = false
          if (startedOnBackdrop && event.target === event.currentTarget) onClose()
        }}
        className={`m-auto text-ink shadow-modal data-sheet:origin-top backdrop:bg-black/25 backdrop:transition-opacity backdrop:duration-200 backdrop:ease-sharp starting:backdrop:opacity-0 data-closing:backdrop:opacity-0 ${className}`}
      >
        {sheet && (
          <span
            aria-hidden
            onPointerDown={(event) => dragControls.start(event)}
            className="flex w-full shrink-0 touch-none justify-center pt-2 pb-1.5"
          >
            <span className="h-1.5 w-9 rounded-full bg-hover" />
          </span>
        )}
        {children}
      </motion.dialog>
    </EnclosingPresenceId>,
    document.body,
  )
}
