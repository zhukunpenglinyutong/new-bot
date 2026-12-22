import type { Submission } from '../shared/mobileSession'
import { guardedTools, type ActiveTask } from './guardedTools'
import { setTimeout as delay } from 'node:timers/promises'
import { experimental_createSteering, type Experimental_Steering } from 'ai'
import { canControlTask, type HarnessEvent, isUnfinished, type TaskResult, type TaskView } from '../shared/bridge'
import { type Limits, MESSAGE_MAX_CHARS } from '../shared/limits'
import { strings } from '../shared/strings'
import { newId } from '../shared/newId'
import type { CliTools } from './cliTools'
import type { CodingAgents } from './codingAgents'
import { codingAgentTools } from './codingAgentTools'
import { describeError, NoKeyError } from './describeError'
import { historyTools } from './historyTools'
import { libraryItems } from './library'
import { type Mcp, serversOf } from './mcp'
import { miniAppTools } from './miniApps'
import { isUnchangedReport } from './routineReports'
import { taskSystem } from './prompt'
import { STOP_TIMEOUT_MS } from './processTree'
import { cliChange, partChange } from './taskProcess'
import { createTaskRecorder } from './taskRecorder'
import { type ModelChoices, type ModelObject, type RunModel, runModel } from './runModel'
import type { Skills } from './skills'
import { skillTaskTools } from './skillTools'
import type { Store } from './store'
import { clip } from './textWindow'
import { runTurn } from './turn'
import type { EntryInput, Task } from './types'
import type { SearchConfig } from './webSearch'
import { workTools } from './workTools'
import type { Workspace } from './workspace'

type Conclusion = Pick<TaskResult, 'text' | 'isClipped' | 'isUnchanged'>

export const RECENT_TASKS = 20
const TIMED_OUT = 'timed-out'

interface TaskRunnerOptions {
  store: Store
  workspace: Workspace
  recipient?: () => string | undefined
  getModel: () => ModelObject | null // the main model
  models: ModelChoices
  searchConfig: () => SearchConfig | null
  mcp: Mcp
  codingAgents: CodingAgents
  cliTools: CliTools
  skills: Skills
  emit: (event: HarnessEvent) => void
  deliver: (botId: string, input: EntryInput) => void
  limits: () => Limits
  isOkrOn: () => boolean
}

type NewTask = Pick<Task, 'botId' | 'requestedBy' | 'source' | 'title' | 'flowId' | 'miniAppId' | 'model'> & {
  brief: string
}

