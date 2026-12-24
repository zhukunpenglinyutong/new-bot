// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { simulateReadableStream } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { HarnessEvent } from '../shared/bridge'
import type { FollowUp, FollowUpCondition } from '../shared/collaboration'
import { DEFAULT_LIMITS } from '../shared/limits'
import { createSkills } from './skills'
import { createStore, type Store } from './store'
import { createTaskRunner } from './tasks'
import { createWorkspace } from './workspace'

const release = { kind: 'github-release', repository: 'example/project', tag: 'v1.0.3' } as const
const published = { tag_name: release.tag, draft: false, prerelease: false, published_at: '2020-12-24T00:00:00Z' }
const due = { kind: 'time', at: 1 } as const
const request = vi.fn<typeof fetch>()
let dir: string
let store: Store
let events: HarnessEvent[]
const emit = (event: HarnessEvent) => events.push(event)

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'follow-ups-'))
  store = createStore(path.join(dir, 'app.db'))
  store.syncRoster([
    { id: 'chief', name: 'CEO' },
    { id: 'publisher', name: '发版专员' },
  ])
  store.append('chief', { kind: 'user', text: '发布后让发版专员清理 worktree。' })
  events = []
  vi.stubGlobal('fetch', request.mockReset())
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  store.close()
  fs.rmSync(dir, { recursive: true, force: true })
})

function save(condition: FollowUpCondition, status: FollowUp['status'] = 'waiting', id = 'c1') {
  const item = {
    kind: 'follow-up',
    id,
    from: 'chief',
    to: 'publisher',
    sourceSeq: 1,
    createdAt: 1,
    updatedAt: 1,
    title: '发版收尾',
    request: '确认工作区干净再处理。',
    condition,
    status,
  } as const
  store.collaborations.save(item)
  return item
}

function setup(runningTasks: number | (() => number) = 0, model: MockLanguageModelV4 | null = null) {
  return createTaskRunner({
    store,
    workspace: createWorkspace(path.join(dir, 'library')),
    getModel: () => model,
    models: { accounts: () => [], listModels: async () => [], modelOf: () => null },
    searchConfig: () => null,
    mcp: { configured: () => [], toolbox: async () => ({ servers: [], tools: {} }) },
    codingAgents: { installed: () => [], found: async () => [], run: async () => ({ text: '', sessionId: null }) },
    cliTools: { rules: async () => [] },
    skills: createSkills({ dir: path.join(dir, 'skills'), store, emit }),
    emit,
    deliver: () => {},
    limits: () => ({
      ...DEFAULT_LIMITS,
      runningTasks: typeof runningTasks === 'number' ? runningTasks : runningTasks(),
    }),
    isOkrOn: () => false,
  })
}

it('never checks an unapproved, declined or cancelled condition', async () => {
  save(release, 'pending')
  save(due, 'declined', 'c2')
  save(due, 'cancelled', 'c3')
  await setup().checkFollowUps()
  expect(request).not.toHaveBeenCalled()
  expect(store.unfinishedTasks()).toEqual([])
})

it('starts a timed task once for the designated bot, even if its deadline passed while offline', async () => {
  const startsAt = Date.now() + 2_000
  save({ kind: 'time', at: startsAt })
  const runner = setup()
  await runner.checkFollowUps()
  expect(store.unfinishedTasks()).toEqual([])
  store.close()
  store = createStore(path.join(dir, 'app.db'))
  vi.setSystemTime(startsAt + 30_000)
  const reopened = setup()
  await Promise.all([reopened.checkFollowUps(), reopened.checkFollowUps()])
  const [task] = store.unfinishedTasks()
  expect(store.unfinishedTasks()).toMatchObject([{ requestedBy: 'chief', botId: 'publisher', title: '发版收尾' }])
  expect(store.range(task.id, 1, 1)[0]).toMatchObject({ text: expect.stringContaining('确认工作区干净再处理。') })
  expect(store.collaborations.get('c1')).toMatchObject({ status: 'running', taskId: task.id })
  expect(events).toContainEqual({ kind: 'collaborations', botId: 'chief' })
  expect(events).toContainEqual({ kind: 'collaborations', botId: 'publisher' })
})

