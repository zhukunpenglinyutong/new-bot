import type { Task } from './types'
import type { Entry, HarnessEvent, Quote } from '../shared/bridge'
import type { MobileAction, SharedThread } from '../shared/mobileSession'
import type { Limits } from '../shared/limits'
import { newId } from '../shared/newId'
import { strings } from '../shared/strings'
import { runTurn } from './turn'
import { describeError, NoKeyError } from './describeError'
import { modelIdOf, type ModelObject } from './runModel'
import type { Store } from './store'
import type { TaskRunner } from './tasks'

interface Options {
  store: Store
  emit: (event: HarnessEvent) => void
  getModel: () => ModelObject | null
  tasks: TaskRunner
  limits: () => Limits
  busy: (id: string) => boolean
  running: (id: string) => { runId: string; stop: AbortController } | undefined
  schedule: (id: string, turn: Promise<void>) => void
}

export function createMobileSession({ store, emit, getModel, tasks, limits, busy, running, schedule }: Options) {
  const replies = new Map<string, { runId: string; stop: AbortController; text: string }>()
  const rejected = () => new Error(strings().devices.mobile.mismatch)
  function progressOf(task: Task) {
    const process = store.process(task.id)
    const closing = task.status === 'done' ? store.lastEntry(task.id) : undefined
    return {
      id: task.id,
      title: excerpt(task.title),
      status: task.status,
      stopping: task.isStopRequested === true,
      step: process ? process.dropped + process.steps.length : 0,
      result: closing?.kind === 'bot' ? excerpt(closing.text) : null,
    }
  }
  function thread(id: string): SharedThread {
    const reply = replies.get(id) ?? running(id)
    const last = store.lastEntry(id)?.seq ?? 0
    const entries = store.range(id, Math.max(1, last - 60))
    const messages = entries
      .flatMap((entry) =>
        entry.kind === 'bot' || entry.kind === 'user'
          ? [
              {
                seq: entry.seq,
                text: excerpt(entry.text || strings().harness.chat.attachment),
                isUser: entry.kind === 'user',
              },
            ]
          : [],
      )
      .slice(-16)
    const questions = store
      .decisions(id)
      .flatMap(({ ask, seq, at }) =>
        ask.kind === 'question' &&
        ask.question.question.length <= 2000 &&
        ask.question.answers.every((text) => text.length > 0 && text.length <= 2000)
          ? [{ seq, at, text: ask.question.question, answers: ask.question.answers }]
          : [],
      )
      .slice(0, 6)
    const progress = store
      .tasksOf(id, 6)
      .filter((task) => task.requestedBy === id)
      .filter((task) => !task.mobileGrant)
      .map(progressOf)
    return {
      id,
      messages,
      questions,
      tasks: progress,
      reply: reply ? { id: reply.runId, text: excerpt(replies.get(id)?.text ?? '') } : null,
    }
  }
  function question(request: Extract<MobileAction, { seq: number }>) {
    const item = store.decisions(request.botId).find((value) => value.seq === request.seq && value.at === request.at)
    if (item?.ask.kind !== 'question') throw rejected()
    return item.ask.question
  }
  function act(grant: string, request: MobileAction) {
    const { botId } = request
    if (!store.get().roster.includes(botId)) throw rejected()
    if (request.kind === 'lookup') {
      const receipt = store.mobile.lookup(grant, request.operation)
      const task = receipt && store.task(receipt.ref)
      const matches = task && task.mobileGrant === grant && task.botId === botId && task.requestedBy === botId
      return { kind: 'receipt', operation: request.operation, task: matches ? progressOf(task) : null } as const
    }
    if ('operation' in request) {
      const saved = store.mobile.find(grant, request)
      if (saved) return accepted(saved)
    }
    switch (request.kind) {
      case 'handoff': {
        if (!request.text.trim()) throw rejected()
        const task = tasks.start(
          {
            botId,
            requestedBy: botId,
            source: { kind: 'chat' },
            title: request.text
              .trim()
              .split('\n')[0]
              .slice(0, 60)
              .replace(/[\uD800-\uDBFF]$/, ''),
            brief: request.text,
          },
          { grant, request },
        )
        return accepted(task.id)
      }
      case 'stopTask': {
        const task = store.task(request.taskId)
        if (task?.botId !== botId || task.requestedBy !== botId || (task.mobileGrant && task.mobileGrant !== grant))
          throw rejected()
        tasks.stop(task.id)
        return accepted(task.id)
      }
      case 'stopReply': {
        const reply = replies.get(botId) ?? running(botId)
        if (!reply || reply.runId !== request.runId) throw rejected()
        reply.stop.abort()
        return accepted(request.runId)
      }
      case 'ignore': {
        question(request)
        const entry = store.append(botId, { kind: 'ask-ignored', ask: request.seq })
        emit({ kind: 'entry', botId, entry })
        return accepted(String(entry.seq))
      }
      case 'answer':
      case 'send': {
        if (busy(botId) || replies.has(botId) || !request.text.trim()) throw rejected()
        const main = getModel()
        if (!main) throw new NoKeyError()
        let quote: Quote | undefined
        if (request.kind === 'answer') {
          const current = question(request)
          if (!current.answers.includes(request.text)) throw rejected()
          quote = { seq: request.seq, text: current.question }
        } else if (request.quote) {
          const previous = thread(botId).messages.find((message) => message.seq === request.quote)
          if (!previous) throw rejected()
          quote = { seq: previous.seq, text: previous.text }
        }
        const runId = newId('run')
        const entries: Entry[] = []
        store.mobile.accept(grant, request, runId, () =>
          entries.push(store.append(botId, { kind: 'user', text: request.text, quote })),
        )
        const active = { runId, stop: new AbortController(), text: '' }
        replies.set(botId, active)
        schedule(botId, respond(botId, main, active, quote))
        emit({ kind: 'entry', botId, entry: entries[0] })
        emit({ kind: 'busy', botId, busy: true, runId })
        return accepted(runId)
      }
      default:
        return request satisfies never
    }
  }
  async function respond(
    botId: string,
    main: ModelObject,
    active: { runId: string; stop: AbortController; text: string },
    quote?: Quote,
  ) {
    const { runId, stop } = active
    try {
      const messages = thread(botId).messages.map((item) => ({
        role: item.isUser ? ('user' as const) : ('assistant' as const),
        content: item.text,
      }))
      await runTurn({
        store,
        botId,
        transcriptId: botId,
        runId,
        model: { model: main, name: () => modelIdOf(main), fallbackFrom: () => undefined },
        system: '你正在回复手机上的纯文字对话。不能执行操作。' + (quote ? '用户引用了：' + quote.text : ''),
        messages,
        tools: {},
        maxSteps: 1,
        silenceSeconds: limits().modelSilenceSeconds,
        stopSignal: stop.signal,
        onStreaming: (text) => {
          active.text = text
          emit({ kind: 'streaming', botId, text })
        },
        onEntry: (entry) => emit({ kind: 'entry', botId, entry }),
        trace: { title: strings().harness.chat.traceTitle, inputs: [], compaction: null },
        onTrace: (trace) => emit({ kind: 'trace', botId, trace }),
      })
    } catch (error) {
      if (!stop.signal.aborted) emit({ kind: 'error', botId, ...describeError(error) })
    } finally {
      replies.delete(botId)
      emit({ kind: 'busy', botId, busy: false, runId })
    }
  }
  return { thread, act, running: (id: string) => replies.get(id) ?? running(id) }
}

function accepted(ref: string) {
  return { kind: 'accepted', ref } as const
}
function excerpt(text: string) {
  return text.length > 2000 ? text.slice(0, 1998).replace(/[\uD800-\uDBFF]$/, '') + '…' : text
}
