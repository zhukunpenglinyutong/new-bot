import { z } from 'zod'
import type { Entry } from '../../shared/bridge'
import { askOf } from '../../shared/decisions'
import { FlowSaved } from '../../shared/flow'
import { taskCardOf } from '../../shared/taskCard'
import type { Trace } from '../../shared/debug'
import type { Asleep } from '../asleep'
import { fieldOf } from './changes'
import { pointsOf, trustOf } from '../../shared/trust'

/** Something the island shows for a moment and then drops: news the open chat does not show by itself. */
export type Notice =
  // a task the open bot started has ended; points: what it earned; fallbackFrom: its model, which the main one stood in for
  | { kind: 'task'; id: number; title: string; isDone: boolean; points: number; fallbackFrom?: string }
  | { kind: 'reply'; id: number; botId: string; text: string } // another bot replied
  | { kind: 'level-up'; id: number; botId: string; from: number; level: number } // from: one entry can jump several levels
  | { kind: 'learned'; id: number; botId: string; flowId: string; name: string; isNew: boolean; points: number } // the open bot saved a flow; botId: the chat may change before it shows
  | { kind: 'skill-learned'; id: number; botId: string; names: string[] } // the user installed skills from the open chat's card; botId: whose they are
  | { kind: 'ask'; id: number; botId: string; seq: number } // the open bot put a card or a question to the user: the island opens on it for a moment; botId: the chat may change before it shows
  | { kind: 'woke'; id: number; botId: string; asleep: Asleep; at: number } // something new reached the open bot's chat while it slept
  // debug mode only, about the open bot's chat
  | { kind: 'remembered'; id: number; text: string }
  | { kind: 'compacted'; id: number; folded: number }
  | { kind: 'out-of-steps'; id: number; maxSteps: number }

export interface Notices {
  queue: Notice[] // the first one is on the island
  nextId: number
}

export type NoticeEvent =
  // before: that bot's entries until now; asleep: how it was until this one
  | {
      kind: 'entry'
      botId: string
      activeId: string
      entry: Entry
      before: Entry[]
      isDebug: boolean
      asleep: Asleep | null
    }
  | { kind: 'trace'; botId: string; activeId: string; trace: Trace; before: Trace | undefined } // sent in debug mode only
  | { kind: 'seen'; botId: string } // that bot's chat is open now
  | { kind: 'dismiss'; id: number }

export const NO_NOTICES: Notices = { queue: [], nextId: 1 }

export function islandNotices(state: Notices, event: NoticeEvent): Notices {
  switch (event.kind) {
    case 'entry':
      return noticesFor(event).reduce(enqueue, state)
    case 'trace':
      return traceNotices(event).reduce(enqueue, state)
    case 'seen':
      return {
        ...state,
        queue: state.queue.filter((notice) => notice.kind !== 'reply' || notice.botId !== event.botId),
      }
    case 'dismiss':
      return { ...state, queue: state.queue.filter((notice) => notice.id !== event.id) }
    default:
      return event satisfies never
  }
}

// a save_flow record: its output is FlowSaved, unless the save failed
const SavedFlow = z.object({ input: z.object({ name: z.string() }), output: FlowSaved })

type NewNotice = Notice extends infer Each ? (Each extends Notice ? Omit<Each, 'id'> : never) : never

function noticesFor(event: Extract<NoticeEvent, { kind: 'entry' }>): NewNotice[] {
  const { botId, activeId, entry, before, isDebug, asleep } = event
  if (before.some((known) => known.seq === entry.seq)) return []
  if (botId !== activeId) {
    if (entry.kind !== 'bot' || isTaskStartReply(before)) return []
    return [{ kind: 'reply', botId, text: entry.text }]
  }
  const points = pointsOf(entry, before)
  const woke: NewNotice[] = asleep ? [{ kind: 'woke', botId, asleep, at: entry.at }] : []
  const news = [...woke, ...newsOf(entry, botId, isDebug, points)]
  if (!points) return news
  const from = trustOf(before).level
  const level = trustOf([...before, entry]).level
  return level > from ? [...news, { kind: 'level-up', botId, from, level }] : news
}

function isTaskStartReply(before: Entry[]): boolean {
  let hasStartedTask = false
  for (let index = before.length - 1; index >= 0; index--) {
    const entry = before[index]
    if (entry.kind === 'task-result') return false
    if (entry.kind !== 'tool') break
    if (askOf(entry)) return false
    const card = taskCardOf(entry)
    if (!card) continue
    if (card.name !== 'start_task') return false
    hasStartedTask = true
  }
  return hasStartedTask
}

function newsOf(entry: Entry, botId: string, isDebug: boolean, points: number): NewNotice[] {
  if (entry.kind === 'task-result')
    return [
      { kind: 'task', title: entry.title, isDone: entry.status === 'done', points, fallbackFrom: entry.fallbackFrom },
    ]
  if (entry.kind === 'skill-answer')
    return entry.names.length ? [{ kind: 'skill-learned', botId: entry.botId, names: entry.names }] : []
  if (entry.kind !== 'tool') return []
  if (askOf(entry)) return [{ kind: 'ask', botId, seq: entry.seq }]
  if (entry.name === 'save_flow') {
    const saved = SavedFlow.safeParse(entry)
    if (!saved.success) return [] // the save failed: its output is the error
    const { input, output } = saved.data
    return [{ kind: 'learned', botId, flowId: output.saved, name: input.name, isNew: output.isNew, points }]
  }
  const isSaved = entry.name === 'remember' && fieldOf(entry.output, 'saved') !== undefined
  const text = isSaved && isDebug ? fieldOf(entry.input, 'text') : undefined
  return text ? [{ kind: 'remembered', text }] : []
}

function traceNotices({ botId, activeId, trace, before }: Extract<NoticeEvent, { kind: 'trace' }>): NewNotice[] {
  if (botId !== activeId || trace.id !== botId) return [] // tasks already announce how they end
  const isNew = before?.startedAt !== trace.startedAt
  const hasJustEnded = trace.endedAt !== null && (isNew || before?.endedAt === null)
  const folded = isNew ? (trace.compaction?.folded ?? 0) : 0
  return [
    ...(folded ? [{ kind: 'compacted' as const, folded }] : []),
    ...(hasJustEnded && trace.finishReason === 'tool-calls'
      ? [{ kind: 'out-of-steps' as const, maxSteps: trace.maxSteps }]
      : []),
  ]
}

function enqueue(state: Notices, news: NewNotice): Notices {
  const queue = state.queue.filter((notice) => !isSameNews(notice, news))
  return { queue: [...queue, { ...news, id: state.nextId }], nextId: state.nextId + 1 }
}

function isSameNews(notice: Notice, news: NewNotice): boolean {
  if (notice.kind === 'reply' && news.kind === 'reply') return notice.botId === news.botId
  if (notice.kind === 'woke' && news.kind === 'woke') return notice.botId === news.botId // a turn lands several entries before the bot is known awake
  if (notice.kind === 'compacted' && news.kind === 'compacted') return true // one run can be reported twice before the first report is seen
  if (notice.kind === 'level-up' && news.kind === 'level-up')
    return notice.botId === news.botId && notice.level === news.level
  return false
}
