import { useEffect, useEffectEvent, useReducer, useRef, useState } from 'react'
import type { Bot, SectionByName } from '../shared/bot'
import type { Trace } from '../shared/debug'
import { type Entry, type HarnessEvent, type AppBridge, type TaskView, isUnfinished } from '../shared/bridge'
import { BYTES_PER_MB, DEFAULT_LIMITS, type Limits, MESSAGE_MAX_CHARS } from '../shared/limits'
import type { SidebarState } from '../shared/sidebar'
import { EMPTY_THREAD, harnessState } from './harnessState'
import type { Tasks } from './TasksContext'
import { INITIAL_PLATFORM, platformState, EMPTY_PLATFORM_VIEW } from './platform/platformState'
import { platformActions, type PlatformActions } from './platform/usePlatform'
import { ipcErrorMessage } from './ipcErrorMessage'
import type { Drafts } from './chat/drafts'
import { createStreamedReplies } from './chat/streamedReplies'
import { earlierInSession } from './task/earlierInSession'
import { strings } from '../shared/strings'

interface Options {
  activeId: string
  drafts: Drafts
  sidebar: SidebarState
  canSave: boolean // false until the onboarding has hired: quitting before that brings it back
  isDebug: boolean // the harness reports contexts and runs only while it is on
  onBotCreated: (bot: Bot) => void
  onBotRenamed: (botId: string, name: string) => void
  onBotMoved: (botId: string, section: SectionByName | undefined) => void
  onBotDismissed: (botId: string) => void
  onBotDeleted: (botId: string) => void
  onEntry: (botId: string, entry: Entry, before: Entry[]) => void // before: that bot's entries until this one
  onBusy: (botId: string, busy: boolean) => void
  onTrace: (botId: string, trace: Trace, before: Trace | undefined) => void // before: the last report of the same run
  onOpenBot: (botId: string) => void
  onRoutines: (botId: string, routineIds: string[], before: string[]) => void
  onOpenPlatform?: () => void // a platform notification was clicked
  onPlatformNotice?: (notice: import('../shared/platform/view').PlatformNotice) => void // the island feeds on these too
}

