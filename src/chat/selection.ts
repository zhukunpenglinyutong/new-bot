import type { Message } from './chatMessages'

/** The messages picked while the chat is in selection mode, by seq; null while it is not. */
export interface Selection {
  seqs: ReadonlySet<number> // may hold seqs of entries that are not shown, so read it through the messages
  anchor: number // a Shift-press picks from here: the row last pressed without Shift
  stroke: Stroke // the last press: rows the pointer is dragged over while it is held take its side
}

interface Stroke {
  from: number
  isAdding: boolean
  before: ReadonlySet<number> // what was picked when the press started
}

export type SelectionEvent =
  | { kind: 'start'; seq: number } // a long press on a message, or 多选 in its menu
  | { kind: 'press'; seq: number; isRange: boolean }
  | { kind: 'drag'; seq: number } // the pointer, still pressed, came onto this row
  | { kind: 'all' } // every message that can be picked: all of them, or none once they all are
  | { kind: 'end' }

type Rows = readonly Pick<SelectableMessage, 'seq'>[]

export function selectionOf(selection: Selection | null, event: SelectionEvent, selectable: Rows): Selection | null {
  switch (event.kind) {
    case 'start':
      return {
        seqs: new Set([event.seq]),
        anchor: event.seq,
        stroke: { from: event.seq, isAdding: true, before: new Set() },
      }
    case 'end':
      return null
    case 'press': {
      if (!selection) return null
      const before = selection.seqs
      const from = event.isRange ? selection.anchor : event.seq
      const isAdding = event.isRange || !before.has(event.seq)
      return stroke({ from, isAdding, before }, event.seq, event.isRange ? selectable : [event])
    }
    case 'drag':
      return selection && stroke(selection.stroke, event.seq, selectable)
    case 'all': {
      if (!selection) return null
      const isAll = selectable.every(({ seq }) => selection.seqs.has(seq))
      return { ...selection, seqs: new Set(isAll ? [] : selectable.map(({ seq }) => seq)) }
    }
    default:
      return event satisfies never
  }
}

function stroke(next: Stroke, to: number, selectable: Rows): Selection {
  const low = Math.min(next.from, to)
  const high = Math.max(next.from, to)
  const seqs = new Set(next.before)
  for (const { seq } of selectable) {
    if (seq < low || seq > high) continue
    if (next.isAdding) seqs.add(seq)
    else seqs.delete(seq)
  }
  return { anchor: next.from, seqs, stroke: next }
}

/** A message of the transcript that can be picked, deleted and shared. */
export interface SelectableMessage {
  kind: 'user' | 'bot'
  text: string
  seq: number
  at: number
  attachments?: string[] // library paths
}

export function selectableMessages(messages: Message[]): SelectableMessage[] {
  return messages.flatMap((message): SelectableMessage[] => {
    switch (message.kind) {
      case 'user': {
        const { text, seq, at, attachments } = message
        return [{ kind: 'user', text, seq, at, ...(attachments ? { attachments } : {}) }]
      }
      case 'bot':
        return message.seq === undefined || message.at === undefined
          ? []
          : [{ kind: 'bot', text: message.text, seq: message.seq, at: message.at }]
      case 'unchanged':
        return selectableMessages(message.items)
      case 'streaming':
      case 'queued':
      case 'note':
      case 'task-result':
      case 'from-bot':
      case 'ask':
      case 'task':
        return []
      default:
        return message satisfies never
    }
  })
}
