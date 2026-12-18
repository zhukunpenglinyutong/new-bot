// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { MAIN_BOT_ID } from '../shared/bot'
import { type Delegation, type DelegationConfirmation } from '../shared/platform/delegation'
import { createPlatformDelegate, type PlatformDelegate, type PlatformLink, type Unreported } from './delegations'
import { createStore, type Store } from './store'
import { type EntryInput, Task } from './types'
import { createWorkspace } from './workspace'

let dir: string
let file: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'delegate-'))
  file = path.join(dir, 'nengyongbot.db')
})

const openStores: Store[] = []
afterEach(() => {
  for (const store of openStores.splice(0)) store.close()
  fs.rmSync(dir, { recursive: true, force: true })
  vi.useRealTimers()
})

const delegation = (overrides: Partial<Delegation> = {}): Delegation => ({
  id: 'd1',
  orgId: 'o1',
  fromUserId: 'u-alice',
  fromUserName: '张三',
  toUserId: 'u-bob',
  toBotId: 'u-bob:scout',
  title: '一份竞品周报',
  instruction: '按模板整理本周竞品动态',
  attachments: [],
  status: 'pending',
  createdAt: '2026-12-03T08:00:00.000Z',
  ...overrides,
})

const confirmation = (overrides: Partial<DelegationConfirmation> = {}): DelegationConfirmation => ({
  id: 'c1',
  delegationId: 'd1',
  question: '要连旧数据吗？',
  options: ['连旧数据', '只迁新的'],
  status: 'waiting',
  createdAt: '2026-12-03T08:00:00.000Z',
  deadlineAt: new Date(Date.now() + 30_000).toISOString(),
  ...overrides,
})

interface FakeLink {
  link: PlatformLink
  statuses: { id: string; patch: Record<string, unknown> }[]
  results: { id: string; text: string; files: string[] }[]
  persisted: Unreported[][]
  asked: { delegationId: string; question: string }[]
}

const fakeLink = (): FakeLink => {
  const statuses: FakeLink['statuses'] = []
  const results: FakeLink['results'] = []
  const persisted: Unreported[][] = []
  const asked: FakeLink['asked'] = []
  let saved: Unreported[] = []
  const link: PlatformLink = {
    reportStatus: async (id, patch) => {
      statuses.push({ id, patch: { ...patch } })
    },
    reportResult: async (id, text, files) => {
      results.push({ id, text, files })
    },
    downloadAttachments: async () => [],
    uploadFile: async () => ({ fileId: 'f1' }),
    askConfirmation: async (delegationId, input) => {
      asked.push({ delegationId, question: input.question })
      return confirmation({ delegationId, question: input.question, options: input.options })
    },
    exposure: () => [],
    routingMode: () => 'butler',
    autoStart: () => true,
    commandsAllowed: () => ({ org: false, byBot: {} }),
    userId: () => 'u-bob',
    board: async () => ({ sent: [], received: [] }),
    directory: async () => ({ users: [] }),
    sendDelegation: async () => {
      throw new Error('the delegate never sends delegations itself')
    },
    remindDelegation: async () => undefined,
    adminGet: async () => undefined,
    adminPost: async () => undefined,
    role: () => 'user',
    butlerBotId: () => null,
    adminBotId: () => null,
    persistUnreported: (entries) => {
      saved = entries
      persisted.push(entries.map((entry) => ({ ...entry })))
    },
    unreportedSaved: () => saved.map((entry) => ({ ...entry })),
  }
  return { link, statuses, results, persisted, asked }
}

const platformTask = () =>
  Task.parse({
    id: 't1',
    botId: 'scout',
    requestedBy: 'scout',
    source: { kind: 'platform', delegationId: 'd1', fromUserName: '张三' },
    title: '一份竞品周报',
    status: 'running',
    statusText: '',
    createdAt: Date.now(),
  })

const Executable = z.object({
  execute: z.custom<(input: unknown) => Promise<unknown>>((value) => typeof value === 'function'),
})

/** What the harness side was asked to do while a delegation made its way: wake the hub, note a line in a bot's chat, hand a result back. */
interface Seen {
  woken: string[]
  noted: { botId: string; entry: EntryInput }[]
  handed: { botId: string; entry: EntryInput }[]
}
const seen = (): Seen => ({ woken: [], noted: [], handed: [] })

