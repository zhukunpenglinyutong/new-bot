import fs from 'node:fs'
import { generateText, type ModelMessage } from 'ai'
import type { AttachmentFile } from '../shared/attachment'
import type { Entry, HarnessEvent, Quote } from '../shared/bridge'
import { type Compaction, type ContextView, joinSections } from '../shared/debug'
import { MAIN_BOT_ID } from '../shared/bot'
import { askOf, type Decision, questionForAnswer, quotedText } from '../shared/decisions'
import type { Limits } from '../shared/limits'
import { currentLanguage, type Language } from '../shared/language'
import { strings } from '../shared/strings'
import { latestVersion } from '../shared/miniApp'
import { newId } from '../shared/newId'
import { withTaskCard } from '../shared/taskCard'
import { saveAttachments } from './attachments'
import { createBotSettings } from './botSettings'
import { chatTurnTools } from './chatTurnTools'
import { collaborationNote, createCollaborations } from './collaborations'
import { describeContext, GUESSED_TOKENS_PER_CHAR, withMeasure } from './context'
import { describeError, NoKeyError } from './describeError'
import { answerDutyOffer, setReview } from './duty'
import type { CliTools } from './cliTools'
import type { CodingAgents } from './codingAgents'
import type { Mcp } from './mcp'
import { miniAppFolder, miniAppOf } from './miniApps'
import { systemSections, turnNote } from './prompt'
import { createQuestionReviewer } from './reviewQuestions'
import { type ModelChoices, type ModelObject, modelIdOf, runModel } from './runModel'
import { sessionHeaders } from './sessionHeaders'
import type { Skills } from './skills'
import type { Store } from './store'
import { applyTaskControl, type TaskControl } from './taskControl'
import { createTaskRunner, taskView } from './tasks'
import { clip } from './textWindow'
import { entryText, speaker, toMessages } from './transcriptText'
import { withRoutineReport } from './routineReports'
import { streamingThrottle } from './streamingThrottle'
import { runTurn } from './turn'
import type { BotBrain, EntryInput } from './types'
import { usageOf } from './usage'
import type { SearchConfig } from './webSearch'
import type { Workspace } from './workspace'

const QUOTE_CHARS = 200 // of a quoted message: enough to tell which one it is; its ref opens the rest

interface HarnessOptions {
  store: Store
  workspace: Workspace
  getModel: () => ModelObject | null // the main model; null = none chosen yet
  models: ModelChoices
  searchConfig: () => SearchConfig | null
  windowTokensOf: (model: string) => number
  mcp: Mcp
  codingAgents: CodingAgents
  cliTools: CliTools
  skills: Skills
  emit: (e: HarnessEvent) => void
  limits: () => Limits // read at the start of every turn and task: a change applies from the next one
  isOkrOn: () => boolean // OKR mode, read like limits
}

/** Inputs waiting for a bot's running turn to end (user messages, task results); the next turn reads them all at once. */
interface Batch {
  control?: TaskControl
  runId: string
  inputs: EntryInput[]
  turn: Promise<void>
  isShown: boolean // its user messages are on screen as queued; false when the turn starts right away
}

// the model reads it whatever the app's language; the summary comes in the app's language
const SUMMARY_INSTRUCTIONS: Record<Language, string> = {
  zh: '把对话压缩成中文要点摘要：保留决定、约定、待办、事实和数字，去掉寒暄。只输出摘要。',
  en: '把对话压缩成英文要点摘要：保留决定、约定、待办、事实和数字，去掉寒暄。只输出摘要。',
}

// a message of attachments only still shows up as a queued bubble
const queuedTexts = (inputs: EntryInput[]) =>
  inputs.flatMap((input) => (input.kind === 'user' ? [input.text || strings().harness.chat.attachment] : []))

