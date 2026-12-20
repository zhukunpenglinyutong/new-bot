import { expect, it } from 'vitest'
import type { TaskView } from '../shared/bridge'
import type { TaskProcess, TaskStep } from '../shared/taskProcess'
import { durationLabel, nowText, runnerOf, STALL_AFTER_MS, taskPhase } from './taskPhase'

const NOW = 1_000_000
const task = (patch: Partial<TaskView> = {}): TaskView => ({
  id: 't-1',
  title: '修 bug',
  status: 'running',
  statusText: '',
  createdAt: NOW - 60_000,
  startedAt: NOW - 50_000,
  heardAt: NOW - 1000,
  endedAt: null,
  requestedBy: null,
  isRoutine: false,
  ...patch,
})
const processOf = (...steps: TaskStep[]): TaskProcess => ({ taskId: 't-1', steps, dropped: 0 })
const AGENT = { id: 'claude', name: 'Claude Code', model: 'claude-fable-5-2', sessionId: 's-1', dir: '/repo' }

it('calls a running task stuck once it has said nothing for two minutes', () => {
  expect(taskPhase(task(), undefined, NOW)).toBe('running')
  expect(taskPhase(task({ heardAt: NOW - STALL_AFTER_MS }), undefined, NOW)).toBe('stalled')
})

it('does not call it stuck while a tool of its own runs, which says nothing until it returns', () => {
  const silent = task({ heardAt: NOW - STALL_AFTER_MS })
  const command = { kind: 'tool', at: 0, tool: 'run_command', target: 'npm install', error: null } as const
  expect(taskPhase(silent, processOf({ ...command, endedAt: null }), NOW)).toBe('running')
  expect(taskPhase(silent, processOf({ ...command, endedAt: 5 }), NOW)).toBe('stalled')
  const agent = { kind: 'tool', at: 0, tool: 'run_coding_agent', target: 'claude', endedAt: null, error: null } as const
  expect(taskPhase(silent, processOf(agent), NOW)).toBe('stalled')
})

it('waits longer before calling it stuck when the user chose to wait', () => {
  expect(taskPhase(task({ heardAt: NOW - STALL_AFTER_MS }), undefined, NOW, 2 * STALL_AFTER_MS)).toBe('running')
})

it('says a stopped task is still stopping while its coding agent has not exited', () => {
  const running = processOf({
    kind: 'tool',
    at: 0,
    tool: 'run_coding_agent',
    target: 'claude',
    endedAt: null,
    error: null,
  })
  expect(taskPhase(task({ status: 'stopped' }), running, NOW)).toBe('stopping')
  const exited = processOf({ kind: 'tool', at: 0, tool: 'run_coding_agent', target: 'claude', endedAt: 5, error: null })
  expect(taskPhase(task({ status: 'stopped' }), exited, NOW)).toBe('stopped')
})

it('says a stopped task is stopped once its coding agent had long enough to exit, though no exit was recorded', () => {
  const running = processOf({ kind: 'tool', at: 0, tool: 'run_coding_agent', target: 'c', endedAt: null, error: null })
  expect(taskPhase(task({ status: 'stopped', endedAt: NOW - 60_000 }), running, NOW)).toBe('stopped')
})

it('tells what a running task does now: thinking and how far, the tool it uses, or what it last said', () => {
  const thinking = processOf({ kind: 'thinking', at: 0, endedAt: null, tokens: 15_148, isAgent: true })
  expect(nowText(task(), thinking, 'running', NOW)).toBe('正在思考 · 1.5万 tokens')
  const reading = processOf({ kind: 'tool', at: 0, tool: 'read_file', target: 'a.md', endedAt: null, error: null })
  expect(nowText(task(), reading, 'running', NOW)).toBe('正在读 a.md')
  expect(nowText(task({ statusText: 'Claude Code：Edit a.ts' }), undefined, 'running', NOW)).toBe(
    'Claude Code：Edit a.ts',
  )
  expect(nowText(task(), undefined, 'running', NOW)).toBe('正在启动')
})

it('tells how a task ended and how long it took', () => {
  const done = task({ status: 'done', startedAt: NOW - 125_000, endedAt: NOW })
  expect(nowText(done, undefined, 'done', NOW)).toBe('做完了 · 2:05')
  expect(nowText(task({ heardAt: NOW - 3 * 60_000 }), undefined, 'stalled', NOW)).toBe('3 分钟没有输出')
})

it('writes a long run with its hours', () => {
  expect(durationLabel(3_725_000)).toBe('1:02:05')
  expect(durationLabel(5000)).toBe('0:05')
})

it('names the coding agent and its model as who works on a task, or the app and the model of the bot itself', () => {
  expect(runnerOf(task({ agent: AGENT }), 'deepseek-v4-pro')).toEqual({
    name: 'Claude Code',
    model: 'claude-fable-5-2',
  })
  expect(runnerOf(task(), 'deepseek-v4-pro')).toEqual({ name: 'New Bot', model: 'deepseek-v4-pro' })
  expect(runnerOf(task({ model: 'kimi-k2' }), 'deepseek-v4-pro')).toEqual({ name: 'New Bot', model: 'kimi-k2' })
})
