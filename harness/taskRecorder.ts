import type { HarnessEvent } from '../shared/bridge'
import type { TaskAgent, TaskProcess } from '../shared/taskProcess'
import type { Store } from './store'
import { emptyProcess, endedProcess, isSettled, type ProcessChange, processWith } from './taskProcess'

const FLUSH_MS = 1000 // a step or a sign of life reaches the database and the panel within this

interface RecorderOptions {
  store: Store
  emit: (event: HarnessEvent) => void
  publish: (botId: string) => void // the bot's task list, which shows when each was last heard from
}

/**
 * Keeps what each running task does step by step, and when it was last heard from; both reach the database and the
 * panel about once a second. A coding agent may outlive the task it was stopped with: its end is still recorded.
 */
export function createTaskRecorder({ store, emit, publish }: RecorderOptions) {
  let isStopped = false
  const processes = new Map<string, TaskProcess>()
  const heard = new Map<string, number>()
  const changed = new Set<string>()
  const ended = new Set<string>()
  const timers = new Map<string, NodeJS.Timeout>()

  /** A change to the task's process, or with none a sign of life only. */
  function record(taskId: string, change: ProcessChange | null) {
    if (isStopped) return
    heard.set(taskId, Date.now())
    if (!timers.has(taskId))
      timers.set(
        taskId,
        setTimeout(() => flush(taskId), FLUSH_MS),
      )
    if (!change) return
    const known = processes.get(taskId) ?? (ended.has(taskId) ? undefined : emptyProcess(taskId))
    if (!known) return
    processes.set(taskId, processWith(known, change, Date.now()))
    changed.add(taskId)
  }

  function flush(taskId: string) {
    clearTimeout(timers.get(taskId))
    timers.delete(taskId)
    const task = store.task(taskId)
    if (!task) return forget(taskId)
    const process = processes.get(taskId)
    if (process && changed.delete(taskId)) {
      store.saveProcess(process)
      emit({ kind: 'task-process', botId: task.botId, process })
    }
    const heardAt = heard.get(taskId)
    if (task.status === 'running' && heardAt !== undefined && heardAt !== task.heardAt)
      store.saveTask({ ...task, heardAt })
    publish(task.botId)
    if (ended.has(taskId) && (!process || isSettled(process))) forget(taskId)
  }

  function forget(taskId: string) {
    for (const map of [processes, heard, timers]) map.delete(taskId)
    changed.delete(taskId)
    ended.delete(taskId)
  }

  return {
    record,
    /** The coding agent the task handed work to, once it starts and again when it names its session or model. */
    setAgent(taskId: string, agent: TaskAgent) {
      const task = store.task(taskId)
      if (task?.status === 'running') store.saveTask({ ...task, agent })
      record(taskId, null)
    },
    /** The task's run is over: what was under way ends, but a coding agent only once its processes have. */
    end(taskId: string) {
      ended.add(taskId)
      const process = processes.get(taskId)
      if (process) {
        processes.set(taskId, endedProcess(process, Date.now()))
        changed.add(taskId)
      }
      flush(taskId)
    },
    process: (taskId: string): TaskProcess | null => processes.get(taskId) ?? store.process(taskId) ?? null,
    /** The app quits: nothing more is written. */
    stop() {
      isStopped = true
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
    },
  }
}