it('never replays an interrupted task on restart', async () => {
  save(due)
  await setup().checkFollowUps()
  store.close()
  store = createStore(path.join(dir, 'app.db'))
  await setup().checkFollowUps()
  expect(store.tasksOf('publisher', 10)).toMatchObject([{ status: 'interrupted' }])
  expect(store.collaborations.get('c1')).toMatchObject({ status: 'failed', problem: expect.any(String) })
})

it('marks a stopped follow-up as cancelled', async () => {
  save(due)
  const runner = setup()
  await runner.checkFollowUps()
  runner.stop(store.unfinishedTasks()[0].id)
  expect(store.collaborations.get('c1')?.status).toBe('cancelled')
})

it('reports immediate task failure without overwriting it with the initial running state', async () => {
  save(due)
  await setup(1).checkFollowUps()
  expect(store.collaborations.get('c1')).toMatchObject({ status: 'failed', problem: expect.any(String) })
})

function completingModel() {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: 'text-start' as const, id: 'answer' },
          { type: 'text-delta' as const, id: 'answer', delta: '已核对工作区。' },
          { type: 'text-end' as const, id: 'answer' },
          {
            type: 'finish' as const,
            finishReason: { unified: 'stop' as const, raw: undefined },
            usage: {
              inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
              outputTokens: { total: 1, text: 1, reasoning: undefined },
            },
          },
        ],
      }),
    }),
  })
}

it('requires review of the actual conclusion before completion', async () => {
  save(due)
  const model = completingModel()
  await setup(1, model).checkFollowUps()
  await vi.waitFor(() =>
    expect(store.collaborations.get('c1')).toMatchObject({ status: 'review', result: '已核对工作区。' }),
  )
})

it.each(['source', 'sender', 'receiver'])('prevents dispatch after losing the %s', async (missing) => {
  save(due)
  if (missing === 'source') store.deleteMessages('chief', [1])
  else store.syncRoster([{ id: missing === 'sender' ? 'publisher' : 'chief', name: 'CEO' }])
  await setup().checkFollowUps()
  expect(store.unfinishedTasks()).toEqual([])
  expect(store.collaborations.get('c1')?.status).not.toBe('waiting')
})

it.each([
  { ...published, draft: true },
  { ...published, prerelease: true },
  { ...published, tag_name: 'v1.0.4' },
  { ...published, published_at: null },
  { ...published, published_at: '2099-01-01T00:00:00Z' },
  {},
])('waits for an exact public release and ignores %j', async (body) => {
  save(release)
  request.mockResolvedValueOnce(Response.json(body))
  await setup().checkFollowUps()
  expect(store.unfinishedTasks()).toEqual([])
  expect(store.collaborations.get('c1')?.status).toBe('waiting')
})

it('checks only the exact GitHub API endpoint and starts once on simultaneous checks', async () => {
  save(release)
  request.mockImplementation(async () => Response.json(published))
  const runner = setup()
  await Promise.all([runner.checkFollowUps(), runner.checkFollowUps()])
  expect(request).toHaveBeenCalledTimes(1)
  expect(request).toHaveBeenCalledWith(
    'https://api.github.com/repos/example/project/releases/tags/v1.0.3',
    expect.objectContaining({ redirect: 'error' }),
  )
  expect(store.unfinishedTasks()).toHaveLength(1)
})

it('throttles and retries a failed release check across restarts', async () => {
  save(release)
  request.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(Response.json(published))
  await setup().checkFollowUps()
  expect(store.collaborations.get('c1')).toMatchObject({ status: 'waiting', problem: expect.any(String) })
  store.close()
  store = createStore(path.join(dir, 'app.db'))
  const runner = setup()
  await runner.checkFollowUps()
  expect(request).toHaveBeenCalledTimes(1)
  vi.setSystemTime(Date.now() + 60 * 60_000)
  await runner.checkFollowUps()
  expect(store.unfinishedTasks()).toHaveLength(1)
  expect(store.collaborations.get('c1')?.problem).toBeUndefined()
})