/** Runs tasks in the background, a few at a time; each hands its conclusion to the chat that started it. */
export function createTaskRunner(options: TaskRunnerOptions) {
  const { store, workspace, getModel, searchConfig, emit, deliver, limits } = options
  const running = new Map<string, ActiveTask>()
  let isClosing = false
  let waiting: string[] = []
  const publish = (botId: string) => emit({ kind: 'tasks', botId, tasks: taskViews(store, botId) })
  const recorder = createTaskRecorder({ store, emit, publish })
  for (const result of store.pendingResults()) {
    const botId = store.task(result.taskId)?.requestedBy
    if (botId && store.get().bots[botId]) store.append(botId, result)
  }
  for (const task of store.unfinishedTasks()) {
    const words = strings().harness.tasks
    const reason = task.isStopRequested ? words.stopFailed : words.interrupted
    const text = task.amendments?.some((item) => !item.isDelivered) ? [reason, words.notDelivered].join('\n') : reason
    const result = saveResult(task, task.isStopRequested ? 'failed' : 'interrupted', { text }, null)
    if (result) store.append(task.requestedBy, result)
  }

  function start({ brief, ...fields }: NewTask, mobile?: { grant: string; request: Submission }): Task {
    if (isClosing) throw new Error(strings().harness.tasks.quitting)
    const status = running.size < limits().runningTasks ? 'running' : 'waiting'
    const bot = store.get().bots[fields.botId]
    const flow = bot?.flows.find((candidate) => candidate.id === fields.flowId)
    const model = mobile ? undefined : (fields.model ?? flow?.model ?? bot?.taskModel)
    const task: Task = {
      ...fields,
      ...(mobile && { mobileGrant: mobile.grant, mobileRecipient: options.recipient?.() }),
      model,
      id: newId('t'),
      status,
      statusText: '',
      createdAt: Date.now(),
    }
    function save() {
      store.saveTask(task)
      store.append(task.id, { kind: 'from-bot', from: task.requestedBy, text: brief })
    }
    if (mobile) store.mobile.accept(mobile.grant, mobile.request, task.id, save)
    else save()
    publish(task.botId)
    if (status === 'running') launch(task)
    else waiting = [...waiting, task.id]
    return task
  }

  function startRoutine(botId: string, routineId: string) {
    if (isClosing) return
    const routine = store.get().bots[botId]?.routines.find((candidate) => candidate.id === routineId)
    if (!routine?.isEnabled) return
    const isRunning = store
      .unfinishedTasks()
      .some((task) => task.source.kind === 'routine' && task.source.routineId === routineId)
    if (isRunning) return
    const source = { kind: 'routine', routineId } as const
    const { name: title, prompt: brief, flowId, model } = routine
    start({ botId, requestedBy: botId, source, title, brief, flowId, model })
  }

  function amend(botId: string, taskId: string, text: string, revision: number) {
    const task = store.task(taskId)
    if (!task || task.botId !== botId || !canControlTask(task)) throw new Error(strings().harness.noRunningTask(taskId))
    const previous = task.amendments ?? []
    if (previous.length !== revision) throw new Error(strings().harness.tasks.revisionChanged)
    if (previous.reduce((size, change) => size + change.text.length, text.length) > MESSAGE_MAX_CHARS)
      throw new Error(strings().harness.tasks.tooManyChanges)
    store.saveTask({ ...task, amendments: [...previous, { text, isDelivered: false }] })
    const active = running.get(taskId)
    if (active) steer(active.steering, text, revision)
    publish(botId)
  }

  function launch(waited: Task) {
    const controller = new AbortController()
    const steering = experimental_createSteering()
    const active: ActiveTask = { controller, steering, processes: new Set(), unconfirmed: [] }
    running.set(waited.id, active)
    waited.amendments?.forEach((change, index) => steer(steering, change.text, index))
    const timeoutMs = limits().taskTimeoutMinutes * 60_000
    const startedAt = Date.now()
    const deadline = startedAt + timeoutMs
    const task: Task = { ...waited, startedAt, deadline, heardAt: startedAt }
    store.saveTask(task)
    publish(task.botId)
    const timer = setTimeout(() => stop(task.id, TIMED_OUT), timeoutMs)
    work(task, active, deadline)
      .finally(async () => {
        clearTimeout(timer)
        if (!isClosing) recorder.end(task.id)
        if (active.unconfirmed.length) await Promise.all(active.unconfirmed)
        running.delete(task.id)
        startWaiting()
      })
      .catch((error: unknown) => console.error('task bookkeeping failed:', error))
  }

  /** Notes the bot's latest other task that ran in this session, the first time the task's coding agent is on one. */
  function takeUp(taskId: string, sessionId: string | null) {
    const task = store.task(taskId)
    if (!sessionId || task?.status !== 'running' || task.continues) return
    const earlier = store
      .tasksOf(task.botId, RECENT_TASKS)
      .find((other) => other.id !== taskId && other.agent?.sessionId === sessionId)
    if (earlier) store.saveTask({ ...task, continues: earlier.id })
  }

  /** Starts waiting tasks while there is room: when one ends, and when the limit is raised. */
  function startWaiting() {
    while (!isClosing && running.size < limits().runningTasks) {
      const [id, ...rest] = waiting
      if (!id) return
      waiting = rest
      const task = store.task(id)
      if (task?.status !== 'waiting') continue
      launch({ ...task, status: 'running' })
    }
  }

  async function work(task: Task, active: ActiveTask, deadline: number) {
    const { signal } = active.controller
    const main = task.mobileGrant && task.mobileRecipient !== options.recipient?.() ? null : getModel()
    const run = main && runModel(main, task.model, options.models)
    try {
      if (!run) throw new NoKeyError()
      const { closing, finishReason, hasToolError } = await runTask(task, run, active, deadline).finally(async () => {
        // The SDK can finish an aborted stream before its tools have finished shutting down.
        if (active.processes.size) await Promise.allSettled(active.processes)
      })
      if (signal.aborted) return
      const amendments = store.task(task.id)?.amendments
      if (amendments?.some((change) => !change.isDelivered))
        return finish(task.id, 'failed', { text: strings().harness.tasks.notDelivered }, run)
      if (finishReason === 'tool-calls') return finish(task.id, 'failed', { text: outOfSteps(task.id) }, run)
      const hasWords = closing !== undefined && /[\p{L}\p{N}]/u.test(closing.text)
      if (!hasWords) return finish(task.id, 'failed', { text: strings().harness.tasks.noConclusion }, run)
      const conclusion = resultText(task.id, closing, limits().taskResultChars)
      const result =
        task.source.kind === 'routine'
          ? {
              ...conclusion,
              isUnchanged:
                !hasToolError && !amendments?.length && !conclusion.isClipped && isUnchangedReport(conclusion.text),
            }
          : conclusion
      finish(task.id, 'done', result, run)
    } catch (error) {
      if (!signal.aborted)
        finish(task.id, 'failed', { text: clip(describeError(error).message, limits().taskResultChars) }, run)
    } finally {
      if (!isClosing && signal.aborted) endAborted(task.id, active, run)
    }
  }

  function saveStop(task: Task, failureReason?: string) {
    store.saveTask({ ...task, status: failureReason ? 'failed' : 'stopped', endedAt: Date.now(), failureReason })
  }

  function endAborted(taskId: string, active: ActiveTask, run: RunModel | null) {
    const task = store.task(taskId)
    if (task?.status !== 'running') return
    const { reason } = active.controller.signal
    const words = strings().harness.tasks
    if (reason === 'stopped') {
      const failureReason = active.unconfirmed.length ? words.stopFailed : undefined
      saveStop(task, failureReason)
      if (failureReason) emit({ kind: 'error', botId: task.requestedBy, message: `${task.title} · ${failureReason}` })
    } else if (active.unconfirmed.length) finish(taskId, 'failed', { text: words.stopFailed }, run)
    else if (reason === TIMED_OUT) finish(taskId, 'failed', { text: words.timedOut }, run)
  }

  function outOfSteps(taskId: string): string {
    const lastStatus = store.task(taskId)?.statusText
    return strings().harness.tasks.outOfSteps(lastStatus)
  }

  async function runTask(task: Task, model: RunModel, active: ActiveTask, deadline: number) {
    const {
      steering,
      controller: { signal: abortSignal },
    } = active
    const current = limits()
    const state = store.get()
    const bot = state.bots[task.botId]
    if (!bot) throw new Error(strings().harness.unknownBot(task.botId))
    const [first] = store.range(task.id, 1, 1)
    const brief = first?.kind === 'from-bot' ? first.text : ''
    if (task.mobileGrant) {
      const turn = await runTurn({
        store,
        botId: task.botId,
        transcriptId: task.id,
        runId: task.id,
        model,
        system: '只处理用户确认的文字任务，直接返回文字结果。不能调用工具或执行其他操作。',
        messages: [{ role: 'user', content: brief }],
        tools: {},
        steering,
        maxSteps: 1,
        silenceSeconds: current.modelSilenceSeconds,
        abortSignal,
        onPart: (part) => {
          if (part.type === 'steering-message') store.deliverAmendment(task.id, Number(part.id))
          recorder.record(task.id, partChange(part))
        },
        onEntry: (entry) => {
          if (entry.kind === 'bot') recorder.record(task.id, { kind: 'say', text: entry.text, isAgent: false })
        },
        trace: { title: task.title, inputs: [brief], compaction: null },
        onTrace: (trace) => emit({ kind: 'trace', botId: task.botId, trace }),
      })
      return { ...turn, hasToolError: false }
    }
    const mcp = await options.mcp.toolbox(serversOf(bot, options.mcp.configured()))
    const onStatus = (statusText: string) => {
      const current = store.task(task.id)
      if (current?.status !== 'running' || current.isStopRequested) return
      store.saveTask({ ...current, statusText })
      publish(task.botId)
    }
    const codingAgents = await options.codingAgents.found()
    const cliToolRules = await options.cliTools.rules()
    const from =
      task.source.kind === 'routine'
        ? `例行任务「${task.title}」到点了`
        : `来自「${state.bots[task.requestedBy]?.name ?? task.requestedBy}」`
    let hasToolError = false
    const turn = await runTurn({
      store,
      botId: task.botId,
      transcriptId: task.id,
      runId: task.id,
      model,
      system: taskSystem(
        state,
        bot,
        mcp.servers,
        codingAgents,
        cliToolRules,
        bot.flows.find((flow) => flow.id === task.flowId),
        bot.miniApps.find((app) => app.id === task.miniAppId),
        options.isOkrOn(),
      ),
      messages: [{ role: 'user', content: `任务说明（${from}）：\n${brief}` }],
      steering,
      tools: guardedTools(
        active,
        {
          ...mcp.tools,
          ...workTools({ workspace, searchConfig, limits: current, onStatus, codingAgents }),
          ...codingAgentTools({
            installed: codingAgents,
            run: options.codingAgents.run,
            workspace,
            limits: current,
            deadline,
            onStatus,
            progress: {
              onAgent: (agent) => {
                recorder.setAgent(task.id, agent)
                takeUp(task.id, agent.sessionId)
              },
              onEvent: (event) => recorder.record(task.id, cliChange(event)),
              onOutput: () => recorder.record(task.id, null),
              onEnd: (toolCallId, error) =>
                recorder.record(task.id, { kind: 'tool-end', toolCallId, tool: 'run_coding_agent', error }),
            },
          }),
          ...historyTools(store, current),
          ...miniAppTools({ botId: task.botId, store, workspace, emit }),
          ...skillTaskTools({ botId: task.botId, skills: options.skills }),
        },
        (toolCallId) =>
          recorder.record(task.id, {
            kind: 'tool-end',
            toolCallId,
            tool: 'run_command',
            error: strings().harness.tasks.stopFailed,
          }),
        () => {
          if (abortSignal.aborted) return false
          const current = store.task(task.id)
          return current?.status === 'running' && !current.amendments?.some((change) => !change.isDelivered)
        },
      ),
      maxSteps: current.taskSteps,
      silenceSeconds: current.modelSilenceSeconds,
      abortSignal,
      onPart: (part) => {
        if (part.type === 'tool-error') hasToolError = true
        if (part.type === 'steering-message') {
          store.deliverAmendment(task.id, Number(part.id))
          publish(task.botId)
        }
        recorder.record(task.id, partChange(part))
      },
      onEntry: (entry) => {
        if (entry.kind === 'bot') recorder.record(task.id, { kind: 'say', text: entry.text, isAgent: false })
        if (entry.kind === 'tool' && (entry.name === 'write_file' || entry.name === 'edit_file'))
          emit({ kind: 'library', botId: task.botId, library: libraryItems(store, workspace, task.botId) })
      },
      trace: { title: task.title, inputs: [brief], compaction: null },
      onTrace: (trace) => emit({ kind: 'trace', botId: task.botId, trace }),
    })
    return { ...turn, hasToolError }
  }

  function finish(taskId: string, status: 'done' | 'failed', conclusion: Conclusion, run: RunModel | null) {
    const task = store.task(taskId)
    if (task?.status !== 'running') return
    const result = saveResult(task, status, conclusion, run)
    publish(task.botId)
    if (!result) return
    if (!task.mobileGrant) return deliver(task.requestedBy, result)
    const entry = store.append(task.requestedBy, result)
    emit({ kind: 'entry', botId: task.requestedBy, entry })
  }

  function saveResult(
    task: Task,
    status: 'done' | 'failed' | 'interrupted',
    conclusion: Conclusion,
    run: RunModel | null,
  ) {
    const failureReason = status === 'failed' ? conclusion.text : undefined
    const result: TaskResult | undefined = store.get().bots[task.requestedBy]
      ? {
          kind: 'task-result',
          isRoutine: task.source.kind === 'routine',
          ...(task.source.kind === 'routine' && { routineId: task.source.routineId }),
          taskId: task.id,
          title: task.title,
          status: status === 'interrupted' ? 'failed' : status,
          ...conclusion,
          flowId: task.flowId,
          model: run?.name(),
          fallbackFrom: run?.fallbackFrom(),
        }
      : undefined
    store.saveTask({ ...task, status, endedAt: Date.now(), failureReason }, result)
    return result
  }

  /** Stops every task as the app quits or restarts: what a task started must not run on without it. */
  function stopAll() {
    if (isClosing) return
    isClosing = true
    waiting = []
    recorder.stop()
    const pending = []
    const deadline = delay(STOP_TIMEOUT_MS, undefined, { ref: false })
    for (const [id, { controller, processes, unconfirmed }] of running) {
      controller.abort()
      const isManual = controller.signal.reason === 'stopped'
      if (!isManual && !processes.size && !unconfirmed.length) continue
      const exited = Promise.allSettled(processes).then(() => Promise.all(unconfirmed))
      pending.push(
        Promise.race([exited, deadline]).then((exits) => {
          if (exits === undefined) return false
          if (isManual) {
            const task = store.task(id)
            if (task?.status === 'running') saveStop(task)
          }
          return true
        }),
      )
    }
    if (pending.length) return Promise.all(pending).then((results) => results.every(Boolean))
  }

  function stop(taskId: string, reason: 'stopped' | typeof TIMED_OUT = 'stopped') {
    if (isClosing) return
    const task = store.task(taskId)
    if (!task) {
      if (reason === TIMED_OUT) return
      throw new Error(strings().harness.noRunningTask(taskId))
    }
    if (canControlTask(task)) {
      const active = running.get(taskId)
      if (active?.processes.size) store.saveTask({ ...task, isStopRequested: true })
      else if (reason === 'stopped') saveStop(task)
      waiting = waiting.filter((id) => id !== taskId)
      active?.controller.abort(reason)
    }
    publish(task.botId)
  }

  /** Stop a deleted bot's work only once its rows have been removed successfully. */
  function stopDeleted() {
    waiting = waiting.filter((id) => store.task(id))
    for (const [id, { controller }] of running) if (!store.task(id)) controller.abort()
  }

  return { start, startRoutine, amend, stop, stopDeleted, stopAll, startWaiting, process: recorder.process }
}

