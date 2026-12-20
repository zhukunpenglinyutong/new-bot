import { isUnfinished, type TaskView } from '../shared/bridge'
import { locale } from '../shared/language'
import { strings } from '../shared/strings'
import type { TaskProcess } from '../shared/taskProcess'

export const STALL_AFTER_MS = 2 * 60_000 // a coding agent deep in thought still reports every few seconds
export const QUIET_AFTER_MS = 10_000
// a coding agent told to stop is killed outright within seconds; past this, the app quit before it could see it exit
const STOPPING_MAX_MS = 15_000

/** Where a task stands: at work, held up, or over and how. */
export type TaskPhase = 'waiting' | 'running' | 'stalled' | 'stopping' | 'stopped' | 'interrupted' | 'done' | 'failed'

/** Where a task stands at `now`; stallAfterMs: how long it may say nothing before it is called stuck. */
export function taskPhase(
  task: TaskView,
  process: TaskProcess | undefined,
  now: number,
  stallAfterMs = STALL_AFTER_MS,
): TaskPhase {
  switch (task.status) {
    case 'waiting':
      return 'waiting'
    case 'running':
      return silenceOf(task, now) >= stallAfterMs && !isInQuietTool(process) ? 'stalled' : 'running'
    case 'stopped':
      return process && isAgentExiting(process) && now - (task.endedAt ?? now) < STOPPING_MAX_MS
        ? 'stopping'
        : 'stopped'
    case 'interrupted':
    case 'done':
    case 'failed':
      return task.status
    default:
      return task.status satisfies never
  }
}

export function amendmentStatus(task: TaskView, isDelivered: boolean): string {
  const words = strings().task.amendments
  if (isDelivered) return words.delivered
  return isUnfinished(task) ? words.pending : words.missed
}

export const isGoing = (phase: TaskPhase) => phase === 'running' || phase === 'stalled'

/** How long since it last gave a sign of life. */
export const silenceOf = (task: TaskView, now: number) =>
  Math.max(0, now - (task.heardAt ?? task.startedAt ?? task.createdAt))

/** How long it has run: from when it began to when it ended, or to now; nothing while it waits. */
export function tookOf(task: TaskView, now: number): number {
  if (task.status === 'waiting') return 0
  return Math.max(0, (task.endedAt ?? now) - (task.startedAt ?? task.createdAt))
}

/** "0:05", "2:05", "1:02:05". */
export function durationLabel(ms: number): string {
  const seconds = Math.floor(ms / 1000)
  const pad = (value: number) => String(value).padStart(2, '0')
  const [hours, minutes, rest] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
  return hours ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${minutes}:${pad(rest)}`
}

/** A token count at a glance: 15.1K, 1.5万. */
export const tokensLabel = (tokens: number) =>
  new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(tokens)

/** What it is doing now, in a line: for its row, the island and its live view. */
export function nowText(task: TaskView, process: TaskProcess | undefined, phase: TaskPhase, now: number): string {
  const words = strings().task.now
  switch (phase) {
    case 'waiting':
      return words.waiting
    case 'running':
      return runningText(task, process)
    case 'stalled':
      return words.stalled(Math.floor(silenceOf(task, now) / 60_000))
    case 'stopping':
      return words.stopping
    case 'stopped':
      return words.stopped(durationLabel(tookOf(task, now)))
    case 'interrupted':
      return words.interrupted
    case 'done':
      return words.done(durationLabel(tookOf(task, now)))
    case 'failed':
      return words.failed(task.failureReason ?? '')
    default:
      return phase satisfies never
  }
}

/** Who does the work and on what model: the coding agent it handed it to, or the bot itself on its task model. */
export function runnerOf(task: TaskView, mainModel: string | null): { name: string; model: string | null } {
  if (task.agent) return { name: task.agent.name, model: task.agent.model }
  return { name: strings().task.self, model: task.model ?? mainModel }
}

// thinking and how far, or the tool it is using; else what it last said it was doing
function runningText(task: TaskView, process: TaskProcess | undefined): string {
  const words = strings().task.now
  const last = process?.steps.at(-1)
  if (last?.kind === 'thinking' && last.endedAt === null)
    return last.tokens === null ? words.thinking : words.thinkingTokens(tokensLabel(last.tokens))
  const verb = last?.kind === 'tool' && last.endedAt === null ? strings().task.verb(last.tool) : undefined
  if (verb && last?.kind === 'tool' && last.target) return words.tool(verb, last.target)
  return task.statusText || words.starting
}

// a command, a fetch or an MCP tool says nothing until it returns, and its own time limit ends it; a coding agent talks
const isInQuietTool = (process: TaskProcess | undefined) =>
  process?.steps.some((step) => step.kind === 'tool' && step.tool !== 'run_coding_agent' && step.endedAt === null) ??
  false

// stopped, its coding agent was asked to exit and has not yet: it is ended for good within seconds
const isAgentExiting = (process: TaskProcess) =>
  process.steps.some((step) => step.kind === 'tool' && step.tool === 'run_coding_agent' && step.endedAt === null)