it.each(['cancel', 'quit', 'delete'])('does not launch after %s during a release check', async (action) => {
  const item = save(release)
  const pending = Promise.withResolvers<Response>()
  request.mockReturnValueOnce(pending.promise)
  const runner = setup()
  const check = runner.checkFollowUps()
  expect(request).toHaveBeenCalledOnce()
  if (action === 'cancel') store.collaborations.save({ ...item, status: 'cancelled' })
  if (action === 'quit') runner.stopAll()
  if (action === 'delete') store.deleteMessages('chief', [1])
  pending.resolve(Response.json(published))
  await check
  expect(store.unfinishedTasks()).toEqual([])
})

it('only starts a dependent task once its prerequisite succeeds', async () => {
  const runner = setup(1, completingModel())
  const task = runner.start({
    title: '核对发布',
    botId: 'chief',
    requestedBy: 'chief',
    brief: '发版了吗？',
    source: { kind: 'chat' },
  })
  save({ kind: 'task', taskId: task.id })
  await runner.checkFollowUps()
  expect(store.unfinishedTasks().map((item) => item.id)).toEqual([task.id])
  await vi.waitFor(() => expect(store.collaborations.get('c1')?.status).toBe('review'))
  expect(store.tasksOf('publisher', 1)).toHaveLength(1)
})

it('rejects a condition linked to a stopped task immediately', async () => {
  const runner = setup()
  const task = runner.start({
    title: '核对发布',
    botId: 'chief',
    requestedBy: 'chief',
    brief: '发版了吗？',
    source: { kind: 'chat' },
  })
  save({ kind: 'task', taskId: task.id })
  runner.stop(task.id)
  expect(store.collaborations.get('c1')?.status).toBe('failed')
})

it('rejects a condition linked to another bot’s private task', async () => {
  store.saveTask({
    id: 'other',
    title: '核对发布',
    botId: 'publisher',
    requestedBy: 'publisher',
    status: 'done',
    statusText: '',
    createdAt: 1,
    source: { kind: 'chat' },
  })
  save({ kind: 'task', taskId: 'other' })
  await setup().checkFollowUps()
  expect(store.collaborations.get('c1')?.status).toBe('failed')
})

it('waits for user review if the prerequisite is itself a follow-up', async () => {
  const runner = setup(1, completingModel())
  save(due)
  await runner.checkFollowUps()
  await vi.waitFor(() => expect(store.collaborations.get('c1')?.status).toBe('review'))
  const [task] = store.tasksOf('publisher', 1)
  save({ kind: 'task', taskId: task.id }, 'waiting', 'c2')
  await runner.checkFollowUps()
  expect(store.collaborations.get('c2')?.status).toBe('waiting')
  const first = store.collaborations.get('c1')
  if (!first || first.kind !== 'follow-up') throw new Error('Expected the first follow-up')
  store.collaborations.save({ ...first, status: 'done' })
  await runner.checkFollowUps()
  await vi.waitFor(() => expect(store.collaborations.get('c2')?.status).toBe('review'))
})

it('hints at pending release work during a flow and checks again when the flow finishes', async () => {
  save(release)
  request.mockResolvedValueOnce(new Response(null, { status: 404 })).mockResolvedValueOnce(Response.json(published))
  const model = completingModel()
  const runner = setup(1, model)
  await runner.checkFollowUps()
  vi.setSystemTime(Date.now() + 2 * 60_000)
  runner.start({
    title: '发布新版',
    botId: 'publisher',
    requestedBy: 'publisher',
    brief: '按流程发版',
    source: { kind: 'chat' },
    flowId: 'publish',
  })
  await vi.waitFor(() => expect(store.collaborations.get('c1')?.status).toBe('review'))
  expect(request).toHaveBeenCalledTimes(2)
  expect(JSON.stringify(model.doStreamCalls[0].prompt)).toContain('example/project v1.0.3：发版收尾')
})

it('never runs a queued follow-up after the sender is permanently deleted', async () => {
  let capacity = 0
  const model = completingModel()
  const runner = setup(() => capacity, model)
  save(due)
  await runner.checkFollowUps()
  store.deleteBot('chief')
  capacity = 1
  runner.startWaiting()
  await vi.waitFor(() => expect(store.unfinishedTasks()).toHaveLength(0))
  expect(model.doStreamCalls).toHaveLength(0)
})

