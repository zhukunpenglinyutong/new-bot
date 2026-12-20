import { type MouseEvent, type PointerEvent, useRef, useState } from 'react'
import { useAutoDismiss } from './useAutoDismiss'

const LONG_PRESS_MS = 450
const MOVE_TOLERANCE_PX = 4

export interface LongPress {
  element: HTMLElement
  pointerId: number
  x: number
  y: number
  timeStamp: number
}

export function useLongPress(onLongPress?: (press: LongPress) => void) {
  const [press, setPress] = useState<LongPress | null>(null)
  const wasButtonHeld = useRef(false)
  useAutoDismiss(press?.timeStamp, LONG_PRESS_MS, () => {
    setPress(null)
    if (!press || !onLongPress) return
    wasButtonHeld.current = press.element instanceof HTMLButtonElement
    window.getSelection()?.removeAllRanges()
    onLongPress(press)
  })
  const cancel = () => setPress(null)

  return {
    isPressing: press !== null,
    handlers: {
      onPointerDown(event: PointerEvent<HTMLElement>) {
        wasButtonHeld.current = false
        // React bubbles events out of portals, so a press in a dialog opened from inside the element would count
        const isElsewhere = !(event.target instanceof Node) || !event.currentTarget.contains(event.target)
        const control = event.target instanceof Element && event.target.closest('a, button')
        if (!onLongPress || event.button !== 0 || isElsewhere || (control && control !== event.currentTarget)) return
        setPress({
          element: event.currentTarget,
          pointerId: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          timeStamp: event.timeStamp,
        })
      },
      onPointerMove(event: PointerEvent) {
        if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > MOVE_TOLERANCE_PX) cancel()
      },
      onPointerUp: cancel,
      onPointerLeave: cancel,
      onPointerCancel: cancel,
      onBlur: cancel,
      onContextMenuCapture: cancel,
      onClickCapture(event: MouseEvent) {
        if (wasButtonHeld.current && event.detail > 0) event.stopPropagation()
      },
    },
  }
}
