// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_LIMITS } from '../shared/limits'
import type { CodingAgentRun } from './runCodingAgent'
import type { CodingAgents } from './codingAgents'
import { type AgentProgress, codingAgentTools } from './codingAgentTools'
import { createWorkspace, type Workspace } from './workspace'

const MINUTE_MS = 60_000
const CLAUDE = { id: 'claude', name: 'Claude Code', canSetEffort: true }
const KIMI = { id: 'kimi', name: 'Kimi Code', canSetEffort: false }
const progressSpy = (): AgentProgress => ({ onAgent: vi.fn(), onEvent: vi.fn(), onOutput: vi.fn(), onEnd: vi.fn() })

let workspace: Workspace
beforeEach(() => {
  workspace = createWorkspace(fs.mkdtempSync(path.join(os.tmpdir(), 'coding-agent-tools-')))
})

function setup(
  deadline: number,
  run = vi.fn<CodingAgents['run']>(async () => ({ text: 'done', sessionId: 's-1' })),
  installed = [CLAUDE],
) {
  const onStatus = vi.fn()
  const progress = progressSpy()
  const tools = codingAgentTools({
    installed,
    run,
    workspace,
    limits: DEFAULT_LIMITS,
    deadline: () => deadline,
    onStatus,
    progress,
  })
  const execute = tools.run_coding_agent?.execute
  if (!execute) throw new Error('run_coding_agent has no execute')
  const call = (input: object) =>
    execute({ agent: 'claude', prompt: 'fix it', dir: '.', ...input }, { toolCallId: 't', messages: [], context: {} })
  return { run, onStatus, progress, call }
}

it('offers no tool when no coding agent is installed', () => {
  const tools = codingAgentTools({
    installed: [],
    run: vi.fn(),
    workspace,
    limits: DEFAULT_LIMITS,
    deadline: () => 0,
    onStatus: () => {},
    progress: progressSpy(),
  })
  expect(tools).toEqual({})
})

it("gives the agent the time left as it starts, with the time a pause put back on the task's clock", async () => {
  vi.useFakeTimers({ now: 0 })
  let deadline = 10 * MINUTE_MS
  const run = vi.fn<CodingAgents['run']>(async () => ({ text: 'done', sessionId: 's-1' }))
  const tools = codingAgentTools({
    installed: [CLAUDE],
    run,
    workspace,
    limits: DEFAULT_LIMITS,
    deadline: () => deadline,
    onStatus: () => {},
    progress: progressSpy(),
  })
  const execute = tools.run_coding_agent?.execute
  if (!execute) throw new Error('run_coding_agent has no execute')
  vi.setSystemTime(9 * MINUTE_MS)
  deadline = 19 * MINUTE_MS
  await execute({ agent: 'claude', prompt: 'fix it', dir: '.' }, { toolCallId: 't', messages: [], context: {} })
  expect(run).toHaveBeenCalledWith(expect.objectContaining({ timeoutMs: 8 * MINUTE_MS }))
  vi.useRealTimers()
})

it("gives the agent the task's time left, less two minutes to write the conclusion, in the library by default", async () => {
  vi.useFakeTimers({ now: 0 })
  const { run, onStatus, call } = setup(10 * MINUTE_MS)
  expect(await call({})).toEqual({ text: 'done', sessionId: 's-1', dir: workspace.root })
  expect(run).toHaveBeenCalledWith(
    expect.objectContaining({ cwd: workspace.root, timeoutMs: 8 * MINUTE_MS, sessionId: null }),
  )
  expect(onStatus).toHaveBeenCalledWith('交给 Claude Code')
  vi.useRealTimers()
})

it('refuses to start an agent when the task is about to time out', async () => {
  const { run, call } = setup(Date.now() + 2 * MINUTE_MS)
  await expect(call({})).rejects.toThrow('任务快到时间上限了')
  expect(run).not.toHaveBeenCalled()
})

it('refuses a directory that does not exist', async () => {
  const { call } = setup(Date.now() + 10 * MINUTE_MS)
  await expect(call({ dir: '/no/such/repo' })).rejects.toThrow('目录不存在：/no/such/repo')
})

it('reports the agent, its session and model, what it does, and when it and its processes have ended', async () => {
  const run = vi.fn(async ({ onEvent }: CodingAgentRun) => {
    onEvent({ kind: 'session', id: 's-1', model: 'claude-fable-5-2' })
    onEvent({ kind: 'action', text: 'Edit a.ts' })
    return { text: 'done', sessionId: 's-1' }
  })
  const { progress, onStatus, call } = setup(Date.now() + 10 * MINUTE_MS, run)
  await call({})
  const agent = { id: 'claude', name: 'Claude Code', dir: workspace.root }
  expect(progress.onAgent).toHaveBeenNthCalledWith(1, { ...agent, model: null, sessionId: null })
  expect(progress.onAgent).toHaveBeenNthCalledWith(2, { ...agent, model: 'claude-fable-5-2', sessionId: 's-1' })
  expect(progress.onEvent).toHaveBeenCalledWith({ kind: 'action', text: 'Edit a.ts' })
  expect(onStatus).toHaveBeenCalledWith('Claude Code：Edit a.ts')
  expect(progress.onEnd).toHaveBeenCalledWith(null)
})

it('reports why the agent ended when it failed or was stopped', async () => {
  const run = vi.fn(async () => {
    throw new Error('Claude Code 被中止。')
  })
  const { progress, call } = setup(Date.now() + 10 * MINUTE_MS, run)
  await expect(call({})).rejects.toThrow('被中止')
  expect(progress.onEnd).toHaveBeenCalledWith('Claude Code 被中止。')
})

it('runs the model and effort it was asked for, and shows that model from the start', async () => {
  const { run, progress, call } = setup(Date.now() + 10 * MINUTE_MS)
  await call({ model: 'opus', effort: 'xhigh' })
  expect(run).toHaveBeenCalledWith(expect.objectContaining({ model: 'opus', effort: 'xhigh' }))
  expect(progress.onAgent).toHaveBeenNthCalledWith(1, expect.objectContaining({ model: 'opus' }))
})

it('refuses an effort for an agent that cannot set one, and names the ones that can', async () => {
  const run = vi.fn<CodingAgents['run']>()
  const { call } = setup(Date.now() + 10 * MINUTE_MS, run, [CLAUDE, KIMI])
  await expect(call({ agent: 'kimi', effort: 'high' })).rejects.toThrow('Kimi Code 不能指定思考强度')
  await expect(call({ agent: 'kimi', effort: 'high' })).rejects.toThrow('claude')
  expect(run).not.toHaveBeenCalled()
})