const platformOf = (
  store: Store,
  fake: FakeLink,
  briefs?: string[],
  started?: string[],
  watched: Seen = seen(),
): PlatformDelegate => {
  openStores.push(store)
  return createPlatformDelegate({
    store,
    workspace: createWorkspace(dir),
    emit: () => undefined,
    wakeToRoute: (botId) => {
      watched.woken.push(botId)
    },
    note: (botId, entry) => {
      watched.noted.push({ botId, entry })
    },
    deliver: (botId, entry) => {
      watched.handed.push({ botId, entry })
    },
    startTask: (fields) => {
      if (briefs) briefs.push(fields.brief)
      if (started) started.push(fields.botId)
      return Task.parse({
        id: 't2',
        botId: fields.botId,
        requestedBy: fields.requestedBy,
        source: fields.source,
        title: fields.title,
        status: 'running',
        statusText: '',
        createdAt: Date.now(),
      })
    },
    stopTask: () => undefined,
    pauseTimeout: vi.fn(),
    resumeTimeout: vi.fn(),
    link: () => fake.link,
  })
}

const confirmToolOf = (platform: PlatformDelegate) =>
  Executable.parse(platform.taskTools(platformTask()).confirm_with_sender)

it('drops an unreported conclusion the platform no longer has open, instead of retrying it forever', async () => {
  const store = createStore(file)
  const fake = fakeLink()
  fake.link.persistUnreported([{ delegationId: 'd-gone', status: 'done', text: '结论', files: [] }])
  const platform = platformOf(store, fake)
  await platform.reconcile([]) // 恢复旧备份后：平台上早已不在进行中
  expect(fake.persisted.at(-1)).toEqual([]) // 挂账清掉
  expect(fake.results).toEqual([]) // 不再补发
})

it('retries an unreported conclusion while the delegation is still running', async () => {
  const store = createStore(file)
  const fake = fakeLink()
  fake.link.persistUnreported([{ delegationId: 'd-open', status: 'done', text: '结论', files: [] }])
  const platform = platformOf(store, fake)
  await platform.reconcile([delegation({ id: 'd-open', status: 'running' })])
  expect(fake.results.map((result) => result.id)).toEqual(['d-open'])
})

it('runs a reworked delegation again with the last round and the rework note in its brief', async () => {
  const store = createStore(file)
  const fake = fakeLink()
  const briefs: string[] = []
  const direct = { ...fake.link, routingMode: () => 'direct' as const }
  const platform = platformOf(store, { ...fake, link: direct }, briefs)
  await platform.receiveReworked(
    delegation({
      status: 'pending',
      reworkCount: 1,
      dispatchedAt: '2026-12-04T08:00:00.000Z',
      deliveries: [
        {
          round: 1,
          resultText: '上一轮的结论',
          attachments: [],
          verdict: 'reworked',
          reworkNote: '少了数据来源',
          at: '2026-12-03T10:00:00.000Z',
        },
      ],
    }),
  )
  expect(briefs).toHaveLength(1)
  expect(briefs[0]).toContain('按模板整理本周竞品动态')
  expect(briefs[0]).toContain('返工的第 2 轮')
  expect(briefs[0]).toContain('上一轮的结论')
  expect(briefs[0]).toContain('少了数据来源')
})

it('keeps the routing tools resident with a fixed description, and lists the waiting ones for the turn note', async () => {
  const store = createStore(file)
  const fake = fakeLink()
  const platform = platformOf(store, fake)
  const tools = platform.routingTools()
  expect(Object.keys(tools)).toEqual(['assign_delegation', 'reject_delegation'])
  const assign = z
    .object({ description: z.string(), execute: z.custom<unknown>((v) => typeof v === 'function') })
    .parse(tools.assign_delegation)
  expect(assign.description).not.toContain('d1') // 描述固定：清单不进工具，进 turn note
  expect(platform.pendingRoutings()).toEqual([])
  await platform.receiveAssigned(delegation())
  expect(platform.pendingRoutings()).toEqual(['- d1「一份竞品周报」（推荐 scout）'])
  const entry = store.history(MAIN_BOT_ID).at(-1)
  if (entry?.kind !== 'delegation-request') throw new Error('expected the routing card in the main bot chat')
  expect(entry.delegationId).toBe('d1')
  platform.relayedAway('d1')
  expect(platform.pendingRoutings()).toEqual([])
})