/** The bots behind the bridge, on the computer and on a device: per-bot threads kept up to date by its events, and saving the sidebar. */
export function useHarness(bridge: AppBridge, options: Options) {
  const [threads, dispatch] = useReducer(harnessState, {})
  const [platformUi, dispatchPlatform] = useReducer(platformState, INITIAL_PLATFORM)
  const loadedConnection = useRef(false) // 连上后名录/任务板/流程库拉一次
  const [limits, setLimits] = useState(DEFAULT_LIMITS)
  const [isOkrOn, setIsOkrOn] = useState(false)
  const [streamedReplies] = useState(createStreamedReplies)
  const preparing = useRef(new Map<string, Promise<void>>())
  const pendingQuotes = useRef(new Set<{ botId: string; seq: number }>())
  const historyReads = useRef(new Map<string, Set<number> | null>()) // deletions during the read; null once loaded
  const processReads = useRef(new Set<string>()) // the tasks whose process was read: the open ones and those they continue
  // by botId#seq, the last ignoreAsk call: the next one waits for it, so an undo never reaches the harness before the ignore
  const ignoreCalls = useRef(new Map<string, Promise<boolean>>())

  // failures with no bot of their own are shown in the conversation that is open
  const reportFailure = (what: string, error: unknown) =>
    dispatch({ kind: 'error', botId: options.activeId, message: failureOf(what, error) })
  const report = useEffectEvent(reportFailure)
  const saveSidebar = useEffectEvent(async (sidebar: SidebarState) =>
    (await bridge.saveSidebar(sidebar)).forEach(options.onBotCreated),
  )
  const onEvent = useEffectEvent((event: HarnessEvent) => {
    switch (event.kind) {
      case 'busy':
        dispatch({ ...event, since: Date.now(), draw: Math.random() })
        return options.onBusy(event.botId, event.busy)
      case 'entry':
        options.onEntry(event.botId, event.entry, threads[event.botId]?.entries ?? [])
        return dispatch(event)
      case 'deleted': {
        const deleted = historyReads.current.get(event.botId)
        if (deleted) for (const seq of event.seqs) deleted.add(seq)
        const quote = options.drafts.of(event.botId).quote
        if (quote && event.seqs.includes(quote.seq)) options.drafts.edit(event.botId, () => ({ quote: null }))
        for (const pending of pendingQuotes.current) {
          if (pending.botId === event.botId && event.seqs.includes(pending.seq)) pendingQuotes.current.delete(pending)
        }
        return dispatch(event)
      }
      case 'trace':
        options.onTrace(
          event.botId,
          event.trace,
          threads[event.botId]?.traces.find((known) => known.id === event.trace.id),
        )
        return dispatch(event)
      case 'bot-created':
        return options.onBotCreated(event.bot)
      case 'bot-renamed':
        return options.onBotRenamed(event.botId, event.name)
      case 'bot-moved':
        return options.onBotMoved(event.botId, event.section)
      case 'bot-dismissed':
        return options.onBotDismissed(event.botId)
      case 'bot-deleted':
        return options.onBotDeleted(event.botId)
      case 'open-bot':
        return options.onOpenBot(event.botId)
      case 'okr-mode':
        return setIsOkrOn(event.isOn)
      case 'streaming':
        if (streamedReplies.set(event.botId, event.text)) dispatch(event)
        return
      case 'tasks':
        // an open task names the one it continues only once its coding agent has said the session, seconds in
        readProcesses(event.botId, unreadEarlier(event.tasks))
        return dispatch(event)
      case 'routines':
        options.onRoutines(
          event.botId,
          event.routines.map((routine) => routine.id),
          (threads[event.botId]?.panel.routines ?? []).map((routine) => routine.id),
        )
        return dispatch(event)
      case 'error':
      case 'queued':
      case 'activity':
      case 'flows':
      case 'duty':
      case 'skills':
      case 'mini-apps':
      case 'mini-app-data':
      case 'library':
      case 'task-process':
      case 'decisions':
      case 'unignored':
      case 'models':
      case 'context':
        return dispatch(event)
      case 'open-settings':
      case 'devices':
      case 'pairing':
      case 'update-progress':
      case 'update-error':
      case 'backup':
        return
      // 平台域有自己的 reducer（src/platform/platformState.ts）
      case 'platform':
        dispatchPlatform(event)
        // 刚连上：名录、任务板、流程库各拉一次（事件回调里做副作用是允许的）
        if (event.view.connection.kind === 'online' && !loadedConnection.current) {
          loadedConnection.current = true
          bridge.getDirectory().then(
            (directory) => dispatchPlatform({ kind: 'directory', directory }),
            () => undefined,
          )
          bridge.getBoard().then(
            (board) => dispatchPlatform({ kind: 'board', board }),
            () => undefined,
          )
          bridge.getSharedFlows('').then(
            (flows) => dispatchPlatform({ kind: 'shared-flows', flows }),
            () => undefined,
          )
        }
        if (event.view.connection.kind !== 'online') loadedConnection.current = false
        return
      case 'platform-notice':
        options.onPlatformNotice?.(event.notice)
        return dispatchPlatform(event)
      case 'directory':
      case 'board':
      case 'shared-flows':
        return dispatchPlatform(event)
      case 'open-platform':
        return options.onOpenPlatform?.()
      default:
        return event satisfies never
    }
  })

  useEffect(() => {
    if (!options.canSave) return
    saveSidebar(options.sidebar).catch((error) => report(strings().app.failures.saveSidebar, error))
  }, [options.sidebar, options.canSave])

  useEffect(() => {
    const botId = options.activeId
    if (historyReads.current.has(botId)) return
    const deleted = new Set<number>()
    historyReads.current.set(botId, deleted)
    Promise.all([bridge.history(botId), bridge.panel(botId)]).then(
      ([entries, panel]) => {
        historyReads.current.set(botId, null)
        const visible = deleted.size ? entries.filter((entry) => !deleted.has(entry.seq)) : entries
        dispatch({ kind: 'loaded', botId, entries: visible, panel })
      },
      (error) => {
        historyReads.current.delete(botId)
        report(strings().app.failures.readChat, error)
      },
    )
  }, [bridge, options.activeId])

  useEffect(() => {
    bridge.setDebug(options.isDebug).catch((error) => report(strings().app.failures.switchDebug, error))
  }, [bridge, options.isDebug])

  // read again on every visit: while debug mode was off, the harness sent no updates
  useEffect(() => {
    if (!options.isDebug) return
    const botId = options.activeId
    bridge.context(botId).then(
      (context) => context && dispatch({ kind: 'context', botId, context }),
      (error) => report(strings().app.failures.readContext, error),
    )
  }, [bridge, options.activeId, options.isDebug])

  useEffect(() => {
    bridge.previews().then(
      (previews) => dispatch({ kind: 'previews', previews }),
      (error) => report(strings().app.failures.readPreviews, error),
    )
    bridge.tasksAndRoutines().then(
      (byBot) => dispatch({ kind: 'tasks-and-routines', byBot }),
      (error) => report(strings().app.failures.readTasks, error),
    )
    bridge.decisionCounts().then(
      (counts) => dispatch({ kind: 'decision-counts', counts }),
      (error) => report(strings().app.failures.readDecisions, error),
    )
    bridge.getLimits().then(setLimits, (error) => report(strings().app.failures.readLimits, error))
    bridge.getOkrMode().then(setIsOkrOn, (error) => report(strings().app.failures.readOkrMode, error))
    bridge.getPlatform().then(
      (view) => dispatchPlatform({ kind: 'platform', view: { ...EMPTY_PLATFORM_VIEW(), ...view } }),
      () => dispatchPlatform({ kind: 'platform', view: EMPTY_PLATFORM_VIEW() }),
    )
    return bridge.onEvent((event) => onEvent(event))
  }, [bridge])

  function readProcesses(botId: string, taskIds: string[]) {
    for (const taskId of new Set(taskIds)) {
      processReads.current.add(taskId)
      bridge.taskProcess(botId, taskId).then(
        (view) => {
          if (!view) return
          if (view.process) dispatch({ kind: 'task-process', botId, process: view.process })
          if (!isUnfinished(view.task)) dispatch({ kind: 'past-task', botId, task: view.task })
        },
        (error) =>
          dispatch({ kind: 'error', botId, message: failureOf(strings().app.failures.readTaskProcess, error) }),
      )
    }
  }

  const unreadEarlier = (tasks: TaskView[]) =>
    tasks
      .filter(({ id }) => processReads.current.has(id))
      .flatMap((task) => earlierInSession(tasks, task))
      .map(({ id }) => id)
      .filter((id) => !processReads.current.has(id))

  const stopTask = (botId: string, taskId: string) => {
    bridge.stopTask(botId, taskId).catch((error) => reportFailure(strings().app.failures.stopTask, error))
  }

  const platform: PlatformActions = platformActions(bridge, platformUi, dispatchPlatform)

  return {
    platform,
    thread: (botId: string) => threads[botId] ?? EMPTY_THREAD,
    tasks: {
      taskOf: (botId, taskId) => {
        const thread = threads[botId] ?? EMPTY_THREAD
        return thread.panel.tasks.find((task) => task.id === taskId) ?? thread.pastTasks[taskId]
      },
      processOf: (botId, taskId) => threads[botId]?.processes[taskId],
      taskConclusion: bridge.taskConclusion,
      mainModel: (threads[options.activeId] ?? EMPTY_THREAD).panel.models.main,
      runningLimit: limits.runningTasks,
      stop: stopTask,
      amend: bridge.amendTask,
    } satisfies Tasks,
    streamedReplies,
    reportFailure,
    limits,
    saveLimits: async (next: Limits) => setLimits(await bridge.setLimits(next)),
    isOkrOn,
    saveOkrMode: (isOn: boolean) => bridge.setOkrMode(isOn), // the okr-mode event it sends turns isOkrOn
    setRoutineEnabled(botId: string, routineId: string, isEnabled: boolean) {
      bridge.setRoutineEnabled(botId, routineId, isEnabled).catch((error) =>
        dispatch({
          kind: 'error',
          botId,
          message: failureOf(strings().app.failures.switchRoutine, error),
        }),
      )
    },
    setDutyReview(botId: string, isOn: boolean) {
      bridge
        .setDutyReview(botId, isOn)
        .catch((error) =>
          dispatch({ kind: 'error', botId, message: failureOf(strings().app.failures.switchReview, error) }),
        )
    },
    openLibraryItem(botId: string, path: string) {
      bridge.openLibraryItem(path).catch((error) =>
        dispatch({
          kind: 'error',
          botId,
          message: failureOf(strings().app.failures.openFile, error),
        }),
      )
    },
    stopReply(botId: string) {
      const runId = threads[botId]?.progress?.runId
      if (!runId) return
      bridge
        .stopReply(botId, runId)
        .catch((error) =>
          dispatch({ kind: 'error', botId, message: failureOf(strings().app.failures.stopReply, error) }),
        )
    },
    /**
     * Reads what a task and the ones before it in its coding agent session did so far, for its live view; events keep
     * a running one up to date after that.
     */
    loadProcess(botId: string, taskId: string) {
      const tasks = (threads[botId] ?? EMPTY_THREAD).panel.tasks
      const task = tasks.find(({ id }) => id === taskId)
      readProcesses(botId, [...(task ? earlierInSession(tasks, task).map(({ id }) => id) : []), taskId])
    },
    deleteMessages(botId: string, seqs: number[]) {
      bridge
        .deleteMessages(botId, seqs)
        .catch((error) => dispatch({ kind: 'error', botId, message: failureOf(strings().app.failures.delete, error) }))
    },
    /**
     * False once it failed, and the thread says why. Taking an ignore back shows the ask waiting again at once; the
     * harness agrees a moment later, on every device.
     */
    ignoreAsk(botId: string, seq: number, isIgnored: boolean): Promise<boolean> {
      if (!isIgnored) dispatch({ kind: 'unignored', botId, seq })
      const ref = `${botId}#${seq}`
      const failure = isIgnored ? strings().app.failures.ignoreAsk : strings().app.failures.unignoreAsk
      const call = (ignoreCalls.current.get(ref) ?? Promise.resolve(true))
        .then(() => bridge.ignoreAsk(botId, seq, isIgnored))
        .then(
          () => true,
          (error) => {
            dispatch({ kind: 'error', botId, message: failureOf(failure, error) })
            return false
          },
        )
      ignoreCalls.current.set(ref, call)
      return call
    },
    /** False when the message is refused before anything is sent; the thread shows why. */
    send(botId: string, text: string, files: File[], quoteSeq: number | null, miniAppId: string | null): boolean {
      const refusal = refusalOf(text, files, limits)
      if (refusal) {
        dispatch({ kind: 'error', botId, message: refusal })
        return false
      }
      dispatch({ kind: 'sent', botId, quoteSeq })
      const quote = quoteSeq === null ? null : { botId, seq: quoteSeq }
      if (quote) pendingQuotes.current.add(quote)
      const fail = (error: unknown) =>
        dispatch({ kind: 'send-failed', botId, quoteSeq, message: ipcErrorMessage(error) })
      const ready = (preparing.current.get(botId) ?? Promise.resolve())
        .then(async () => {
          const attachments = await Promise.all(
            files.map(async (file) => ({ name: file.name, data: new Uint8Array(await file.arrayBuffer()) })),
          )
          const seq = quote && pendingQuotes.current.has(quote) ? quote.seq : null
          bridge.send(botId, text, attachments, seq, miniAppId).catch(fail)
        })
        .catch(fail)
      preparing.current.set(botId, ready)
      ready.then(() => {
        if (quote) pendingQuotes.current.delete(quote)
        if (preparing.current.get(botId) === ready) preparing.current.delete(botId)
      })
      return true
    },
  }
}

// checked before the bytes are read: a huge file would be loaded into memory only to be refused by the harness
function refusalOf(text: string, files: File[], { attachmentsPerMessage, attachmentMegabytes }: Limits) {
  if (text.length > MESSAGE_MAX_CHARS) return strings().app.send.tooLong(MESSAGE_MAX_CHARS, text.length)
  if (files.length > attachmentsPerMessage) return strings().app.send.tooManyFiles(attachmentsPerMessage)
  const tooBig = files.find((file) => file.size > attachmentMegabytes * BYTES_PER_MB)
  return tooBig && strings().app.send.fileTooBig(tooBig.name, attachmentMegabytes)
}

const failureOf = (what: string, error: unknown) => strings().app.failure(what, ipcErrorMessage(error))
