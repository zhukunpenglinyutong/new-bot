import { expect, it } from 'vitest'
import type { TaskProcess } from '../shared/taskProcess'
import {
  cliChange,
  emptyProcess,
  endedProcess,
  isSettled,
  partChange,
  type ProcessChange,
  processWith,
} from './taskProcess'

const fold = (changes: ProcessChange[], process: TaskProcess = emptyProcess('t-1')) =>
  changes.reduce((next, change, index) => processWith(next, change, 1000 + index), process)

it('records a tool call when it starts and ends it with its result', () => {
  const process = fold([
    { kind: 'tool-call', toolCallId: 'c', tool: 'read_file', target: 'a.md' },
    { kind: 'tool-end', toolCallId: 'c', tool: 'read_file', error: null },
  ])
  expect(process.steps).toEqual([
    { kind: 'tool', toolCallId: 'c', at: 1000, tool: 'read_file', target: 'a.md', endedAt: 1001, error: null },
  ])
})

it('keeps a failed stop on the right command when two are running in parallel', () => {
  const process = fold([
    { kind: 'tool-call', toolCallId: 'a', tool: 'run_command', target: 'first' },
    { kind: 'tool-call', toolCallId: 'b', tool: 'run_command', target: 'second' },
    { kind: 'tool-end', toolCallId: 'a', tool: 'run_command', error: 'still running' },
    { kind: 'tool-end', toolCallId: 'b', tool: 'run_command', error: null },
  ])
  expect(process.steps).toMatchObject([
    { target: 'first', error: 'still running' },
    { target: 'second', error: null },
  ])
})

it('keeps why a tool call failed', () => {
  const process = fold([
    { kind: 'tool-call', toolCallId: 'c', tool: 'fetch_url', target: 'https://a.com' },
    { kind: 'tool-end', toolCallId: 'c', tool: 'fetch_url', error: '网络断了' },
  ])
  expect(process.steps[0]).toMatchObject({ endedAt: 1001, error: '网络断了' })
})

it('counts on one thinking step while it thinks, and ends it once anything else happens', () => {
  const process = fold([
    { kind: 'thinking', isAgent: true, tokens: 100 },
    { kind: 'thinking', isAgent: true, tokens: 900 },
    { kind: 'action', text: 'Edit a.ts' },
  ])
  expect(process.steps).toEqual([
    { kind: 'thinking', at: 1000, endedAt: 1002, tokens: 900, isAgent: true },
    { kind: 'action', at: 1002, text: 'Edit a.ts' },
  ])
})

it('joins the pieces of what the coding agent writes into one paragraph', () => {
  const process = fold([
    { kind: 'say-piece', text: '先看' },
    { kind: 'say-piece', text: '代码' },
    { kind: 'action', text: 'Read a.ts' },
    { kind: 'say-piece', text: '改好了' },
  ])
  expect(process.steps.map((step) => (step.kind === 'say' ? step.text : step.kind))).toEqual([
    '先看代码',
    'action',
    '改好了',
  ])
})

it('leaves out empty paragraphs', () => {
  expect(fold([{ kind: 'say', text: '  ', isAgent: false }]).steps).toEqual([])
})

it('keeps the latest steps of a long run and counts the ones it left out', () => {
  const changes = Array.from({ length: 305 }, (_, index): ProcessChange => ({ kind: 'action', text: `step ${index}` }))
  const process = fold(changes)
  expect(process.steps).toHaveLength(300)
  expect(process.steps[0]).toMatchObject({ text: 'step 5' })
  expect(process.dropped).toBe(5)
})

it('ends what was still under way when the run ends', () => {
  const process = endedProcess(
    fold([
      { kind: 'tool-call', toolCallId: 'c', tool: 'run_command', target: 'npm test' },
      { kind: 'thinking', isAgent: false, tokens: null },
    ]),
    5000,
  )
  expect(process.steps.map((step) => ('endedAt' in step ? step.endedAt : null))).toEqual([5000, 5000])
  expect(isSettled(process)).toBe(true)
})

it('leaves a coding agent running until its processes have ended, after the task that was stopped', () => {
  const stopped = endedProcess(
    fold([{ kind: 'tool-call', toolCallId: 'c', tool: 'run_coding_agent', target: 'claude' }]),
    5000,
  )
  expect(isSettled(stopped)).toBe(false)
  const exited = processWith(
    stopped,
    { kind: 'tool-end', toolCallId: 'c', tool: 'run_coding_agent', error: 'Claude Code 被中止。' },
    6000,
  )
  expect(isSettled(exited)).toBe(true)
  expect(exited.steps[0]).toMatchObject({ endedAt: 6000 })
})

it('reads the tool calls, the thinking and the results of the model stream', () => {
  expect(partChange({ type: 'reasoning-start', id: 'r' })).toEqual({ kind: 'thinking', isAgent: false, tokens: null })
  expect(
    partChange({ type: 'tool-call', toolCallId: 'c', toolName: 'write_file', input: { path: 'a/日报.md' } }),
  ).toEqual({ kind: 'tool-call', toolCallId: 'c', tool: 'write_file', target: '日报.md' })
  expect(
    partChange({
      type: 'tool-call',
      toolCallId: 'c',
      toolName: 'run_coding_agent',
      input: { agent: 'claude', prompt: '修 bug', dir: '/repo' },
    }),
  ).toEqual({ kind: 'tool-call', toolCallId: 'c', tool: 'run_coding_agent', target: 'claude' })
  expect(
    partChange({ type: 'tool-error', toolCallId: 'c', toolName: 'fetch_url', input: {}, error: new Error('断了') }),
  ).toEqual({ kind: 'tool-end', toolCallId: 'c', tool: 'fetch_url', error: 'Error: 断了' })
  expect(partChange({ type: 'text-delta', id: 't', text: '好' })).toBeNull()
})

it('reads what the coding agent did, wrote and thought', () => {
  expect(cliChange({ kind: 'action', text: 'Edit a.ts' })).toEqual({ kind: 'action', text: 'Edit a.ts' })
  expect(cliChange({ kind: 'reply', text: '好了' })).toEqual({ kind: 'say', text: '好了', isAgent: true })
  expect(cliChange({ kind: 'delta', text: '好' })).toEqual({ kind: 'say-piece', text: '好' })
  expect(cliChange({ kind: 'thinking', tokens: 40 })).toEqual({ kind: 'thinking', isAgent: true, tokens: 40 })
  expect(cliChange({ kind: 'session', id: 's-1' })).toBeNull()
})