it('returns the answer once the sender answers a mid-run confirmation', async () => {
  const store = createStore(file)
  const fake = fakeLink()
  const platform = platformOf(store, fake)
  const pending = confirmToolOf(platform).execute({ question: '要连旧数据吗？', options: ['连旧数据', '只迁新的'] })
  await vi.waitFor(() => expect(fake.asked).toHaveLength(1))
  await new Promise((resolve) => setTimeout(resolve, 10)) // 等工具把等待登记上
  platform.confirmationAnswered(confirmation({ answer: '连旧数据', status: 'answered' }))
  await expect(pending).resolves.toEqual({ answered: '连旧数据' })
})

it('returns 未答复 when the confirmation times out', async () => {
  vi.useFakeTimers()
  const store = createStore(file)
  const fake = fakeLink()
  const platform = platformOf(store, fake)
  const pending = confirmToolOf(platform).execute({ question: '还做吗？', options: ['做', '不做'] })
  await vi.advanceTimersByTimeAsync(40_000) // 截止 30 秒 + 宽限，等不到答复
  await expect(pending).resolves.toEqual({ answered: '', note: expect.stringContaining('没有答复') })
})

it('unblocks a waiting confirmation when the task is stopped', async () => {
  const store = createStore(file)
  const fake = fakeLink()
  const platform = platformOf(store, fake)
  const pending = confirmToolOf(platform).execute({ question: '再问一句', options: ['好', '不好'] })
  await vi.waitFor(() => expect(fake.asked).toHaveLength(1))
  await new Promise((resolve) => setTimeout(resolve, 10))
  platform.taskStopped(Task.parse({ ...platformTask(), status: 'stopped', endedAt: Date.now() }))
  await expect(pending).resolves.toEqual({ answered: '', note: expect.any(String) })
})

const HOLD = '下面这些在用户点「开工」之前什么都不做：你只给建议，不要替用户做委派里的事，也不要为它们起任务'
const manual = (fake: FakeLink): FakeLink => ({ ...fake, link: { ...fake.link, autoStart: () => false } })

it('does not start a delegation on its own while auto-start is off, and tells the sender it waits for a confirmation', async () => {
  vi.useFakeTimers()
  const store = createStore(file)
  const fake = fakeLink()
  const started: string[] = []
  const platform = platformOf(store, manual(fake), [], started)
  await platform.receiveAssigned(delegation())
  await vi.advanceTimersByTimeAsync(5 * 60_000)
  expect(started).toEqual([])
  expect(fake.statuses).toContainEqual({ id: 'd1', patch: { status: 'accepted', statusText: '等接收方确认' } })
  expect(platform.pendingRoutings()).toEqual([HOLD, '- d1「一份竞品周报」（推荐 scout，等用户确认）'])
})

it('takes the main bot’s assign_delegation as a suggestion only while auto-start is off', async () => {
  const store = createStore(file)
  const started: string[] = []
  const platform = platformOf(store, manual(fakeLink()), [], started)
  await platform.receiveAssigned(delegation())
  const assign = Executable.parse(platform.routingTools().assign_delegation)
  expect(await assign.execute({ delegationId: 'd1', botId: 'scout' })).toEqual({
    proposed: 'scout',
    started: false,
    note: expect.stringContaining('等用户在路由卡上点了「开工」'),
  })
  expect(started).toEqual([])
  expect(platform.pendingRoutings()).toHaveLength(2) // the hold line and the one delegation
})

