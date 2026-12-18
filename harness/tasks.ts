import { experimental_createSteering, type Experimental_Steering, type ToolSet } from 'ai'
import { type HarnessEvent, isUnfinished, type TaskResult, type TaskView } from '../shared/bridge'
import { type Limits, MESSAGE_MAX_CHARS } from '../shared/limits'
import { strings } from '../shared/strings'
import { newId } from '../shared/newId'
import type { CliTools } from './cliTools'
import type { CodingAgents } from './codingAgents'
import { codingAgentTools } from './codingAgentTools'
import type { PlatformDelegate } from './delegations'
import { describeError, NoKeyError } from './describeError'
import { historyTools } from './historyTools'
import { libraryItems } from './library'
import { type Mcp, serversOf } from './mcp'
import { miniAppTools } from './miniApps'
import { taskSystem } from './prompt'
import { cliChange, partChange } from './taskProcess'
import { createTaskRecorder } from './taskRecorder'
import { type ModelChoices, type ModelObject, type RunModel, runModel } from './runModel'
import type { Skills } from './skills'
import { skillTaskTools } from './skillTools'
import type { Store } from './store'
import { clip } from './textWindow'
import { runTurn } from './turn'
import type { EntryInput, Task } from './types'
import { workTools } from './workTools'
import type { Workspace } from './workspace'

type Conclusion = Pick<TaskResult, 'text' | 'isClipped'>

export const RECENT_TASKS = 20
const TIMED_OUT = 'timed-out'

interface TaskRunnerOptions {
  store: Store
  workspace: Workspace
  getModel: () => ModelObject | null // the main model
  models: ModelChoices
  searchKey: () => string | null
  mcp: Mcp
  codingAgents: CodingAgents
  cliTools: CliTools
  skills: Skills
  emit: (event: HarnessEvent) => void
  deliver: (botId: string, input: EntryInput) => void
  limits: () => Limits
  isOkrOn: () => boolean
  platform: PlatformDelegate | null // the platform plugin's delegation runner; null while the plugin is not installed
}

type NewTask = Pick<Task, 'botId' | 'requestedBy' | 'source' | 'title' | 'flowId' | 'miniAppId' | 'model'> & {
  brief: string
}

