import type { Bot } from '../../shared/bot'
import type { Entry, Quote } from '../../shared/bridge'
import { type Ask, type Decision, decisionsIn } from '../../shared/decisions'
import { groupRoutineReports } from './groupRoutineReports'
import { timeLabel } from '../timeLabel'
import type { Thread } from '../harnessState'
import { strings } from '../../shared/strings'
import { taskCardOf } from '../../shared/taskCard'

// seq and at: the entry it shows, which can be replied to, deleted and shared; none for the greeting and the reply being streamed
export type Message =
  // suggestions: only while nothing follows it; fallbackFrom: the model it was set to, which the main one stood in for
  | {
      kind: 'bot'
      text: string
      seq?: number
      at?: number
      model?: string
      fallbackFrom?: string
      requestId?: string
      suggestions?: string[]
    }
  | { kind: 'user'; text: string; seq: number; at: number; quote?: Quote; attachments?: string[]; sentBy?: string } // attachments: library paths; sentBy: the mini app that sent it for the user
  | { kind: 'streaming' } // the reply being streamed: its bubble reads the text from StreamedReplies itself
  | { kind: 'queued'; text: string } // sent while the bot is busy; its next turn reads it
  | { kind: 'note'; text: string }
  | {
      kind: 'task-result'
      taskId: string
      text: string
      result: string
      resultSeq?: number // the chat entry to open for a full conclusion when result is only a preview
      time: string
      model?: string
      isRoutine?: boolean
      report?: {
        kind: 'unchanged' | 'review' | 'kept'
        title: string
        routineId: string
        replySeq: number
        at: number
        time: string
      }
      reviewSeqs?: number[]
    }
  | { kind: 'unchanged'; title: string; taskId: string; time: string; count: number; items: Message[] }
  | { kind: 'from-bot'; from: string; text: string } // a request delegated by another bot
  | {
      kind: 'task'
      botId: string
      taskId: string
      title: string
      text: string
      confirmation?: { kind: 'stop' } | { kind: 'amend'; text: string; revision: number }
    }
  // a card or a question the bot put to the user, answered on the island; outcome: the line it folds into once it
  // waits no more, null while it waits
  | { kind: 'ask'; seq: number; ask: Ask; outcome: AskOutcome | null }

/** How an ask ended: what the user picked or did, that they ignored it, or that it lapsed; isYes: it went ahead (agreed, installed, answered). */
export interface AskOutcome {
  text: string
  isYes: boolean
  canReopen?: boolean
}

/** What the chat view renders for one bot: its transcript (or a greeting), the reply being streamed, queued messages, the last error. */
export function chatMessages(
  thread: Pick<Thread, 'entries' | 'isStreaming' | 'queued' | 'taskNotice' | 'error'>,
  bot: Bot,
  bots: Bot[],
  now = Date.now(),
): Message[] {
  const transcript = groupRoutineReports(transcriptMessages(thread.entries, bot, bots, now))
  const greeting: Message = {
    kind: 'bot',
    text: strings().chat.messages.greeting(bot.name),
  }
  const streaming: Message[] = thread.isStreaming ? [{ kind: 'streaming' }] : []
  const queued: Message[] = thread.queued.length
    ? [
        ...thread.queued.map((text): Message => ({ kind: 'queued', text })),
        {
          kind: 'note',
          text: thread.taskNotice ?? strings().chat.messages.queued(bot.name),
        },
      ]
    : []
  const error: Message[] = thread.error ? [{ kind: 'note', text: strings().chat.messages.error(thread.error) }] : []
  return [...(transcript.length ? transcript : [greeting]), ...streaming, ...queued, ...error]
}

export const GAP_MS = 20 * 60_000 // a time divider appears after this much silence