it('does not release a dependent task after the user rejects the prerequisite result', async () => {
  const runner = setup(1, completingModel())
  const first = save(due)
  await runner.checkFollowUps()
  await vi.waitFor(() => expect(store.collaborations.get('c1')?.status).toBe('review'))
  const [task] = store.tasksOf('publisher', 1)
  store.collaborations.save({ ...first, taskId: task.id, status: 'failed' })
  save({ kind: 'task', taskId: task.id }, 'waiting', 'c2')
  await runner.checkFollowUps()
  expect(store.collaborations.get('c2')?.status).toBe('failed')
  expect(store.tasksOf('publisher', 10)).toHaveLength(1)
})

it('rolls back a task and its brief if the claim cannot be written', async () => {
  save(due)
  vi.spyOn(store.collaborations, 'save').mockImplementationOnce(() => {
    throw new Error('disk full')
  })
  await setup().checkFollowUps()
  expect(store.collaborations.get('c1')).toMatchObject({ status: 'failed', problem: 'disk full' })
  expect(store.tasksOf('publisher', 10)).toEqual([])
})

it('shares a single release check across multiple distinct approved requests', async () => {
  save(release)
  const extra = save(release, 'waiting', 'c2')
  store.collaborations.save({ ...extra, title: '通知用户', request: '展示版本更新亮点。' })
  request.mockResolvedValueOnce(Response.json(published))
  await setup().checkFollowUps()
  expect(request).toHaveBeenCalledOnce()
  expect(store.unfinishedTasks()).toHaveLength(2)
})

it('passes only the approved request to the task without including the user message or a link to it', async () => {
  save(due)
  await setup().checkFollowUps()
  const [task] = store.unfinishedTasks()
  const [brief] = store.range(task.id, 1, 1)
  expect(JSON.stringify(brief)).not.toMatch(/chief#1|发布后让发版专员清理 worktree/)
})

it.each(['review', 'failed'] as const)(
  'keeps a prerequisite in %s blocked after deletion of its sender',
  async (status) => {
    const roster = [
      { id: 'chief', name: 'CEO' },
      { id: 'publisher', name: '发版专员' },
    ]
    store.syncRoster([...roster, { id: 'author', name: '作者' }])
    store.append('author', { kind: 'user', text: '请发版专员准备公告' })
    store.append('publisher', { kind: 'user', text: '前置任务完成后请主 Bot 检查公告' })
    const first = save(due)
    store.collaborations.save({ ...first, from: 'author', request: '准备公告' })
    const runner = setup(1, completingModel())
    await runner.checkFollowUps()
    await vi.waitFor(() => expect(store.collaborations.get(first.id)?.status).toBe('review'))
    const [task] = store.tasksOf('publisher', 1)
    const second = save({ kind: 'task', taskId: task.id }, 'waiting', 'c2')
    store.collaborations.save({ ...second, from: 'publisher', to: 'chief', request: '检查公告' })
    await runner.checkFollowUps()
    expect(store.collaborations.get(second.id)?.status).toBe('waiting')
    if (status === 'failed') store.collaborations.save({ ...first, from: 'author', taskId: task.id, status })
    store.syncRoster(roster)
    store.deleteBot('author')
    store.close()
    store = createStore(path.join(dir, 'app.db'))
    await setup().checkFollowUps()
    expect(store.collaborations.get(second.id)).toMatchObject({ status: 'failed', problem: expect.any(String) })
    expect(store.tasksOf('chief', 1)).toHaveLength(0)
    expect(store.task(task.id)?.status).toBe('done')
  },
)

it('still accepts a verified prerequisite after deleting its sender', async () => {
  const first = save(due)
  const runner = setup(1, completingModel())
  await runner.checkFollowUps()
  await vi.waitFor(() => expect(store.collaborations.get(first.id)?.status).toBe('review'))
  const [task] = store.tasksOf('publisher', 1)
  store.collaborations.save({ ...first, status: 'done', taskId: task.id })
  store.append('publisher', { kind: 'user', text: '等清理结束后核对' })
  store.deleteBot('chief')
  const second = save({ kind: 'task', taskId: task.id }, 'waiting', 'c2')
  store.collaborations.save({ ...second, from: 'publisher' })
  await runner.checkFollowUps()
  await vi.waitFor(() => expect(store.collaborations.get(second.id)?.status).toBe('review'))
})
