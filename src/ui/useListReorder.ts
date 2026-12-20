import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type { LongPress } from './useLongPress'

const EDGE_PX = 40
const HANDLE_INSET_PX = 8
const MAX_SCROLL_PX_PER_SECOND = 650

interface Drag extends LongPress {
  id: string
}

interface Insertion {
  id: string
  side: 'before' | 'after'
}

export function useListReorder(onMove: (id: string, offset: number) => void) {
  const list = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [insertion, setInsertion] = useState<Insertion | null>(null)
  const finish = useEffectEvent((offset: number) => {
    if (drag && offset) onMove(drag.id, offset)
    setDrag(null)
    setInsertion(null)
  })

  useLayoutEffect(() => {
    const container = list.current
    if (!drag || !container) return
    return trackDrag(container, drag, setInsertion, finish)
  }, [drag])

  return {
    list,
    draggingId: drag?.id,
    insertion,
    start(press: LongPress) {
      const id = press.element.closest<HTMLElement>('[data-reorder-id]')?.dataset.reorderId
      if (!id) return
      press.element.setPointerCapture?.(press.pointerId)
      setDrag({ ...press, id })
    },
  }
}

function trackDrag(
  list: HTMLElement,
  drag: Drag,
  onInsert: (insertion: Insertion | null) => void,
  finish: (offset: number) => void,
) {
  const { element, pointerId } = drag
  const items = Array.from(list.querySelectorAll<HTMLElement>('[data-reorder-id]'))
  const from = items.findIndex((item) => item.dataset.reorderId === drag.id)
  const handle = element.getBoundingClientRect()
  const startTop = list.scrollTop
  let pointerY = drag.y
  let destination = from
  let isDropped = false
  const controller = new AbortController()
  const { signal } = controller

  const track = () => {
    const bounds = list.getBoundingClientRect()
    const top = Math.max(
      bounds.top + HANDLE_INSET_PX,
      Math.min(handle.top + pointerY - drag.y, bounds.bottom - handle.height - HANDLE_INSET_PX),
    )
    const to = destinationAt(items, from, pointerY)
    if (to !== destination) {
      destination = to
      const id = items[to].dataset.reorderId
      onInsert(to !== from && id ? { id, side: to < from ? 'before' : 'after' } : null)
    }
    // A translated handle past the viewport would keep extending the scrollable area as the list scrolls.
    element.style.transform = `translateY(${top - handle.top + list.scrollTop - startTop}px)`
  }
  const scroll = edgeScroll(list, items[items.length - 1], () => pointerY, signal)
  const move = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return
    pointerY = event.clientY
    track()
    scroll()
  }
  const drop = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return
    isDropped = true
    controller.abort()
    finish(destinationAt(items, from, event.clientY) - from)
  }
  const cancel = () => finish(0)
  const escape = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !event.isComposing) cancel()
  }
  element.addEventListener('pointermove', move, { signal })
  element.addEventListener('pointerup', drop, { signal })
  element.addEventListener('pointercancel', cancel, { signal })
  element.addEventListener('lostpointercapture', cancel, { signal })
  list.addEventListener('scroll', track, { signal })
  window.addEventListener('keydown', escape, { signal })
  window.addEventListener('blur', cancel, { signal })
  return () => {
    controller.abort()
    element.style.removeProperty('transform')
    if (element.hasPointerCapture?.(pointerId)) element.releasePointerCapture(pointerId)
    if (isDropped) element.scrollIntoView({ block: 'nearest' })
    else list.scrollTop = startTop
  }
}

function destinationAt(items: HTMLElement[], from: number, y: number) {
  let to = 0
  for (const [index, item] of items.entries()) {
    if (index === from) continue
    const { top, height } = item.getBoundingClientRect()
    if (y < top + height / 2) break
    to++
  }
  return to
}

function edgeScroll(list: HTMLElement, lastItem: HTMLElement, pointerY: () => number, signal: AbortSignal) {
  let frame = 0
  let lastTime = 0
  const scroll = (time: number) => {
    const { top, bottom, height } = list.getBoundingClientRect()
    const edge = Math.min(EDGE_PX, height / 2)
    const depth = Math.max(0, pointerY() - bottom + edge) - Math.max(0, top + edge - pointerY())
    const speed = Math.max(-1, Math.min(1, depth / EDGE_PX)) * MAX_SCROLL_PX_PER_SECOND
    const before = list.scrollTop
    const remaining = Math.max(0, lastItem.getBoundingClientRect().bottom - bottom + edge)
    const step = speed * (lastTime ? (time - lastTime) / 1000 : 1 / 60)
    list.scrollTop = Math.max(0, before + Math.min(remaining, step))
    lastTime = time
    frame = list.scrollTop !== before ? requestAnimationFrame(scroll) : 0
  }
  signal.addEventListener('abort', () => cancelAnimationFrame(frame))
  return () => {
    if (frame) return
    lastTime = 0
    frame = requestAnimationFrame(scroll)
  }
}