/** Runs tasks in the background, a few at a time; each hands its conclusion to the chat that started it. */
export function createTaskRunner(options: TaskRunnerOptions) {
  const { store, workspace, getModel, searchKey, emit, deliver, limits, platform } = options
  interface Running {
    controller: AbortController
    steering: Experimental_Steering
    timer: ReturnType<typeof setTimeout>
    deadline: number
    remainingMs: number
  }
  const running = new Map<string, Running>()
  let waiting: string[] = []
  const publish = (botId: string) => emit({ kind: 'tasks', botId, tasks: taskViews(store, botId) })
  const recorder = createTaskRecorder({ store, emit, publish })
  for (const result of store.pendingResults()) {
    const botId = store.task(result.taskId)?.requestedBy
    if (botId && store.get().bots[botId]) store.append(botId, result)
  }
  for (const task of store.unfinishedTasks()) {
    if (task.source.kind === 'platform') {
      store.saveTask({ ...task, status: 'interrupted', endedAt: Date.now() })
      platform?.taskInterrupted(task)
    } else {
      const words = strings().harness.tasks
      const text = task.amendments?.some((item) => !item.isDelivered)
        ? [words.interrupted, words.notDelivered].join('\n')
        : words.interrupted
      const result = saveResult(task, 'interrupted', { text }, null)
      if (result) store.append(task.requestedBy, result)
    }
  }

  function start({ brief, ...fields }: NewTask): Task {
    const status = running.size < limits().runningTasks ? 'running' : 'waiting'
    const bot = store.get().bots[fields.botId]
    const flow = bot?.flows.find((candidate) => candidate.id === fields.flowId)
    const model = fields.model ?? flow?.model ?? bot?.taskModel
    const task: Task = { ...fields, model, id: newId('t'), status, statusText: '', createdAt: Date.now() }
    store.saveTask(task)
    store.append(task.id, { kind: 'from-bot', from: task.requestedBy, text: brief })
    publish(task.botId)
    if (status === 'running') launch(task)
    else waiting = [...waiting, task.id]
    return task
  }

  function startRoutine(botId: string, routineId: string) {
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
    if (!task || task.botId !== botId || !isUnfinished(task)) throw new Error(strings().harness.noRunningTask(taskId))
    const previous = task.amendments ?? []
    if (previous.length !== revision) throw new Error(strings().harness.tasks.revisionChanged)
    if (previous.reduce((size, change) => size + change.text.length, text.length) > MESSAGE_MAX_CHARS)
      throw new Error(strings().harness.tasks.tooManyChanges)
    store.saveTask({ ...task, amendments: [...previous, { text, isDelivered: false }] })
    const active = running.get(taskId)
    if (active) steer(active.steering, text, revision)
    publish(botId)
  }

  function launch(waited: Task): Task {
    const controller = new AbortController()
    const steering = experimental_createSteering()
    waited.amendments?.forEach((change, index) => steer(steering, change.text, index))
    const startedAt = Date.now()
    const limitMs = limits().taskTimeoutMinutes * 60_000
    const deadline = startedAt + limitMs
    const task: Task = { ...waited, startedAt, deadline, heardAt: startedAt }
    const clock: Running = {
      controller,
      steering,
      deadline,
      remainingMs: limitMs,
      timer: setTimeout(() => controller.abort(TIMED_OUT), limitMs),
    }
    running.set(task.id, clock)
    store.saveTask(task)
    publish(task.botId)
    work(task, controller.signal, clock)
      .finally(() => {
        clearTimeout(clock.timer)
        running.delete(task.id)
        recorder.end(task.id)
        startWaiting()
      })
      .catch((error: unknown) => console.error('task bookkeeping failed:', error))
    return task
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

  /** 等发起方答复时暂停超时计时：等人的时间不算任务的账，答复回来（或超时）接着算。 */
  const pauseTimeout = (taskId: string) => {
    const clock = running.get(taskId)
    if (!clock) return
    clearTimeout(clock.timer)
    clock.remainingMs = Math.max(1_000, clock.deadline - Date.now())
  }

  const resumeTimeout = (taskId: string) => {
    const clock = running.get(taskId)
    if (!clock) return
    clock.deadline = Date.now() + clock.remainingMs
    clearTimeout(clock.timer)
    clock.timer = setTimeout(() => clock.controller.abort(TIMED_OUT), clock.remainingMs)
    updateRunning(taskId, { deadline: clock.deadline })
  }

  /** Starts waiting tasks while there is room: when one ends, and when the limit is raised. */
  function startWaiting() {
    while (running.size < limits().runningTasks) {
      const [id, ...rest] = waiting
      if (!id) return
      waiting = rest
      const task = store.task(id)
      if (task?.status !== 'waiting') continue
      const started = launch({ ...task, status: 'running' })
      platform?.taskStarted(started)
    }
  }

  async function work(task: Task, abortSignal: AbortSignal, clock: Running) {
    const main = getModel()
    const run = main && runModel(main, task.model, options.models)
    try {
      if (!run) throw new NoKeyError()
      const { closing, finishReason } = await runTask(task, run, abortSignal, clock)
      if (abortSignal.aborted) return endAborted(task.id, abortSignal, run)
      if (store.task(task.id)?.amendments?.some((change) => !change.isDelivered))
        return finish(task.id, 'failed', { text: strings().harness.tasks.notDelivered }, run)
      if (finishReason === 'tool-calls') return finish(task.id, 'failed', { text: outOfSteps(task.id) }, run)
      const hasWords = closing !== undefined && /[\p{L}\p{N}]/u.test(closing.text)
      if (!hasWords) return finish(task.id, 'failed', { text: strings().harness.tasks.noConclusion }, run)
      finish(task.id, 'done', resultText(task.id, closing, limits().taskResultChars), run)
    } catch (error) {
      if (abortSignal.aborted) return endAborted(task.id, abortSignal, run)
      finish(task.id, 'failed', { text: clip(describeError(error).message, limits().taskResultChars) }, run)
    }
  }

  function endAborted(taskId: string, abortSignal: AbortSignal, run: RunModel | null) {
    if (abortSignal.reason === TIMED_OUT) finish(taskId, 'failed', { text: strings().harness.tasks.timedOut }, run)
  }

  function outOfSteps(taskId: string): string {
    const lastStatus = store.task(taskId)?.statusText
    return strings().harness.tasks.outOfSteps(lastStatus)
  }

  async function runTask(task: Task, model: RunModel, abortSignal: AbortSignal, clock: Running) {
    const current = limits()
    const state = store.get()
    const bot = state.bots[task.botId]
    if (!bot) throw new Error(strings().harness.unknownBot(task.botId))
    const mcp = await options.mcp.toolbox(serversOf(bot, options.mcp.configured()))
    const onStatus = (statusText: string) => {
      const current = store.task(task.id)
      if (current?.status !== 'running') return
      store.saveTask({ ...current, statusText })
      publish(task.botId)
    }
    const codingAgents = await options.codingAgents.found()
    const cliToolRules = await options.cliTools.rules()
    const fromPlatform = task.source.kind === 'platform' ? task.source : undefined
    const work = workTools({ workspace, searchKey, limits: current, onStatus, codingAgents })
    // 平台任务的工具面收窄是自动受理下唯一的硬注入缓解：默认去 run_command / fetch_url，和同样能在用户电脑上执行命令的编程 Agent
    const allowed = !(fromPlatform && platform && !platform.commandsAllowedFor(task.botId))
    const { run_command, fetch_url, ...rest } = work
    void run_command
    void fetch_url
    const tools = allowed ? work : rest
    const [first] = store.range(task.id, 1, 1)
    const brief = first?.kind === 'from-bot' ? first.text : ''
    const from =
      task.source.kind === 'routine'
        ? `例行任务「${task.title}」到点了`
        : task.source.kind === 'platform'
          ? `来自平台同事「${task.source.fromUserName}」的委派`
          : `来自「${state.bots[task.requestedBy]?.name ?? task.requestedBy}」`
    return runTurn({
      store,
      botId: task.botId,
      transcriptId: task.id,
      runId: task.id,
      model,
      system: taskSystem(
        state,
        bot,
        mcp.servers,
        allowed ? codingAgents : [],
        allowed ? cliToolRules : [],
        bot.flows.find((flow) => flow.id === task.flowId),
        bot.miniApps.find((app) => app.id === task.miniAppId),
        options.isOkrOn(),
        fromPlatform,
        allowed,
      ),
      messages: [{ role: 'user', content: `任务说明（${from}）：\n${brief}` }],
      steering: clock.steering,
      tools: guardedTools(
        {
          ...mcp.tools,
          ...tools,
          ...(allowed
            ? codingAgentTools({
                installed: codingAgents,
                run: options.codingAgents.run,
                workspace,
                limits: current,
                deadline: () => clock.deadline,
                onStatus,
                progress: {
                  onAgent: (agent) => {
                    recorder.setAgent(task.id, agent)
                    takeUp(task.id, agent.sessionId)
                  },
                  onEvent: (event) => recorder.record(task.id, cliChange(event)),
                  onOutput: () => recorder.record(task.id, null),
                  onEnd: (error) => recorder.record(task.id, { kind: 'tool-end', tool: 'run_coding_agent', error }),
                },
              })
            : {}),
          ...platform?.taskTools(task),
          ...historyTools(store, current),
          ...miniAppTools({ botId: task.botId, store, workspace, emit }),
          ...skillTaskTools({ botId: task.botId, skills: options.skills }),
        },
        () => {
          const current = store.task(task.id)
          return (
            !abortSignal.aborted &&
            current?.status === 'running' &&
            !current.amendments?.some((change) => !change.isDelivered)
          )
        },
      ),
      maxSteps: current.taskSteps,
      silenceSeconds: current.modelSilenceSeconds,
      abortSignal,
      onPart: (part) => {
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
  }

  function updateRunning(taskId: string, patch: Partial<Task>): Task | undefined {
    const task = store.task(taskId)
    if (task?.status !== 'running') return undefined
    const next = { ...task, ...patch }
    store.saveTask(next)
    publish(next.botId)
    if (patch.statusText !== undefined) platform?.taskStatus(taskId, patch.statusText)
    return next
  }

  function finish(taskId: string, status: 'done' | 'failed', conclusion: Conclusion, run: RunModel | null) {
    const task = store.task(taskId)
    if (task?.status !== 'running') return
    // 平台任务的结论由 platform.taskFinished 上报，发布 bot 那边的投递走 deliverDelegationResult，不进 TaskResult
    if (task.source.kind === 'platform') {
      const failureReason = status === 'failed' ? conclusion.text : undefined
      const ended = updateRunning(taskId, { status, endedAt: Date.now(), failureReason })
      if (ended) platform?.taskFinished(taskId, status, conclusion.text)
      return
    }
    const result = saveResult(task, status, conclusion, run)
    publish(task.botId)
    if (result) deliver(task.requestedBy, result)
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
    waiting = []
    recorder.stop()
    for (const clock of running.values()) clock.controller.abort()
  }

  function stop(taskId: string) {
    const task = store.task(taskId)
    if (!task) throw new Error(strings().harness.noRunningTask(taskId))
    if (isUnfinished(task)) {
      const stopped: Task = { ...task, status: 'stopped', endedAt: Date.now() }
      store.saveTask(stopped)
      platform?.taskStopped(stopped)
      waiting = waiting.filter((id) => id !== taskId)
      running.get(taskId)?.controller.abort()
    }
    publish(task.botId)
  }

  /** Stop a deleted bot's work only once its rows have been removed successfully. */
  function stopDeleted() {
    waiting = waiting.filter((id) => store.task(id))
    for (const [id, clock] of running) if (!store.task(id)) clock.controller.abort()
  }

  return {
    start,
    startRoutine,
    amend,
    stop,
    stopDeleted,
    stopAll,
    startWaiting,
    pauseTimeout,
    resumeTimeout,
    process: recorder.process,
  }
}

function steer(steering: Experimental_Steering, text: string, index: number) {
  void steering.steer(`用户更新了任务要求（第 ${index + 1} 次）：\n${text}`, { id: String(index) })
}

function guardedTools(tools: ToolSet, canRun: () => boolean): ToolSet {
  function guard(tool: ToolSet[string]): ToolSet[string] {
    const execute = tool.execute
    if (!execute) return tool
    return {
      ...tool,
      execute(input, options) {
        if (!canRun()) throw new Error(strings().harness.tasks.changed)
        return execute(input, options)
      },
    }
  }
  return Object.fromEntries(Object.entries(tools).map(([name, tool]) => [name, guard(tool)]))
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
    statusText: task.statusText,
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