/** Transcript entries → messages, with time dividers between bursts. */
function transcriptMessages(entries: Entry[], bot: Bot, bots: Bot[], now: number): Message[] {
  let last = 0
  const lastEntry = entries.at(-1)
  const asks = askMessages(entries, bot, bots, now)
  return entries.flatMap((e, index): Message[] => {
    const ask = asks.get(e.seq)
    const task = taskMessage(e, bot, bots)
    if (
      e.kind === 'skill-answer' ||
      e.kind === 'duty-answer' ||
      e.kind === 'ask-ignored' ||
      e.kind === 'file-edit' ||
      (e.kind === 'tool' && !ask && !task)
    )
      return []
    const divider: Message[] =
      e.kind !== 'task-result' && e.at - last > GAP_MS ? [{ kind: 'note', text: timeLabel(e.at, now) }] : []
    last = e.at
    switch (e.kind) {
      case 'from-bot':
        return [...divider, { kind: 'from-bot', from: bots.find((b) => b.id === e.from)?.name ?? e.from, text: e.text }]
      case 'routine':
        return [...divider, { kind: 'note', text: strings().chat.messages.routineStarted(e.name) }]
      case 'task-result': {
        const words = strings().chat.messages
        const label = e.status === 'done' ? words.taskDone(e.title) : words.taskFailed(e.title)
        const text = e.fallbackFrom ? label + words.ranOnFallback(e.fallbackFrom) : label
        // Old previews only had the model's read_history hint. Never follow refs from the text.
        const hint = /… ?\p{Ps}[^…\n]*\p{Pe}$/u.exec(e.text)
        const hasHint = hint && hint[0].includes('read_history') && hint[0].includes(`${e.taskId}#`)
        const clipped = e.status === 'done' && (e.isClipped || hasHint)
        const time = timeLabel(e.at, now)
        const reply = entries[index + 1]
        const report =
          reply?.kind === 'bot' &&
          reply.seq === e.seq + 1 &&
          !reply.fallbackFrom &&
          !reply.suggestions?.length &&
          reply.routineReport?.taskId === e.taskId &&
          e.status === 'done' &&
          !e.fallbackFrom &&
          !clipped &&
          e.isRoutine !== false
            ? reply.routineReport
            : undefined
        return [
          {
            kind: 'task-result',
            taskId: e.taskId,
            text,
            result: clipped && hasHint ? e.text.slice(0, hint.index + 1) : e.text,
            resultSeq: clipped ? e.seq : undefined,
            time,
            report: report && {
              kind: report.kind,
              routineId: report.routineId,
              title: e.title,
              replySeq: reply.seq,
              at: e.at,
              time,
            },
            model: e.model,
            isRoutine: e.isRoutine,
          },
        ]
      }
      case 'unsent':
      case 'user':
        return [
          ...divider,
          {
            kind: 'user',
            text: e.text,
            seq: e.seq,
            at: e.at,
            quote: e.quote,
            attachments: e.attachments,
            sentBy: e.miniApp?.isSentByApp ? e.miniApp.name : undefined,
          },
          ...(e.kind === 'unsent' ? [{ kind: 'note' as const, text: strings().chat.messages.unsent }] : []),
        ]
      case 'bot': {
        const suggestions = e === lastEntry ? e.suggestions : undefined
        return [
          ...divider,
          {
            kind: 'bot',
            text: e.text,
            seq: e.seq,
            at: e.at,
            model: e.model,
            fallbackFrom: e.fallbackFrom,
            requestId: e.requestId,
            suggestions,
          },
        ]
      }
      case 'tool':
        if (ask) return [...divider, ask]
        return task ? [...divider, task] : []
      default:
        return e satisfies never
    }
  })
}

function askMessages(entries: Entry[], bot: Bot, bots: Bot[], now: number) {
  const words = strings()
  const { asks, status } = decisionsIn(entries, now)
  const agreed = new Map(entries.flatMap((e) => (e.kind === 'duty-answer' ? [[e.offer, e.isAccepted]] : [])))
  const installed = new Map(entries.flatMap((e) => (e.kind === 'skill-answer' ? [[e.offer, e.names]] : [])))
  const picked = new Map(entries.flatMap((e) => (e.kind === 'user' && e.quote ? [[e.quote.seq, e.text]] : [])))
  function outcomeOf(decision: Decision): AskOutcome | null {
    const state = status(decision)
    if (state === 'pending') return null
    if (state === 'ignored') return { text: words.chat.asks.ignored, isYes: false }
    const { seq, ask } = decision
    switch (ask.kind) {
      case 'duty': {
        const isAccepted = agreed.get(ask.offer.offer)
        if (isAccepted === undefined) return { text: words.bot.duty.offer.void, isYes: false }
        if (!isAccepted) return { text: words.bot.duty.offer.declined, isYes: false }
        return { text: words.bot.duty.offer.agreed(ask.offer.baseVersion + 1), isYes: true }
      }
      case 'skill': {
        const names = installed.get(ask.offer.offer)
        if (names === undefined) return { text: words.chat.asks.skillExpired, isYes: false }
        const offered = words.skills.names(ask.offer.skills.map((skill) => skill.name))
        if (!names.length) return { text: words.skills.offer.declined(offered), isYes: false }
        const forBot = ask.offer.botId === bot.id ? undefined : bots.find((each) => each.id === ask.offer.botId)
        const text = forBot
          ? words.skills.offer.installedFor(forBot.name, words.skills.names(names))
          : words.skills.offer.installed(words.skills.names(names))
        return { text, isYes: true }
      }
      case 'question': {
        if (state === 'replaced') return { text: words.chat.asks.replaced, isYes: false }
        if (state === 'closed') return { text: words.chat.asks.closed, isYes: false, canReopen: true }
        const answer = picked.get(seq)?.trim()
        const text =
          answer && ask.question.answers.includes(answer) ? words.chat.asks.picked(answer) : words.chat.asks.replied
        return { text, isYes: true }
      }
      default:
        return ask satisfies never
    }
  }
  return new Map(
    asks.map((decision) => [
      decision.seq,
      { kind: 'ask' as const, seq: decision.seq, ask: decision.ask, outcome: outcomeOf(decision) },
    ]),
  )
}

function taskMessage(entry: Entry, bot: Bot, bots: Bot[]): Extract<Message, { kind: 'task' }> | undefined {
  const card = taskCardOf(entry)
  if (!card) return
  const { taskId } = card.output
  if (card.name === 'start_task') {
    const { title, botId = bot.id } = card.input
    const words = strings().chat.messages
    const name = bots.find((each) => each.id === botId)?.name ?? botId
    const text = botId === bot.id ? words.taskStarted(title) : words.taskStartedFor(title, name)
    return { kind: 'task', botId, taskId, title, text }
  }
  const { botId, title } = card.output
  const confirmation =
    card.name === 'stop_task'
      ? ({ kind: 'stop' } as const)
      : ({ kind: 'amend', text: card.output.text, revision: card.output.revision } as const)
  return { kind: 'task', botId, taskId, title, text: title, confirmation }
}