it('starts on the bot the user picks from the routing box, and only on one that is in it', async () => {
  const store = createStore(file)
  store.syncRoster([{ id: 'chief', name: '总管' }])
  const fake = fakeLink()
  const started: string[] = []
  const platform = platformOf(
    store,
    {
      ...fake,
      link: {
        ...fake.link,
        autoStart: () => false,
        exposure: () => [{ localBotId: 'chief', bio: '', isDefaultReceiving: false }],
      },
    },
    [],
    started,
  )
  await platform.receiveAssigned(delegation())
  expect(() => platform.assignDelegation('d1', 'secretary')).toThrow('secretary 不在清单候选里')
  expect(platform.assignDelegation('d1', 'chief').botId).toBe('chief')
  expect(started).toEqual(['chief'])
  expect(platform.pendingRoutings()).toEqual([])
  expect(() => platform.assignDelegation('d1', 'chief')).toThrow('这件委派已经路由完了')
})

it('keeps starting by itself with auto-start on: the main bot’s assign_delegation starts the task at once', async () => {
  const store = createStore(file)
  const started: string[] = []
  const platform = platformOf(store, fakeLink(), [], started)
  await platform.receiveAssigned(delegation())
  const assign = Executable.parse(platform.routingTools().assign_delegation)
  expect(await assign.execute({ delegationId: 'd1', botId: 'scout' })).toEqual({
    assigned: 'scout',
    taskId: 't2',
    status: 'running',
    started: true,
  })
  expect(started).toEqual(['scout'])
})

it('keeps starting by itself with auto-start on: 60 seconds without a decision start the recommended bot', async () => {
  vi.useFakeTimers()
  const store = createStore(file)
  const started: string[] = []
  const platform = platformOf(store, fakeLink(), [], started)
  await platform.receiveAssigned(delegation())
  await vi.advanceTimersByTimeAsync(59_000)
  expect(started).toEqual([])
  await vi.advanceTimersByTimeAsync(2_000)
  expect(started).toEqual(['scout'])
  expect(platform.pendingRoutings()).toEqual([])
})

it('puts a delegation still waiting in the routing box back after a restart, without another card', async () => {
  const store = createStore(file)
  const started: string[] = []
  const platform = platformOf(store, manual(fakeLink()), [], started)
  await platform.reconcile([delegation({ status: 'accepted' })])
  expect(store.history(MAIN_BOT_ID)).toEqual([])
  expect(platform.pendingRoutings()).toEqual([HOLD, '- d1「一份竞品周报」（推荐 scout，等用户确认）'])
  platform.assignDelegation('d1', 'scout')
  expect(started).toEqual(['scout'])
})

it('lets a direct delegation wait for the user too while auto-start is off', async () => {
  const store = createStore(file)
  const fake = fakeLink()
  const started: string[] = []
  const platform = platformOf(
    store,
    { ...fake, link: { ...fake.link, routingMode: () => 'direct', autoStart: () => false } },
    [],
    started,
  )
  await platform.receiveAssigned(delegation())
  expect(started).toEqual([])
  expect(platform.pendingRoutings()).toHaveLength(2) // the hold line and the one delegation
  platform.assignDelegation('d1', 'scout')
  expect(started).toEqual(['scout'])
})

it('reports a task that fails as it launches, before the delegate noted which delegation it runs', async () => {
  const store = createStore(file)
  openStores.push(store)
  const fake = fakeLink()
  let platform: PlatformDelegate | undefined
  let launches = 0
  platform = createPlatformDelegate({
    store,
    workspace: createWorkspace(dir),
    emit: () => undefined,
    wakeToRoute: () => undefined,
    note: () => undefined,
    deliver: () => undefined,
    startTask: (fields) => {
      launches += 1
      const task = Task.parse({
        id: `t${launches}`,
        botId: fields.botId,
        requestedBy: fields.requestedBy,
        source: fields.source,
        title: fields.title,
        status: 'running',
        statusText: '',
        createdAt: Date.now(),
      })
      // the real launcher reports the failure inside startTask, before it returns
      store.saveTask(
        Task.parse({ ...task, status: 'failed', failureReason: '还没有设置 API Key', endedAt: Date.now() }),
      )
      platform?.taskFinished(task.id, 'failed', '还没有设置 API Key')
      return task
    },
    stopTask: () => undefined,
    link: () => ({ ...fake.link, routingMode: () => 'direct' }),
  })
  await platform.receiveAssigned(delegation())
  await vi.waitFor(() =>
    expect(fake.statuses).toContainEqual({
      id: 'd1',
      patch: { status: 'failed', failureReason: '还没有设置 API Key' },
    }),
  )
  expect(fake.statuses.some((each) => each.patch.status === 'running')).toBe(false)
  await platform.receiveReworked(
    delegation({
      status: 'pending',
      reworkCount: 1,
      deliveries: [
        {
          round: 1,
          resultText: '上一轮的结论',
          attachments: [],
          verdict: 'reworked',
          reworkNote: '少了数据来源',
          at: '2026-12-03T10:00:00.000Z',
        },
      ],
    }),
  )
  expect(launches).toBe(2)
})