function steer(steering: Experimental_Steering, text: string, index: number) {
  void steering.steer(`用户更新了任务要求（第 ${index + 1} 次）：\n${text}`, { id: String(index) })
}

export type TaskRunner = ReturnType<typeof createTaskRunner>

export function taskViews(store: Store, botId: string): TaskView[] {
  const recent = store.tasksOf(botId, RECENT_TASKS)
  if (recent.length < RECENT_TASKS || !recent.every(isUnfinished)) return recent.map(taskView)
  return recent.concat(store.olderUnfinished(botId, RECENT_TASKS)).map(taskView)
}

export function taskView(task: Task): TaskView {
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    isStopRequested: task.isStopRequested,
    statusText: task.isStopRequested && task.status === 'running' ? strings().task.now.stopping : task.statusText,
    createdAt: task.createdAt,
    startedAt: task.startedAt,
    deadline: task.deadline,
    heardAt: task.heardAt,
    agent: task.agent,
    continues: task.continues,
    endedAt: task.endedAt ?? null,
    requestedBy: task.requestedBy === task.botId ? null : task.requestedBy,
    isRoutine: task.source.kind === 'routine',
    flowId: task.flowId,
    miniAppId: task.miniAppId,
    model: task.model?.model,
    failureReason: task.failureReason,
    amendments: task.amendments,
  }
}

function resultText(taskId: string, conclusion: { seq: number; text: string }, maxChars: number): Conclusion {
  const { text, seq } = conclusion
  if (text.length <= maxChars) return { text }
  const ref = `${taskId}#${seq}`
  return { text: `${clip(text, maxChars)}…${strings().harness.tasks.resultClipped(text.length, ref)}`, isClipped: true }
}
