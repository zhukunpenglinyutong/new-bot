import type { TextStreamPart, ToolSet } from 'ai'
import { z } from 'zod'
import type { TaskProcess, TaskStep } from '../shared/taskProcess'
import { actionTarget, type CliEvent } from './codingAgentCli'
import { clip } from './textWindow'

const MAX_STEPS = 300
const SAY_CHARS = 600
const TARGET_CHARS = 160
const ERROR_CHARS = 300

/** Something a running task did, from its model's stream or from the coding agent it handed work to. */
export type ProcessChange =
  | { kind: 'thinking'; isAgent: boolean; tokens: number | null } // started thinking, or got further
  | { kind: 'tool-call'; toolCallId: string; tool: string; target: string | null }
  | { kind: 'tool-end'; toolCallId: string; tool: string; error: string | null }
  | { kind: 'say'; text: string; isAgent: boolean } // a whole paragraph
  | { kind: 'say-piece'; text: string } // a piece of what the coding agent is writing
  | { kind: 'action'; text: string }

export const emptyProcess = (taskId: string): TaskProcess => ({ taskId, steps: [], dropped: 0 })

/** The process with one change folded in at `now`: thinking under way ends once anything else happens. */
export function processWith(process: TaskProcess, change: ProcessChange, now: number): TaskProcess {
  const last = process.steps.at(-1)
  switch (change.kind) {
    case 'thinking':
      if (last?.kind === 'thinking' && last.endedAt === null && last.isAgent === change.isAgent)
        return withLast(process, { ...last, tokens: change.tokens ?? last.tokens })
      return added(process, { ...change, at: now, endedAt: null }, now)
    case 'tool-call': {
      const target = change.target && clip(change.target, TARGET_CHARS)
      return added(
        process,
        { kind: 'tool', at: now, toolCallId: change.toolCallId, tool: change.tool, target, endedAt: null, error: null },
        now,
      )
    }
    case 'tool-end':
      return toolEnded(thoughtOut(process, now), change, now)
    case 'say':
      if (!change.text.trim()) return process
      return added(
        process,
        { kind: 'say', at: now, text: clip(change.text.trim(), SAY_CHARS), isAgent: change.isAgent },
        now,
      )
    case 'say-piece':
      if (last?.kind === 'say' && last.isAgent)
        return withLast(process, { ...last, text: clip(last.text + change.text, SAY_CHARS) })
      if (!change.text.trim()) return process
      return added(process, { kind: 'say', at: now, text: clip(change.text, SAY_CHARS), isAgent: true }, now)
    case 'action':
      return added(process, { kind: 'action', at: now, text: clip(change.text, TARGET_CHARS) }, now)
    default:
      return change satisfies never
  }
}

/**
 * The process of a run that is over: what was still under way ends with it, except a coding agent's run, which ends
 * once its processes have; a stopped task gets there a moment after it was stopped.
 */
export function endedProcess(process: TaskProcess, now: number): TaskProcess {
  const steps = process.steps.map((step) => (isUnderWay(step) && !isAgentRun(step) ? { ...step, endedAt: now } : step))
  return { ...process, steps }
}

/** Nothing of it is still under way. */
export const isSettled = (process: TaskProcess) => !process.steps.some(isUnderWay)

const isUnderWay = (step: TaskStep) => (step.kind === 'tool' || step.kind === 'thinking') && step.endedAt === null
const isAgentRun = (step: TaskStep) => step.kind === 'tool' && step.tool === 'run_coding_agent'

/** What a part of the model's stream adds to the process; null for the parts it leaves out. */
export function partChange(part: TextStreamPart<ToolSet>): ProcessChange | null {
  switch (part.type) {
    case 'reasoning-start':
      return { kind: 'thinking', isAgent: false, tokens: null }
    case 'tool-call':
      return {
        kind: 'tool-call',
        toolCallId: part.toolCallId,
        tool: part.toolName,
        target: targetOf(part.toolName, part.input),
      }
    case 'tool-result':
      return { kind: 'tool-end', toolCallId: part.toolCallId, tool: part.toolName, error: null }
    case 'tool-error':
      return {
        kind: 'tool-end',
        toolCallId: part.toolCallId,
        tool: part.toolName,
        error: clip(String(part.error), ERROR_CHARS),
      }
    default: // its paragraphs come recorded, whole; the rest is no step of its own
      return null
  }
}

/** What an event of a coding agent adds to the process; null for the ones it leaves out. */
export function cliChange(event: CliEvent): ProcessChange | null {
  switch (event.kind) {
    case 'action':
      return { kind: 'action', text: event.text }
    case 'reply':
      return { kind: 'say', text: event.text, isAgent: true }
    case 'delta':
      return { kind: 'say-piece', text: event.text }
    case 'thinking':
      return { kind: 'thinking', isAgent: true, tokens: event.tokens }
    case 'session': // the task's agent says it
    case 'result': // the tool call ends with it
    case 'error':
      return null
    default:
      return event satisfies never
  }
}

const CodingAgentInput = z.object({ agent: z.string() })
const StatusInput = z.object({ text: z.string() })

// a coding agent's run is told by which agent it is, not by its directory or prompt; a status by what it says
function targetOf(tool: string, input: unknown): string | null {
  if (tool === 'run_coding_agent') return CodingAgentInput.safeParse(input).data?.agent ?? null
  if (tool === 'set_status') return StatusInput.safeParse(input).data?.text ?? null
  return actionTarget(input)
}

function added(process: TaskProcess, step: TaskStep, now: number): TaskProcess {
  const steps = [...thoughtOut(process, now).steps, step]
  const dropped = Math.max(0, steps.length - MAX_STEPS)
  return { ...process, steps: steps.slice(dropped), dropped: process.dropped + dropped }
}

function thoughtOut(process: TaskProcess, now: number): TaskProcess {
  const last = process.steps.at(-1)
  if (last?.kind !== 'thinking' || last.endedAt !== null) return process
  return withLast(process, { ...last, endedAt: now })
}

function toolEnded(
  process: TaskProcess,
  { toolCallId, tool, error }: Extract<ProcessChange, { kind: 'tool-end' }>,
  now: number,
) {
  const index = process.steps.findLastIndex(
    (step) => step.kind === 'tool' && step.toolCallId === toolCallId && step.tool === tool && step.endedAt === null,
  )
  const step = process.steps[index]
  if (step?.kind !== 'tool') return process
  return { ...process, steps: process.steps.with(index, { ...step, endedAt: now, error }) }
}

function withLast(process: TaskProcess, step: TaskStep): TaskProcess {
  return { ...process, steps: [...process.steps.slice(0, -1), step] }
}
