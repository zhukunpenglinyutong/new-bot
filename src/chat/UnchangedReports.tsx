import { type ReactNode, useState } from 'react'
import { strings } from '../../shared/strings'
import { Icon } from '../ui/Icon'
import type { Message } from './chatMessages'

interface Props {
  group: Extract<Message, { kind: 'unchanged' }>
  focusNonce?: number
  isSelecting: boolean
  onRead: () => void
  children: ReactNode
}

export function UnchangedReports({ group, focusNonce, isSelecting, onRead, children }: Props) {
  const [isOpen, setIsOpen] = useState(false)
  const [closedAt, setClosedAt] = useState<number>()
  const expanded = isSelecting || isOpen || (focusNonce !== undefined && closedAt !== focusNonce)
  return (
    <div className="mt-4 flex flex-col items-start gap-3 first:mt-0">
      <button
        type="button"
        aria-expanded={expanded}
        disabled={isSelecting}
        onClick={() => {
          onRead()
          setClosedAt(focusNonce)
          setIsOpen(!expanded)
        }}
        className="group flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl bg-surface px-3 py-2 text-left text-sm text-soft shadow-card"
      >
        <Icon name="layers" size={16} />
        <span className="wrap-anywhere">{group.title}</span>
        <time className="tabular-nums">{group.time}</time>
        <span className="flex items-center gap-1.5 font-medium text-ink">
          {strings().chat.messages.unchanged(group.count)}
          <span className="text-soft transition-transform duration-150 group-aria-expanded:rotate-90">
            <Icon name="chevron" size={14} />
          </span>
        </span>
      </button>
      {expanded && <div className="ml-4 flex flex-col gap-1.5 self-stretch border-l border-line pl-3">{children}</div>}
    </div>
  )
}