const withButler = (fake: FakeLink): FakeLink => ({
  ...fake,
  link: { ...fake.link, butlerBotId: () => 'platform-butler' },
})

it('routes in the platform butler’s chat once there is one: the card lands there and the butler is woken, not the main bot', async () => {
  const store = createStore(file)
  store.syncRoster([
    { id: 'chief', name: '总管' },
    { id: 'platform-butler', name: '平台管家' },
  ])
  const watched = seen()
  const platform = platformOf(store, withButler(fakeLink()), [], [], watched)
  expect(platform.routingHubBotId()).toBe('platform-butler')
  await platform.receiveAssigned(delegation())
  expect(store.history('platform-butler').at(-1)?.kind).toBe('delegation-request')
  expect(store.history(MAIN_BOT_ID)).toEqual([])
  expect(watched.woken).toEqual(['platform-butler'])
})

it('falls back to the main bot when the butler is gone from the sidebar', async () => {
  const store = createStore(file)
  store.syncRoster([{ id: 'chief', name: '总管' }])
  const watched = seen()
  const platform = platformOf(store, withButler(fakeLink()), [], [], watched)
  expect(platform.routingHubBotId()).toBe(MAIN_BOT_ID)
  await platform.receiveAssigned(delegation())
  expect(store.history('platform-butler')).toEqual([])
  expect(store.history(MAIN_BOT_ID).at(-1)?.kind).toBe('delegation-request')
  expect(watched.woken).toEqual([MAIN_BOT_ID])
})

it('leaves a line in the chat of the bot that runs a delegation as it starts, and hands the conclusion back when it ends', async () => {
  const store = createStore(file)
  store.syncRoster([
    { id: 'chief', name: '总管' },
    { id: 'platform-butler', name: '平台管家' },
  ])
  const fake = fakeLink()
  const watched = seen()
  openStores.push(store)
  const platform = createPlatformDelegate({
    store,
    workspace: createWorkspace(dir),
    emit: () => undefined,
    wakeToRoute: (botId) => {
      watched.woken.push(botId)
    },
    note: (botId, entry) => {
      watched.noted.push({ botId, entry })
    },
    deliver: (botId, entry) => {
      watched.handed.push({ botId, entry })
    },
    startTask: (fields) => {
      const task = Task.parse({
        id: 't7',
        botId: fields.botId,
        requestedBy: fields.requestedBy,
        source: fields.source,
        title: fields.title,
        status: 'running',
        statusText: '',
        createdAt: Date.now(),
      })
      store.saveTask(task)
      return task
    },
    stopTask: () => undefined,
    link: () => ({
      ...fake.link,
      butlerBotId: () => 'platform-butler',
      exposure: () => [{ localBotId: 'chief', bio: '', isDefaultReceiving: false }],
    }),
  })
  await platform.receiveAssigned(delegation())
  expect(watched.noted).toEqual([]) // only the routing card so far: nothing runs
  platform.assignDelegation('d1', 'chief')
  expect(watched.noted).toEqual([
    {
      botId: 'chief',
      entry: { kind: 'delegation-run', delegationId: 'd1', taskId: 't7', fromUserName: '张三', title: '一份竞品周报' },
    },
  ])
  expect(watched.handed).toEqual([])
  platform.taskFinished('t7', 'done', '竞品都在涨价')
  expect(watched.handed).toEqual([
    {
      botId: 'chief',
      entry: { kind: 'task-result', taskId: 't7', title: '一份竞品周报', status: 'done', text: '竞品都在涨价' },
    },
  ])
  await vi.waitFor(() => expect(fake.results).toContainEqual({ id: 'd1', text: '竞品都在涨价', files: [] }))
})