export function createHarness(options: HarnessOptions) {
  const { store, workspace, getModel, limits } = options
  let isDebug = false // context and trace events cost a copy of the prompt and of every step: sent only while someone looks
  const emit = (event: HarnessEvent) => {
    if (isDebug || (event.kind !== 'context' && event.kind !== 'trace')) options.emit(event)
    if (event.kind === 'entry' && settlesOrAsks(event.entry))
      options.emit({ kind: 'decisions', botId: event.botId, count: store.decisionCount(event.botId) })
  }
  const queues = new Map<string, Promise<unknown>>()
  const inFlight = new Map<string, number>() // waiting + running turns per bot
  const batches = new Map<string, Batch>() // per bot: the waiting turn that later messages join
  const replies = new Map<string, { runId: string; stop: AbortController; main: ModelObject; brain: BotBrain }>()
  const track = (id: string, d: number) => inFlight.set(id, (inFlight.get(id) ?? 0) + d)
  const tasks = createTaskRunner({ ...options, emit, deliver })
  const collaborations = createCollaborations(store, emit, tasks.checkFollowUps)
  const questionReviews = createQuestionReviewer(store, emit)
  const { switchModel, ...settings } = createBotSettings({ ...options, emit, onChange: refreshContext })
  for (const { botId, runId, inputs } of store.queuedBatches()) {
    const recovered = inputs.map((input) =>
      input.appliedToTask ? input : { ...withoutDeletedQuote(botId, input), kind: 'unsent' as const },
    )
    store.appendTurn(botId, runId, recovered)
  }
  const tokensPerChar = new Map<string, number>() // per bot, from the API's count of its last turn
  const lineOf = (entry: Entry, botName: string) => `${speaker(entry, store.get(), botName)}：${entryText(entry)}`

  async function compact(
    botId: string,
    model: ModelObject,
    runId: string,
    abortSignal: AbortSignal,
  ): Promise<Compaction> {
    const bot = store.get().bots[botId]
    const { keepRecent, compactAbove } = recentWindow()
    const pending = store.seqsAfter(botId, bot.summarizedUpTo)
    const skipped = { pending: pending.length, threshold: compactAbove, folded: 0 }
    if (pending.length <= compactAbove) return skipped
    const folded = pending.length - keepRecent
    let summary = bot.summary
    for (let start = 0; start < folded; start += compactAbove) {
      const through = pending[Math.min(start + compactAbove, folded) - 1]
      const deletions = store.deletedThrough(botId, through)
      const lines = store.range(botId, pending[start], through).map((entry) => lineOf(entry, bot.name))
      if (!lines.length) continue
      const { text, usage, finishReason, rawFinishReason } = await generateText({
        model,
        system: SUMMARY_INSTRUCTIONS[currentLanguage()],
        prompt: [summary && `已有摘要：\n${summary}`, `新增对话：\n${lines.join('\n')}`].filter(Boolean).join('\n\n'),
        headers: sessionHeaders(botId),
        abortSignal,
        timeout: limits().modelSilenceSeconds * 1000,
      })
      abortSignal.throwIfAborted()
      const counted = usageOf(usage)
      if (counted)
        store.addUsage({ at: Date.now(), runId, transcriptId: botId, botId, model: modelIdOf(model), ...counted })
      if (store.deletedThrough(botId, through) !== deletions) return compact(botId, model, runId, abortSignal)
      const complete = finishReason === 'stop' || (finishReason === 'other' && !rawFinishReason)
      if (!text.trim() || !complete) throw new Error(strings().harness.chat.summaryFailed)
      summary = text.trim()
      store.updateBot(botId, { summary, summarizedUpTo: through, summarizedDeletions: deletions })
    }
    return { ...skipped, folded }
  }

  function withoutDeletedQuote<T extends EntryInput>(botId: string, input: T): T {
    if (input.kind !== 'user' || !input.quote || !store.wasDeleted(botId, input.quote.seq)) return input
    return { ...input, quote: undefined }
  }

  function refreshContext(botId: string) {
    if (isDebug && !replies.has(botId) && store.get().bots[botId])
      emit({ kind: 'context', botId, context: chatInput(botId).context })
  }

  /** Use the latest summary, but keep the model and prompt this turn started with, even if compaction took a while. */
  function chatInput(botId: string, control?: TaskControl, inputs: Entry[] = []) {
    const state = store.get()
    const reply = replies.get(botId)
    const { model: chatModel, customPrompt } = reply?.brain ?? state.bots[botId]
    const bot = { ...state.bots[botId], model: chatModel, customPrompt }
    const entries = store.range(botId, bot.summarizedUpTo + 1).map((entry) => withoutDeletedQuote(botId, entry))
    const current = limits()
    const active = store.unfinishedTasks()
    const own = active.filter((task) => task.requestedBy === botId)
    const tasksOfBot = store.tasksRequestedBy(botId, own.length + current.endedTasksShown)
    const delegated = active.filter(
      (task) => task.requestedBy !== botId && (task.botId === botId || botId === MAIN_BOT_ID),
    )
    const main = modelName(reply?.main ?? getModel())
    const model = bot.model?.model ?? main
    const mcpConfigured = options.mcp.configured()
    const sections = systemSections(
      state,
      store.sidebar(),
      bot,
      mcpConfigured,
      options.codingAgents.installed(),
      {
        main,
        chat: bot.model,
        tasks: bot.taskModel,
        accounts: options.models.accounts(),
      },
      options.isOkrOn(),
    )
    const pending = store.decisions(botId)
    const isCurrent = () =>
      reply === replies.get(botId) &&
      !reply?.stop.signal.aborted &&
      !batches.get(botId)?.inputs.some((input) => input.kind === 'user' && !input.miniApp?.isSentByApp)
    const { tools, requiredAsk } = chatTurnTools({
      botId,
      store,
      emit,
      tasks,
      limits: current,
      models: options.models,
      control,
      isCurrent,
      delegated,
      inputs,
      main: reply?.main,
      signal: reply?.stop.signal,
      isOkrOn: options.isOkrOn(),
      skills: options.skills,
      mcpConfigured,
      switchModel,
    })
    const sources = inputs.filter((entry) => entry.kind === 'user')
    const note = [
      turnNote(tasksOfBot, current.endedTasksShown, new Date(), delegated, pending),
      collaborationNote(store, botId),
      requiredAsk && 'accepts' in requiredAsk && requiredAsk.reminder,
      sources.length > 1 && '本轮用户消息的序号（按顺序）：' + sources.map((entry) => entry.seq).join('、'),
    ]
      .filter(Boolean)
      .join('\n')
    const messages: ModelMessage[] = [...toMessages(botId, entries, state, workspace), { role: 'user', content: note }]
    const parts = { model, windowTokens: options.windowTokensOf(model), sections, entries, messages, tools }
    const context = describeContext(
      { ...parts, ...recentWindow() },
      tokensPerChar.get(botId) ?? GUESSED_TOKENS_PER_CHAR,
    )
    return { system: joinSections(sections), messages, tools, context, requiredAsk, pending, isCurrent }
  }

  /** One turn: record the inputs, let the model work with tools, and stream every paragraph it writes as its own message. */
  async function run(botId: string, { inputs, isShown, runId, control }: Batch) {
    const main = getModel()
    const brain = store.get().bots[botId]
    if (!brain) throw new Error(strings().harness.unknownBot(botId))
    const record = inputs.flatMap((input): EntryInput[] => {
      const entry = withoutDeletedQuote(botId, input)
      if (main || entry.kind === 'task-result' || (entry.kind === 'user' && entry.appliedToTask)) return [entry]
      return isShown && entry.kind === 'user' ? [{ ...entry, kind: 'unsent' }] : []
    })
    const read = store.appendTurn(botId, runId, record)
    if (isShown && queuedTexts(inputs).length) emit({ kind: 'queued', botId, texts: [] })
    for (const entry of read) emit({ kind: 'entry', botId, entry })
    if (!main) throw new NoKeyError()
    emit({ kind: 'busy', botId, busy: true, runId })
    const stop = new AbortController()
    replies.set(botId, { runId, stop, main, brain })
    try {
      const model = runModel(main, brain.model, options.models)
      const compaction = await compact(botId, main, runId, stop.signal)
      stop.signal.throwIfAborted()
      const { system, messages, tools, context, requiredAsk, pending, isCurrent } = chatInput(botId, control, read)
      let counted: ContextView = context
      emit({ kind: 'context', botId, context })
      const maxSteps = limits().chatSteps
      const { finishReason } = await runTurn({
        store,
        botId,
        transcriptId: botId,
        runId,
        model,
        system,
        messages,
        tools,
        requiredAsk,
        maxSteps,
        silenceSeconds: limits().modelSilenceSeconds,
        stopSignal: stop.signal,
        onStreaming: streamingThrottle((text) => emit({ kind: 'streaming', botId, text })),
        onEntry: (entry) => {
          if (entry.kind === 'tool' && ['request_flow_change', 'request_follow_up'].includes(entry.name)) return
          const result = read.length === 1 ? read[0] : undefined
          const visible = withTaskCard(withRoutineReport(botId, result, entry, store.task))
          if (visible) emit({ kind: 'entry', botId, entry: visible })
        },
        onActivity: (activity) => emit({ kind: 'activity', botId, activity }),
        trace: {
          title: strings().harness.chat.traceTitle,
          inputs: read.map((entry) => lineOf(entry, brain.name)),
          compaction,
        },
        onTrace: (trace) => {
          emit({ kind: 'trace', botId, trace })
          const usage = trace.steps[0]?.usage
          if (!usage || counted.measured) return
          counted = withMeasure(counted, usage)
          tokensPerChar.set(botId, counted.tokensPerChar)
          emit({ kind: 'context', botId, context: counted })
        },
      })
      if (finishReason === 'tool-calls') throw new Error(strings().harness.chat.outOfSteps(maxSteps))
      if (pending.length && !requiredAsk && isCurrent())
        questionReviews.start({ botId, runId, model: model.current, inputs: read, pending })
    } catch (error) {
      if (!stop.signal.aborted) throw error
    } finally {
      replies.delete(botId)
      emit({ kind: 'busy', botId, busy: false, runId })
      refreshContext(botId)
    }
  }

  /** Turns of the same bot run one after another; different bots run in parallel. Inputs are read when the turn starts. */
  function enqueue(botId: string): Promise<void> {
    track(botId, 1)
    const turn = (queues.get(botId) ?? Promise.resolve())
      .catch(() => undefined) // a failed turn has already reported its error; the next one runs regardless
      .then(() => {
        const batch = batches.get(botId)
        batches.delete(botId)
        if (batch) return run(botId, batch)
      })
      .then(
        () => undefined,
        (error: unknown) => emit({ kind: 'error', botId, ...describeError(error) }),
      )
      .finally(() => track(botId, -1))
    queues.set(botId, turn)
    return turn
  }

  function deliver(botId: string, incoming?: EntryInput): Promise<void> {
    questionReviews.cancel(botId)
    const waiting = batches.get(botId)
    const { input, control, taskNotice } = applyTaskControl(botId, incoming, waiting, store, tasks)
    const runId = waiting?.runId ?? newId('run')
    const isShown = waiting?.isShown ?? Boolean(inFlight.get(botId))
    const isQueued = isShown && input?.kind === 'user'
    if (isQueued) store.queue(botId, runId, input)
    const turn = waiting?.turn ?? enqueue(botId)
    const previous = waiting?.inputs ?? []
    const inputs = input ? [...previous, input] : previous
    batches.set(botId, { runId, inputs, turn, isShown, control })
    if (isQueued) emit({ kind: 'queued', botId, texts: queuedTexts(inputs), taskNotice })
    return turn
  }

  /** How many entries a chat sends verbatim; past twice as many, the older ones are folded into the bot's summary. */
  function recentWindow() {
    const keepRecent = limits().recentEntries
    return { keepRecent, compactAbove: keepRecent * 2 }
  }

  function quoteOf(botId: string, seq: number, pending: Decision[]): Quote {
    const [entry] = store.range(botId, seq, seq)
    const text = entry && quotedText(entry, pending)
    if (text === undefined) throw new Error(strings().harness.chat.quoteMissing)
    return { seq, text: clip(text, QUOTE_CHARS) }
  }

  function miniAppRef(botId: string, id: string, isSentByApp: boolean) {
    const app = miniAppOf(store, botId, id)
    return { id, name: app.name, version: latestVersion(app).version, isSentByApp }
  }

  return {
    send(
      botId: string,
      text: string,
      files: AttachmentFile[] = [],
      quoteSeq: number | null = null,
      miniAppId: string | null = null,
    ) {
      const pending = store.decisions(botId)
      const target = quoteSeq ?? (files.length ? null : questionForAnswer(pending, text))
      const quote = target === null ? undefined : quoteOf(botId, target, pending)
      const miniApp = miniAppId === null ? undefined : miniAppRef(botId, miniAppId, false)
      const attachments = saveAttachments(workspace, files)
      return deliver(botId, {
        kind: 'user',
        text,
        ...(attachments.length ? { attachments } : {}),
        ...(quote ? { quote } : {}),
        ...(miniApp ? { miniApp } : {}),
      })
    },
    /** newbot.ask: the page sends its bot a message in the user's name, marked as coming from it. */
    askFromMiniApp(botId: string, miniAppId: string, text: string) {
      return deliver(botId, { kind: 'user', text, miniApp: miniAppRef(botId, miniAppId, true) })
    },
    startRoutine: tasks.startRoutine,
    checkFollowUps: tasks.checkFollowUps,
    answerCollaboration: collaborations.answerCollaboration,
    /** For debug mode: null for a bot the harness does not know (yet). */
    context: (botId: string): ContextView | null => (store.get().bots[botId] ? chatInput(botId).context : null),
    setDebug(isOn: boolean) {
      isDebug = isOn
    },
    /** Deletes a bot let go, with everything the harness keeps of it. */
    deleteBot(botId: string) {
      const bot = store.get().bots[botId]
      if (!bot) throw new Error(strings().harness.unknownBot(botId))
      if (store.get().roster.includes(botId)) throw new Error(strings().harness.botNotDismissed)
      const folders = bot.miniApps.map((app) => workspace.resolve(miniAppFolder(app.id)))
      const partners = collaborations.partners(botId)
      store.deleteBot(botId, () => {
        for (const folder of folders) fs.rmSync(folder, { recursive: true, force: true })
        options.skills.removeBot(botId)
      })
      for (const id of partners) emit({ kind: 'collaborations', botId: id })
      replies.get(botId)?.stop.abort()
      questionReviews.cancel(botId)
      batches.delete(botId)
      tasks.stopDeleted()
      tokensPerChar.delete(botId)
    },
    startWaitingTasks: tasks.startWaiting,
    stopAllTasks: tasks.stopAll,
    ...settings,
    /**
     * The user answered an install card in this bot's chat. The answer is recorded at once, not with the next turn: the
     * card shows it from then on, whatever becomes of that turn, in which the bot reads it and says so.
     */
    answerSkillOffer(botId: string, offer: string, names: string[]) {
      const card = store.chatOffer(botId, offer)
      if (card?.ask.kind !== 'skill' || card.status === 'expired') throw new Error(strings().harness.skills.offerGone)
      if (card.status !== 'pending') throw new Error(strings().harness.askNotWaiting)
      const answered = options.skills.answer(botId, offer, names)
      const entry = store.append(botId, { kind: 'skill-answer', offer, ...answered })
      emit({ kind: 'entry', botId, entry })
      void deliver(botId)
    },
    /** The user answered a duty card in this bot's chat: recorded at once, like an install card's answer, then the bot reads it. */
    answerDutyOffer(botId: string, offer: string, isAccepted: boolean, isReviewOn: boolean) {
      const entry = store.append(
        botId,
        answerDutyOffer(store, emit, botId, offer, isAccepted, options.isOkrOn() ? isReviewOn : undefined),
      )
      emit({ kind: 'entry', botId, entry })
      if (entry.kind === 'duty-answer' && entry.isAccepted) {
        const other = botId === MAIN_BOT_ID ? entry.botId : MAIN_BOT_ID
        if (other !== botId) emit({ kind: 'decisions', botId: other, count: store.decisionCount(other) })
      }
      void deliver(botId)
    },
    setDutyReview: (botId: string, isOn: boolean) => setReview(store, emit, botId, isOn),
    deleteMessages(botId: string, seqs: number[]) {
      if (!store.get().roster.includes(botId)) throw new Error(strings().harness.unknownBot(botId))
      store.deleteMessages(botId, seqs)
      collaborations.invalidate(botId, seqs)
      questionReviews.cancel(botId)
      emit({ kind: 'deleted', botId, seqs, count: store.decisionCount(botId), preview: store.preview(botId) })
    },
    /**
     * The user lets an ask in this bot's chat go without answering it: it stops waiting, and the bot reads that at its
     * next turn, it is not woken for it. isIgnored false takes that back.
     */
    ignoreAsk(botId: string, seq: number, isIgnored: boolean) {
      questionReviews.cancel(botId)
      if (!isIgnored) {
        store.unignoreAsk(botId, seq)
        options.emit({ kind: 'unignored', botId, seq })
        options.emit({ kind: 'decisions', botId, count: store.decisionCount(botId) })
        return
      }
      if (!store.decisions(botId).some((decision) => decision.seq === seq))
        throw new Error(strings().harness.askNotWaiting)
      emit({ kind: 'entry', botId, entry: store.append(botId, { kind: 'ask-ignored', ask: seq }) })
    },
    /**
     * Stops the turn the user saw running, keeping what it wrote so far; a stop that comes after that turn ended leaves
     * the next one alone. Messages queued behind it still get their turn.
     */
    stopReply(botId: string, runId: string) {
      const running = replies.get(botId)
      if (running?.runId === runId) running.stop.abort()
    },
    amendTask: tasks.amend,
    stopTask(botId: string, taskId: string) {
      if (store.task(taskId)?.botId !== botId) throw new Error(strings().harness.noRunningTask(taskId))
      tasks.stop(taskId)
    },
    taskConclusion(botId: string, resultSeq: number) {
      if (!store.get().roster.includes(botId)) throw new Error(strings().harness.unknownBot(botId))
      const [result] = store.range(botId, resultSeq, resultSeq)
      const task = result?.kind === 'task-result' && result.status === 'done' ? store.task(result.taskId) : undefined
      const closing = task?.status === 'done' && task.requestedBy === botId ? store.lastEntry(task.id) : undefined
      if (closing?.kind !== 'bot') throw new Error(strings().harness.tasks.conclusionMissing)
      return closing.text
    },
    taskProcess(botId: string, taskId: string) {
      const task = store.task(taskId)
      if (task?.botId !== botId) throw new Error(strings().harness.unknownTask(taskId))
      return { task: taskView(task), process: tasks.process(taskId) }
    },
  }
}

const modelName = (model: ModelObject | null) => (model === null ? strings().harness.chat.noModel : modelIdOf(model))

/** An entry that can change which asks of a chat wait on the user: an ask, an answer to a card, an ignore, a user message. */
function settlesOrAsks(entry: Entry): boolean {
  return (
    entry.kind === 'user' ||
    entry.kind === 'duty-answer' ||
    entry.kind === 'skill-answer' ||
    entry.kind === 'ask-ignored' ||
    askOf(entry) !== undefined
  )
}
