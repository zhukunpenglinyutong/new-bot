// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { APICallError, simulateReadableStream, type ToolSet, tool } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { z } from 'zod'
import * as command from './command'
import { ProcessStopError } from './processTree'
import { createHarness } from './agent'
import { offerDuty } from './duty'
import type { CliTools } from './cliTools'
import type { CodingAgents } from './codingAgents'
import type { Mcp } from './mcp'
import type { CodingAgentRun } from './runCodingAgent'
import type { ModelChoices } from './runModel'
import { createSkills } from './skills'
import { createStore, type Store } from './store'
import { createWorkspace } from './workspace'
import { MAIN_BOT } from '../shared/bot'
import type { HarnessEvent } from '../shared/bridge'
import { CUSTOM_PROMPT_MAX_CHARS, DEFAULT_LIMITS, type Limits } from '../shared/limits'
import { SidebarState } from '../shared/sidebar'
import { strings } from '../shared/strings'

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
}

const reviewResult = (text: string) => ({
  content: [{ type: 'text' as const, text }],
  finishReason: { unified: 'stop' as const, raw: undefined },
  usage,
  warnings: [],
})

const NO_MCP: Mcp = { configured: () => [], toolbox: async () => ({ servers: [], tools: {} }) }
const NO_CODING_AGENTS: CodingAgents = {
  installed: () => [],
  found: async () => [],
  run: async () => ({ text: '', sessionId: null }),
}
const NO_CLI_TOOLS: CliTools = { rules: async () => [] }

/** One model step: optional text, then optional tool calls. */
function step(text?: string, calls: { name: string; input: object }[] = []) {
  const chunks = [
    { type: 'stream-start' as const, warnings: [] },
    ...(text
      ? [
          { type: 'text-start' as const, id: 't' },
          { type: 'text-delta' as const, id: 't', delta: text },
          { type: 'text-end' as const, id: 't' },
        ]
      : []),
    ...calls.map((c, i) => ({
      type: 'tool-call' as const,
      toolCallId: `c${i}`,
      toolName: c.name,
      input: JSON.stringify(c.input),
    })),
    {
      type: 'finish' as const,
      finishReason: { unified: calls.length ? ('tool-calls' as const) : ('stop' as const), raw: undefined },
      usage,
    },
  ]
  return { stream: simulateReadableStream({ chunks }) }
}

let dir: string
let events: HarnessEvent[]
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-'))
  events = []
})

function setup(
  model: MockLanguageModelV4 | null,
  limits: () => Partial<Limits> = () => ({}),
  mcp = NO_MCP,
  models = choicesOf(),
  codingAgents = NO_CODING_AGENTS,
) {
  const store = createStore(path.join(dir, 'app.db'))
  store.syncRoster([
    { id: 'chief', name: 'CEO' },
    { id: 'secretary', name: '秘书' },
  ])
  const harness = createHarness({
    store,
    workspace: createWorkspace(path.join(dir, 'library')),
    skills: createSkills({ dir: path.join(dir, 'skills'), store, emit: (e) => events.push(e) }),
    getModel: () => model,
    models,
    searchConfig: () => null,
    windowTokensOf: () => 1_000_000,
    mcp,
    codingAgents,
    cliTools: NO_CLI_TOOLS,
    emit: (e) => events.push(e),
    limits: () => ({ ...DEFAULT_LIMITS, ...limits() }),
    isOkrOn: () => true,
  })
  return { store, harness }
}

const toolOutputs = (store: Store, ...names: string[]) =>
  names.flatMap((name) =>
    store.toolEntries('chief', name).flatMap((e) => (e.kind === 'tool' ? [JSON.stringify(e.output)] : [])),
  )

const systemOf = (model: MockLanguageModelV4, call: number) => {
  const sys = model.doStreamCalls[call].prompt.find((m) => m.role === 'system')
  return sys?.role === 'system' ? sys.content : ''
}

/** What a chat call sends before the note on its turn: the transcript after the summary, then the turn's inputs. */
const transcriptOf = (model: MockLanguageModelV4, call: number) =>
  model.doStreamCalls[call].prompt.filter((m) => m.role !== 'system').slice(0, -1)

/** The accounts a bot can switch to: DeepSeek, whose model is the main one, and Kimi, with `byModel` as its models. */
function choicesOf(byModel: Record<string, MockLanguageModelV4> = {}): ModelChoices {
  return {
    accounts: () => [
      { id: 'deepseek', name: 'DeepSeek' },
      { id: 'kimi', name: 'Kimi' },
    ],
    listModels: async (accountId) => (accountId === 'kimi' ? ['kimi-k2', 'kimi-k2-turbo'] : ['mock-model-id']),
    modelOf: (choice) => (choice.accountId === 'kimi' ? (byModel[choice.model] ?? null) : null),
  }
}

const KIMI = { accountId: 'kimi', model: 'kimi-k2' }

/** A model on another account that streams `steps`. */
const kimiModel = (steps = [step('Kimi 的回复')]) => new MockLanguageModelV4({ modelId: 'kimi-k2', doStream: steps })

/** A model whose server refuses the connection, as a local one that is not running does. */
const unreachableModel = () =>
  new MockLanguageModelV4({
    modelId: 'kimi-k2',
    doStream: async () => {
      throw new APICallError({
        message: 'Cannot connect to API: ',
        url: 'http://127.0.0.1:1234/v1/chat/completions',
        requestBodyValues: {},
        isRetryable: true,
      })
    },
  })

const modelReturning404 = (message: string, data?: unknown) =>
  new MockLanguageModelV4({
    modelId: 'kimi-k2',
    doStream: async () => {
      throw new APICallError({
        message,
        data,
        url: 'http://127.0.0.1:8000/v1/chat/completions',
        requestBodyValues: {},
        statusCode: 404,
        isRetryable: false,
      })
    },
  })

type ModelReply = Awaited<ReturnType<MockLanguageModelV4['doStream']>>

/** A model call that streams `text`, then sends nothing more until it is aborted, as a provider that hangs does. */
function stalled(abortSignal: AbortSignal | undefined, text?: string): ModelReply {
  const stream: ModelReply['stream'] = new ReadableStream({
    start(controller) {
      controller.enqueue({ type: 'stream-start', warnings: [] })
      if (text) {
        controller.enqueue({ type: 'text-start', id: 't' })
        controller.enqueue({ type: 'text-delta', id: 't', delta: text })
      }
      abortSignal?.addEventListener('abort', () => controller.error(abortSignal.reason))
    },
  })
  return { stream }
}

const RELEASE_FLOW = {
  id: 'f1',
  name: '发版说明',
  when: '准备发版时',
  steps: ['列出合并的 PR', '分组改写成用户看得懂的话'],
  notes: ['贴之前先给用户看'],
  updatedAt: 1,
}
const withFlow = (store: Store) => store.updateBot('chief', { flows: [RELEASE_FLOW] })

describe('harness turn', () => {
  it('saves attachments into the library under their own names and shows the model the image', async () => {
    const model = new MockLanguageModelV4({ doStream: [step('是一只猫。')] })
    const { store, harness } = setup(model)
    await harness.send('chief', '这是什么', [
      { name: '../猫 1.png', data: new Uint8Array([7, 8]) },
      { name: '../猫 1.png', data: new Uint8Array([9]) },
    ])

    const [entry] = store.history('chief')
    const attachments = entry.kind === 'user' ? (entry.attachments ?? []) : []
    expect(attachments).toEqual([
      expect.stringMatching(/^uploads\/\w+\/猫 1\.png$/),
      expect.stringMatching(/猫 1\.png$/),
    ])
    expect(new Set(attachments).size).toBe(2)
    expect([...fs.readFileSync(path.join(dir, 'library', attachments[0]))]).toEqual([7, 8])
    const user = model.doStreamCalls[0].prompt.find((message) => message.role === 'user')
    const images = user?.role === 'user' ? user.content.filter((part) => part.type === 'file') : []
    expect(images.map((part) => part.mediaType)).toEqual(['image/png', 'image/png'])
  })

  it('creates a bot via tool call and streams each paragraph as its own message', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step('我来创建一个点子收集箱。', [
          { name: 'create_bot', input: { name: '点子收集箱', purpose: '记录点子，不执行' } },
        ]),
        step('已创建。'),
      ],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '给我建一个记录流程想法的 bot')

    const created = events.find((e) => e.kind === 'bot-created')
    expect(created?.kind === 'bot-created' && created.bot.name).toBe('点子收集箱')
    const id = created?.kind === 'bot-created' ? created.bot.id : ''
    expect(id).toMatch(/^b[0-9a-z]{1,16}$/)
    expect(store.get().roster).toContain(id)
    expect(store.get().bots[id].duty.purpose).toBe('记录点子，不执行')
    expect(store.history(id).map((e) => e.kind)).toEqual(['bot'])
    expect(store.history('chief').map((e) => e.kind)).toEqual(['user', 'bot', 'bot'])
    expect(store.toolEntries('chief', 'create_bot')).toHaveLength(1)
    expect(events.filter((e) => e.kind === 'busy').map((e) => e.kind === 'busy' && e.busy)).toEqual([true, false])
  })

  it('creates a bot into the sidebar section named, making the section when there is none', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [
          { name: 'create_bot', input: { name: '开源负责人', purpose: '管开源', section: '管理层' } },
          { name: 'create_bot', input: { name: '运营专员', purpose: '管运营', section: '运营团队' } },
          { name: 'create_bot', input: { name: '杂事', purpose: '杂事', section: '其他' } },
        ]),
        step('好了。'),
      ],
    })
    const { store, harness } = setup(model)
    store.saveSidebar(SidebarState.parse({ bots: [MAIN_BOT], sections: [{ id: 's1', name: '管理层' }] }))
    await harness.send('chief', '建一个开源负责人放到管理层，一个运营专员放到运营团队，一个杂事 Bot')

    expect(systemOf(model, 0)).toContain('管理层：暂无')
    const created = events.flatMap((e) => (e.kind === 'bot-created' ? [e.bot] : []))
    expect(created).toEqual([
      expect.objectContaining({ name: '开源负责人', section: { id: 's1', name: '管理层' } }),
      expect.objectContaining({ name: '运营专员', section: { id: expect.stringMatching(/^s/), name: '运营团队' } }),
      expect.not.objectContaining({ section: expect.anything() }), // 其他 is the ungrouped bucket, not a new section
    ])
    expect(store.get().pending).toEqual(created) // a sidebar that missed the event still gets the section
  })

  it('moves a bot into the sidebar section named, making it when there is none, and refuses a bot that does not exist', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [
          { name: 'move_bot', input: { botId: 'nobody', section: '运营团队' } },
          { name: 'move_bot', input: { botId: 'secretary', section: '运营团队' } },
          { name: 'move_bot', input: { botId: 'secretary' } },
        ]),
        step('挪好了。'),
      ],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '把秘书放进运营团队')

    const moved = events.flatMap((e) => (e.kind === 'bot-moved' ? [e] : []))
    expect(moved).toEqual([
      { kind: 'bot-moved', botId: 'secretary', section: { id: expect.stringMatching(/^s/), name: '运营团队' } },
      { kind: 'bot-moved', botId: 'secretary' },
    ])
    expect(toolOutputs(store, 'move_bot')).toEqual([
      expect.stringContaining('没有 id 为 nobody 的 Bot'),
      expect.stringContaining('"section":"运营团队"'),
      expect.stringContaining('"section":"其他"'),
    ])
  })

  it('lets the main bot dismiss another bot, never itself, and gives the tool to no other bot', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [
          { name: 'dismiss_bot', input: { botId: 'chief' } },
          { name: 'dismiss_bot', input: { botId: 'secretary' } },
        ]),
        step('秘书离职了。'),
        step('好的。'),
      ],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '让秘书离职')
    await harness.send('secretary', '在吗')

    expect(events.filter((e) => e.kind === 'bot-dismissed')).toEqual([{ kind: 'bot-dismissed', botId: 'secretary' }])
    expect(toolOutputs(store, 'dismiss_bot')).toEqual([
      expect.stringContaining('主 Bot 不能离职'),
      expect.stringContaining('"dismissed":"secretary"'),
    ])
    const toolNames = (index: number) => (model.doStreamCalls[index].tools ?? []).map((tool) => tool.name)
    expect(toolNames(0)).toContain('dismiss_bot')
    expect(toolNames(2)).not.toContain('dismiss_bot')
  })

  it('lists every bot with the level its chat has earned, highest first', async () => {
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [{ name: 'list_bot_levels', input: {} }]), step('秘书等级最高。')],
    })
    const { store, harness } = setup(model)
    for (let index = 0; index < 25; index++) store.append('secretary', { kind: 'user', text: '在吗' })
    await harness.send('chief', '谁的等级最高')

    const [output] = store.toolEntries('chief', 'list_bot_levels')
    expect(output?.kind === 'tool' && output.output).toEqual([
      expect.objectContaining({ mention: '[秘书](bot:secretary)', level: 2, tier: '初识', messages: 25 }),
      expect.objectContaining({ mention: '[CEO](bot:chief)', level: 1, messages: 1 }),
    ])
  })

  it('renames itself via tool call and tells the sidebar', async () => {
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [{ name: 'update_my_name', input: { name: ' 灵感记录 Bot ' } }]), step('改好了。')],
    })
    const { store, harness } = setup(model)
    await harness.send('secretary', '你的名字改一下')

    expect(store.get().bots.secretary.name).toBe('灵感记录 Bot')
    expect(events).toContainEqual({ kind: 'bot-renamed', botId: 'secretary', name: '灵感记录 Bot' })
  })

  it('remembers a user fact and shows it to every bot in later turns', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [{ name: 'remember', input: { text: '用户偏好北京时间', scope: 'user' } }]),
        step('记住了。'),
        step('好的。'),
      ],
    })
    const { harness } = setup(model)
    await harness.send('chief', '以后按北京时间安排')
    await harness.send('secretary', '明早提醒我开会')
    expect(systemOf(model, 2)).toContain('用户偏好北京时间')
  })

  it('records the message a reply quotes and shows the model the quote with its ref', async () => {
    const model = new MockLanguageModelV4({ doStream: [step('三件事。'), step('第一件是发布。')] })
    const { store, harness } = setup(model)
    await harness.send('chief', '今天要做什么')
    await harness.send('chief', '第一件呢', [], 2)

    const reply = store.history('chief').at(-2)
    expect(reply?.kind === 'user' && reply.quote).toEqual({ seq: 2, text: '三件事。' })
    const lastUser = transcriptOf(model, 1)
      .filter((message) => message.role === 'user')
      .at(-1)
    const content = lastUser?.role === 'user' ? lastUser.content : []
    expect(content).toEqual([
      { type: 'text', text: '（用户在回复 chief#2 这条消息，它的开头是：「三件事。」）\n第一件呢' },
    ])
  })

  it('stops sending a deleted message through a quote on a reply already recorded', async () => {
    const model = new MockLanguageModelV4({ doStream: [step('好'), step('继续')] })
    const { store, harness } = setup(model)
    store.append('chief', { kind: 'bot', text: '旧地址' })
    await harness.send('chief', '记下了', [], 1)
    harness.deleteMessages('chief', [1])
    await harness.send('chief', '下一件事')
    expect(JSON.stringify(transcriptOf(model, 1))).not.toContain('旧地址')
    expect(JSON.stringify(transcriptOf(model, 1))).toContain('记下了')
  })

  it('preserves a queued reply but drops its quote when the original is deleted', async () => {
    const { model, release, isBusy } = holdFirstTurn()
    const { store, harness } = setup(model)
    const first = harness.send('chief', '旧地址')
    await vi.waitFor(isBusy)
    const next = harness.send('chief', '下一件事', [], 1)
    harness.deleteMessages('chief', [1])
    release()
    await Promise.all([first, next])
    expect(JSON.stringify(transcriptOf(model, 1))).not.toContain('旧地址')
    const reply = store.history('chief').find((entry) => entry.kind === 'user')
    expect(reply?.text).toBe('下一件事')
    expect(reply?.quote).toBeUndefined()
  })

  it('retains a dismissed bot’s files if its database deletion fails', () => {
    const { store, harness } = setup(null)
    store.syncRoster([MAIN_BOT])
    const folder = path.join(dir, 'skills', 'secretary', 'notes')
    const file = path.join(folder, 'SKILL.md')
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(file, '笔记')
    vi.spyOn(store, 'deleteBot').mockImplementationOnce(() => {
      throw new Error('disk full')
    })
    expect(() => harness.deleteBot('secretary')).toThrow('disk full')
    expect(fs.readFileSync(file, 'utf8')).toBe('笔记')
    harness.deleteBot('secretary')
    expect(fs.existsSync(folder)).toBe(false)
  })

  it('allows deletion to be retried if the dismissed bot’s files are busy', () => {
    const { store, harness } = setup(null)
    store.syncRoster([MAIN_BOT])
    store.append('secretary', { kind: 'user', text: '保留' })
    const removal = vi.spyOn(fs, 'rmSync').mockImplementationOnce(() => {
      throw new Error('EBUSY')
    })
    try {
      expect(() => harness.deleteBot('secretary')).toThrow('EBUSY')
    } finally {
      removal.mockRestore()
    }
    expect(store.history('secretary')).toMatchObject([{ text: '保留' }])
    harness.deleteBot('secretary')
    expect(store.history('secretary')).toEqual([])
  })

  it('lets the user ignore a question without waking the bot, and take that back', async () => {
    const ask = { question: '今早的日报没跑成，现在补一次吗？', answers: ['现在补一次', '不补'] }
    const model = new MockLanguageModelV4({
      doStream: [step('今早 06:00 的日报没跑成。', [{ name: 'ask_user', input: ask }]), step()],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '日报呢')
    const asked = store.history('chief').find((entry) => entry.kind === 'tool' && entry.name === 'ask_user')
    const seq = asked?.seq ?? 0

    harness.ignoreAsk('chief', seq, true)
    expect(store.history('chief').at(-1)).toMatchObject({ kind: 'ask-ignored', ask: seq })
    expect(events.at(-1)).toEqual({ kind: 'decisions', botId: 'chief', count: 0 })
    harness.ignoreAsk('chief', seq, false)
    expect(store.decisionCount('chief')).toBe(1)
    expect(events.slice(-2)).toEqual([
      { kind: 'unignored', botId: 'chief', seq },
      { kind: 'decisions', botId: 'chief', count: 1 },
    ])
    expect(model.doStreamCalls).toHaveLength(2)
  })

  it('publishes only the remaining preview and reopened question count after deleting replies', () => {
    const { store, harness } = setup(null)
    store.append('chief', { kind: 'bot', text: '原来的回复' })
    const question = store.append('chief', {
      kind: 'tool',
      name: 'ask_user',
      output: { question: '现在补一次吗？', answers: ['补', '不补'] },
    })
    store.append('chief', { kind: 'user', text: '不用' })
    store.append('chief', { kind: 'bot', text: '好，那就不补了' })
    harness.deleteMessages('chief', [3, 4])
    expect(events).toEqual([
      {
        kind: 'deleted',
        botId: 'chief',
        seqs: [3, 4],
        count: 1,
        preview: { reply: '原来的回复', lastAt: question.at },
      },
    ])
  })

  it('refuses a stale deletion after the bot has left the roster', () => {
    const { store, harness } = setup(null)
    store.append('secretary', { kind: 'bot', text: '旧消息' })
    store.syncRoster([MAIN_BOT])
    expect(() => harness.deleteMessages('secretary', [1])).toThrow('未知的 Bot')
    expect(store.history('secretary')).toHaveLength(1)
    expect(events).toEqual([])
  })

  it('refuses to ignore what no longer waits on the user', () => {
    const { harness } = setup(new MockLanguageModelV4({ doStream: [] }))
    expect(() => harness.ignoreAsk('chief', 9, true)).toThrow('这件事已经不等你决定了')
  })

  it('puts a question to the user, counts it as waiting, and records the answer picked as a reply quoting it', async () => {
    const ask = { question: '今早的日报没跑成，现在补一次吗？', answers: ['现在补一次', '不补'] }
    const model = new MockLanguageModelV4({
      doStream: [step('今早 06:00 的日报没跑成。', [{ name: 'ask_user', input: ask }]), step(), step('好，这就补。')],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '日报呢')
    const asked = store.history('chief').find((entry) => entry.kind === 'tool' && entry.name === 'ask_user')
    expect(store.decisionCount('chief')).toBe(1)
    expect(events).toContainEqual({ kind: 'decisions', botId: 'chief', count: 1 })

    await harness.send('chief', '现在补一次', [], asked?.seq ?? null)
    const reply = store.history('chief').findLast((entry) => entry.kind === 'user')
    expect(reply?.kind === 'user' && reply.quote).toEqual({ seq: asked?.seq, text: ask.question })
    expect(store.decisionCount('chief')).toBe(0)
    expect(events).toContainEqual({ kind: 'decisions', botId: 'chief', count: 0 })
  })

  it('revises a decision twice without a quoted reply and matches a shared option only to the latest version', async () => {
    const ask = (question: string, replaces: number[]) =>
      step(undefined, [{ name: 'ask_user', input: { question, answers: ['按这个来', '再改'], replaces } }])
    const model = new MockLanguageModelV4({
      doStream: [
        ask('修复后开 PR 吗？', []),
        step(),
        ask('直接合到 main 吗？', [2]),
        step(),
        ask('合到 1.0.3 分支吗？', [4]),
        step(),
        step('收到'),
      ],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '改完怎么交付？')
    await harness.send('chief', '不开 PR，重新给我选项')
    await harness.send('chief', '分支不对，再改一下')
    expect(store.decisions('chief').map(({ seq }) => seq)).toEqual([6])
    expect(events.findLast((event) => event.kind === 'decisions')).toEqual({
      kind: 'decisions',
      botId: 'chief',
      count: 1,
    })
    expect(systemOf(model, 0)).toContain('replaces')
    const note = JSON.stringify(model.doStreamCalls[4].prompt.at(-1))
    expect(note).toContain('[4] 直接合到 main 吗？')
    expect(note).not.toContain('开 PR')
    await harness.send('chief', '按这个来')
    expect(store.history('chief').findLast((entry) => entry.kind === 'user')).toMatchObject({
      quote: { seq: 6, text: '合到 1.0.3 分支吗？' },
    })
    expect(store.decisionCount('chief')).toBe(0)
    expect(model.doGenerateCalls).toHaveLength(0)
  })

  it('retires just the old choice when the user takes a different route and the bot only replies in text', async () => {
    const question = 'worktree 想由 CC GUI 建但 MCP 没这接口，走哪条路？'
    const answers = ['手动建', '继续用 git', '写插件']
    const text = '你整理一下，我去开放一下这个入口，我应该怎么跟CCGUI客户端说呢？'
    const model = new MockLanguageModelV4({
      doStream: [step('可以这样向客户端提需求。'), step('收到。')],
      doGenerate: reviewResult('[{"seq":3,"evidence":"我去开放一下这个入口"}]'),
    })
    const { store, harness } = setup(model)
    store.append('chief', { kind: 'bot', text: '无关的早期记录' })
    store.append('chief', {
      kind: 'tool',
      name: 'ask_user',
      output: { question: '补日报吗？', answers: ['补', '不补'] },
    })
    store.append('chief', { kind: 'tool', name: 'ask_user', output: { question, answers } })
    await harness.send('chief', text)

    await vi.waitFor(() => expect(store.decisions('chief').map(({ seq }) => seq)).toEqual([2]))
    expect(model.doGenerateCalls).toHaveLength(1)
    const review = model.doGenerateCalls[0]
    expect(review.tools?.length ?? 0).toBe(0)
    const data = JSON.stringify(review.prompt)
    for (const item of [question, ...answers, text]) expect(data).toContain(item)
    expect(data).not.toContain('无关的早期记录')
    expect(store.history('chief').filter((entry) => entry.kind === 'user')).toEqual([
      expect.objectContaining({ text, seq: 4 }),
    ])
    expect(store.history('chief')[3]).not.toHaveProperty('quote')
    expect(store.history('chief').at(-1)).toMatchObject({ kind: 'ask-ignored', ask: 3, isAutomatic: true })
    expect(events.findLast((event) => event.kind === 'decisions')).toEqual({
      kind: 'decisions',
      botId: 'chief',
      count: 1,
    })
    expect(store.usageRuns(0)).toMatchObject([{ botId: 'chief', input: 2, output: 2 }])
    expect(() => harness.send('chief', '写插件', [], 3)).toThrow(strings().harness.askNotWaiting)
    await harness.send('chief', '补')
    expect(JSON.stringify(model.doStreamCalls[1].prompt)).toContain('自动收起')
    expect(JSON.stringify(model.doStreamCalls[1].prompt)).not.toContain('用户忽略了')
    expect(model.doGenerateCalls).toHaveLength(1)
    harness.ignoreAsk('chief', 3, false)
    expect(store.decisions('chief').map(({ seq }) => seq)).toEqual([3])
  })

  it('reviews a shared option together with the words that identify its question in the same turn', async () => {
    const model = new MockLanguageModelV4({
      doStream: [step('那就不补日报。')],
      doGenerate: reviewResult('[{"seq":1,"evidence":"我说的是补日报"}]'),
    })
    const { store, harness } = setup(model)
    for (const question of ['补日报吗？', '换方案吗？'])
      store.append('chief', { kind: 'tool', name: 'ask_user', output: { question, answers: ['好', '不用'] } })
    await Promise.all([harness.send('chief', '不用'), harness.send('chief', '我说的是补日报')])

    await vi.waitFor(() => expect(store.decisions('chief').map(({ seq }) => seq)).toEqual([2]))
    expect(model.doGenerateCalls).toHaveLength(1)
    expect(model.doGenerateCalls[0].prompt.at(-1)).toMatchObject({
      content: [{ text: expect.stringContaining('"messages":["不用","我说的是补日报"]') }],
    })
    expect(store.history('chief').at(-1)).toMatchObject({ kind: 'ask-ignored', ask: 1, isAutomatic: true })
  })

  it.each([
    { unified: 'other' as const, raw: undefined, count: 0 },
    { unified: 'other' as const, raw: 'unknown', count: 1 },
    { unified: 'length' as const, raw: 'length', count: 1 },
  ])(
    'accepts a complete review with an omitted finish reason but not an explicit failure ($raw)',
    async ({ unified, raw, count }) => {
      const model = new MockLanguageModelV4({
        doStream: [step('明早再发。')],
        doGenerate: {
          ...reviewResult('[{"seq":1,"evidence":"等明早一起发"}]'),
          finishReason: { unified, raw },
        },
      })
      const { store, harness } = setup(model)
      store.append('chief', {
        kind: 'tool',
        name: 'ask_user',
        output: { question: '什么时候发日报？', answers: ['现在发', '明早发'] },
      })
      await harness.send('chief', '日报等明早一起发吧')
      await vi.waitFor(() => expect(store.usageRuns(0)[0]?.input).toBe(2))
      expect(store.decisionCount('chief')).toBe(count)
    },
  )

  it.each(['[]', 'invalid', '[{"seq":1,"evidence":"我自己来"}]', '[{"seq":2,"evidence":"为什么"}]'])(
    'leaves a follow-up open unless the review identifies a pending question and actual user words (%s)',
    async (response) => {
      const model = new MockLanguageModelV4({
        doStream: [step('因为接口不支持。')],
        doGenerate: reviewResult(response),
      })
      const { store, harness } = setup(model)
      store.append('chief', {
        kind: 'tool',
        name: 'ask_user',
        output: { question: '怎么建？', answers: ['手动', '插件'] },
      })
      await harness.send('chief', '为什么不能直接建？')
      await vi.waitFor(() => expect(store.usageRuns(0)[0]?.input).toBe(2))
      expect(store.decisionCount('chief')).toBe(1)
      expect(events.some(({ kind }) => kind === 'error')).toBe(false)
    },
  )

  it('does not delay the reply or let a late review override a newer user action', async () => {
    const wait = Promise.withResolvers<void>()
    const model = new MockLanguageModelV4({
      doStream: [step('好的。'), step('收到。')],
      doGenerate: async () => {
        await wait.promise
        return reviewResult('[{"seq":1,"evidence":"我自己来"}]')
      },
    })
    const { store, harness } = setup(model)
    store.append('chief', {
      kind: 'tool',
      name: 'ask_user',
      output: { question: '怎么建？', answers: ['手动', '插件'] },
    })
    await harness.send('chief', '我自己来')
    await vi.waitFor(() => expect(model.doGenerateCalls).toHaveLength(1))
    await harness.send('chief', '插件', [], 1)
    wait.resolve()
    expect(model.doGenerateCalls[0].abortSignal?.aborted).toBe(true)
    expect(store.history('chief').some((entry) => entry.kind === 'ask-ignored')).toBe(false)
  })

  it('keeps the question open when the chat model cannot review it without sending it to another account', async () => {
    const main = new MockLanguageModelV4({ doGenerate: reviewResult('[]') })
    const chat = new MockLanguageModelV4({
      modelId: KIMI.model,
      doStream: [step('可以自己处理。')],
      doGenerate: async () => {
        throw new APICallError({ message: 'Unavailable', url: 'https://example.test', requestBodyValues: {} })
      },
    })
    const { store, harness } = setup(main, undefined, undefined, choicesOf({ [KIMI.model]: chat }))
    store.updateBot('chief', { model: KIMI })
    store.append('chief', {
      kind: 'tool',
      name: 'ask_user',
      output: { question: '怎么建？', answers: ['手动', '插件'] },
    })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await harness.send('chief', '我自己来')
      await vi.waitFor(() => expect(log).toHaveBeenCalledOnce())
      expect(main.doGenerateCalls).toHaveLength(0)
      expect(store.decisionCount('chief')).toBe(1)
      expect(events.some(({ kind }) => kind === 'error')).toBe(false)
    } finally {
      log.mockRestore()
    }
  })

  it('requires a replacement to name only open questions in this chat before retiring any of them', async () => {
    const question = { question: '怎么交付？', answers: ['开 PR', '直接提交'] }
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [{ name: 'ask_user', input: { ...question, replaces: [1, 2] } }]),
        step(undefined, [{ name: 'ask_user', input: { ...question, replaces: [1] } }]),
        step(),
      ],
    })
    const { store, harness } = setup(model)
    store.append('chief', { kind: 'tool', name: 'ask_user', output: question })
    store.append('chief', { kind: 'tool', name: 'ask_user', output: question })
    harness.ignoreAsk('chief', 2, true)
    await harness.send('chief', '再问一次')
    expect(store.history('chief')[4]).toMatchObject({ output: { error: expect.stringContaining('replaces') } })
    expect(store.decisions('chief').map(({ seq }) => seq)).toEqual([6])
  })

  it('asks the model to distinguish an independent question from a revision when it omits replaces', async () => {
    const question = { question: '补日报吗？', answers: ['补', '不补'] }
    const model = new MockLanguageModelV4({
      doGenerate: reviewResult('[]'),
      doStream: [
        step(undefined, [{ name: 'ask_user', input: question }]),
        step(undefined, [{ name: 'ask_user', input: { ...question, replaces: [] } }]),
        step(),
      ],
    })
    const { store, harness } = setup(model)
    store.append('chief', { kind: 'tool', name: 'ask_user', output: { question: '订票吗？', answers: ['订', '不订'] } })
    await harness.send('chief', '日报呢？')
    expect(store.decisions('chief').map(({ seq }) => seq)).toEqual([1, 4])
    expect(toolOutputs(store, 'ask_user')[1]).toContain('replaces')
  })

  it('refuses a late click on a superseded question without delivering an answer to the bot', () => {
    const { store, harness } = setup(null)
    const question = { question: '合入 main？', answers: ['同意', '取消'] }
    store.append('chief', { kind: 'tool', name: 'ask_user', output: question })
    store.append('chief', {
      kind: 'tool',
      name: 'ask_user',
      output: { ...question, question: '合入 1.0.3？', replaces: [1] },
    })
    expect(() => harness.send('chief', '同意', [], 1)).toThrow(strings().harness.askNotWaiting)
    expect(store.decisions('chief').map(({ seq }) => seq)).toEqual([2])
  })

  it('quotes a typed answer matching exactly one pending question and leaves the rest open', async () => {
    const model = new MockLanguageModelV4({
      doStream: [step('收到'), step('收到'), step('收到')],
      doGenerate: reviewResult('[]'),
    })
    const { store, harness } = setup(model)
    for (const [question, option] of [
      ['补日报吗？', '补日报'],
      ['换方案吗？', '换方案'],
    ])
      store.append('chief', { kind: 'tool', name: 'ask_user', output: { question, answers: [option, '不用'] } })
    await harness.send('chief', '明天几点开会？')
    await vi.waitFor(() => expect(store.usageRuns(0)[0]?.input).toBe(2))
    await harness.send('chief', '不用')
    await vi.waitFor(() => expect(store.usageRuns(0).map(({ input }) => input)).toEqual([2, 2]))
    expect(store.decisionCount('chief')).toBe(2)
    await harness.send('chief', ' 换方案 ')
    const reply = store.history('chief').findLast((entry) => entry.kind === 'user')
    expect(reply).toMatchObject({ quote: { seq: 2, text: '换方案吗？' } })
    expect(store.decisions('chief').map(({ seq }) => seq)).toEqual([1])
    expect(model.doGenerateCalls).toHaveLength(2)
  })

  it('recovers a duty card from a text-only draft without ever showing the unsupported claim', async () => {
    const claim = '已经做成卡片给你。'
    const plan = {
      purpose: '让每次发版都有据可查',
      responsibilities: [{ when: '发版前', what: '核对产物', how: '列出缺失项交给用户' }],
    }
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [{ name: 'search_history', input: { query: '发版' } }]),
        step(claim),
        step(undefined, [{ name: 'propose_duty', input: plan }]),
      ],
    })
    const { store, harness } = setup(model)
    store.append('secretary', { kind: 'user', text: '以后发版前都帮我核对产物' })
    await harness.send('secretary', strings().bot.duty.planStarter)

    expect(store.decisions('secretary')).toMatchObject([{ ask: { kind: 'duty', offer: { botId: 'secretary', plan } } }])
    expect(store.get().bots.secretary.duty.version).toBe(0)
    expect(store.history('secretary').some((entry) => entry.kind === 'bot')).toBe(false)
    expect(events.some((event) => event.kind === 'streaming' && event.text.includes(claim))).toBe(false)
    expect(events.some((event) => event.kind === 'error')).toBe(false)
    expect(model.doStreamCalls).toHaveLength(3)
    expect(JSON.stringify(model.doStreamCalls[2].prompt.at(-1))).toContain('propose_duty')
  })

  it('allows a real question when there is too little to draft a first duty', async () => {
    const question = { question: '你主要想让我管什么？', answers: ['安排日程', '整理资料'] }
    const model = new MockLanguageModelV4({ doStream: [step(undefined, [{ name: 'ask_user', input: question }])] })
    const { store, harness } = setup(model, () => ({ chatSteps: 1 }))
    harness.setDebug(true)
    await harness.send('secretary', strings().bot.duty.planStarter)
    expect(store.decisions('secretary')).toMatchObject([{ ask: { kind: 'question', question } }])
    expect(events.some((event) => event.kind === 'error')).toBe(false)
    expect(events.findLast((event) => event.kind === 'trace')).toMatchObject({ trace: { finishReason: 'stop' } })
  })

  it('reports a missing duty card after one correction, even if a tool call failed first', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [{ name: 'propose_duty', input: { purpose: '发版', responsibilities: [] } }]),
        step('已经出卡。'),
        step('真的出卡了。'),
      ],
    })
    const { store, harness } = setup(model)
    await harness.send('secretary', strings().bot.duty.planStarter)
    expect(events).toContainEqual(
      expect.objectContaining({ kind: 'error', message: expect.stringContaining('职责卡') }),
    )
    expect(model.doStreamCalls).toHaveLength(3)
    expect(store.decisions('secretary')).toEqual([])
    expect(store.history('secretary').some((entry) => entry.kind === 'bot')).toBe(false)
  })

  it('keeps an edited duty request in ordinary chat', async () => {
    const model = new MockLanguageModelV4({ doStream: [step('好的，先聊聊。')] })
    const { store, harness } = setup(model)
    await harness.send('secretary', strings().bot.duty.planStarter + ' 先别出卡，我们聊聊。')
    expect(store.history('secretary').at(-1)).toMatchObject({ kind: 'bot', text: '好的，先聊聊。' })
  })

  it('searches this bot’s own work when drafting its first duty, even for the main bot', async () => {
    const plan = {
      purpose: '让发版前的检查有据可查',
      responsibilities: [{ when: '发版前', what: '检查产物', how: '列出缺失的文件' }],
    }
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [{ name: 'search_history', input: { query: '发版' } }]),
        step(undefined, [{ name: 'propose_duty', input: { ...plan, botId: 'secretary' } }]),
        step(undefined, [{ name: 'propose_duty', input: plan }]),
      ],
    })
    const { store, harness } = setup(model)
    store.append('chief', { kind: 'user', text: '发版前检查产物' })
    store.append('secretary', { kind: 'user', text: '发版后写推文' })
    await harness.send('chief', strings().bot.duty.planStarter)
    const [found] = toolOutputs(store, 'search_history')
    expect(found).toContain('发版前检查产物')
    expect(found).not.toContain('发版后写推文')
    expect(store.decisions('chief')).toMatchObject([{ ask: { kind: 'duty', offer: { botId: 'chief', plan } } }])
  })

  it('keeps the full draft available when the user asks for edits before agreeing', async () => {
    const plan = {
      purpose: '减少发版时的遗漏',
      responsibilities: ['核对产物', '整理说明'].map((what) => ({ when: '发版前', what, how: '核对内容'.repeat(25) })),
      outOfScope: [{ what: '改工作流', owner: '研发' }],
    }
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [{ name: 'propose_duty', input: plan }]), step('知道了。')],
    })
    const { harness } = setup(model)
    await harness.send('secretary', strings().bot.duty.planStarter)
    await harness.send('secretary', '删掉第一条，其他照旧')
    expect(JSON.stringify(transcriptOf(model, 1))).toContain('改工作流')
  })

  it.each(['chief', 'secretary'])('updates both chats after accepting the secretary’s duty in %s', async (chat) => {
    const { store, harness } = setup(new MockLanguageModelV4({ doStream: [step('好的')] }))
    const propose = (botId: string) => {
      const plan = { purpose: '整理日程', responsibilities: [], outOfScope: [] }
      const output = offerDuty(store, 'secretary', plan, [], false)
      store.append(botId, { kind: 'tool', name: 'propose_duty', output })
      return output.offer
    }
    const offers = new Map(['chief', 'secretary'].map((id) => [id, propose(id)]))
    harness.answerDutyOffer(chat, offers.get(chat) ?? '', true, false)
    for (const botId of offers.keys()) {
      expect(store.decisionCount(botId)).toBe(0)
      expect(events).toContainEqual({ kind: 'decisions', botId, count: 0 })
    }
    await vi.waitFor(() => expect(store.history(chat).at(-1)?.kind).toBe('bot'))
  })

  it('refuses to quote a message that is not in this chat, and records nothing', async () => {
    const { store, harness } = setup(new MockLanguageModelV4({ doStream: [step('好。')] }))
    expect(() => harness.send('chief', '这条呢', [], 9)).toThrow('要回复的那条消息不在这段聊天里')
    expect(store.history('chief')).toEqual([])
  })

  it.each([
    { rawValue: { id: 'chatcmpl-42', choices: [] }, requestId: 'chatcmpl-42' },
    { rawValue: { type: 'response.created', response: { id: 'resp_42' } }, requestId: 'resp_42' },
    { rawValue: { type: 'message_start', message: { id: 'msg_42' } }, requestId: 'msg_42' },
    { rawValue: { type: 'response.output_item.added', id: 'item_42' }, requestId: undefined },
  ])(
    "records the API's response id ($requestId) only on paragraphs from that response",
    async ({ rawValue, requestId }) => {
      const withId = {
        stream: simulateReadableStream({
          chunks: [
            { type: 'stream-start' as const, warnings: [] },
            { type: 'raw' as const, rawValue },
            { type: 'text-start' as const, id: 't' },
            { type: 'text-delta' as const, id: 't', delta: '好的。' },
            { type: 'text-end' as const, id: 't' },
            { type: 'finish' as const, finishReason: { unified: 'stop' as const, raw: undefined }, usage },
          ],
        }),
      }
      const { store, harness } = setup(new MockLanguageModelV4({ doStream: [withId, step('收到。')] }))
      await harness.send('chief', '在吗')
      await harness.send('chief', '还在吗')

      const replies = store.history('chief').filter((entry) => entry.kind === 'bot')
      expect(replies.map((entry) => entry.kind === 'bot' && entry.requestId)).toEqual([requestId, undefined])
    },
  )

  it('records on each reply the model that wrote it', async () => {
    const { store, harness } = setup(new MockLanguageModelV4({ modelId: 'deepseek-flash', doStream: [step('在。')] }))
    await harness.send('chief', '在吗')
    expect(store.history('chief').at(-1)).toMatchObject({ kind: 'bot', model: 'deepseek-flash' })
  })

  it('records why a tool call failed, so the model can read the reason', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [
          { name: 'forget', input: { id: 'u-missing' } },
          { name: 'create_bot', input: { name: '   ', purpose: '没有名字' } },
          { name: 'read_history', input: { ref: 'chief#999' } },
          { name: 'read_history', input: { ref: 'ghost#1' } },
          { name: 'read_history', input: { ref: 'chief 12' } },
        ]),
        step('没成功。'),
      ],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '忘掉那条')
    const outputs = toolOutputs(store, 'forget', 'create_bot', 'read_history')
    // a rejected input is recorded before the tools that ran, so the order is not the call order
    expect(outputs).toHaveLength(5)
    expect(outputs).toEqual(
      expect.arrayContaining([
        expect.stringContaining('没有 id 为 u-missing 的记忆'),
        expect.stringContaining('Invalid input for tool create_bot'), // a blank name is refused before the bot exists
        expect.stringContaining('没有这条记录：chief#999'),
        expect.stringContaining('没有 id 为 ghost 的 Bot'),
        expect.stringContaining('ref 形如 chief#12'),
      ]),
    )
  })

  it('creates a routine, then pauses it in a later turn, telling the panel each time', async () => {
    const create = new MockLanguageModelV4({
      doStream: [
        step(undefined, [
          {
            name: 'create_routine',
            input: { name: '日报', prompt: '写日报', cron: '0 8 * * *', timezone: 'Asia/Shanghai' },
          },
        ]),
        step('建好了。'),
      ],
    })
    const { store, harness } = setup(create)
    await harness.send('chief', '每天 8 点写日报')
    const [routine] = store.get().bots.chief.routines
    expect(routine).toMatchObject({ name: '日报', cron: '0 8 * * *', timezone: 'Asia/Shanghai', isEnabled: true })

    const pause = new MockLanguageModelV4({
      doStream: [
        step(undefined, [
          { name: 'set_routine_enabled', input: { id: routine.id, isEnabled: false } },
          { name: 'delete_routine', input: { id: 'r-missing' } },
        ]),
        step('暂停了。'),
      ],
    })
    const later = createHarness({
      store,
      workspace: createWorkspace(path.join(dir, 'library')),
      skills: createSkills({ dir: path.join(dir, 'skills'), store, emit: () => {} }),
      getModel: () => pause,
      models: choicesOf(),
      searchConfig: () => null,
      windowTokensOf: () => 1_000_000,
      mcp: NO_MCP,
      codingAgents: NO_CODING_AGENTS,
      cliTools: NO_CLI_TOOLS,
      emit: (e) => events.push(e),
      limits: () => DEFAULT_LIMITS,
      isOkrOn: () => true,
    })
    await later.send('chief', '先暂停')
    expect(systemOf(pause, 0)).toContain(`[${routine.id}] 日报：0 8 * * *（Asia/Shanghai）`)
    expect(store.get().bots.chief.routines[0].isEnabled).toBe(false)
    const panelUpdates = events.flatMap((e) => (e.kind === 'routines' ? [e.routines.map((r) => r.isEnabled)] : []))
    expect(panelUpdates).toEqual([[true], [false]])
    const outputs = toolOutputs(store, 'delete_routine')
    expect(outputs.some((output) => output.includes('没有 id 为 r-missing 的例行任务'))).toBe(true)
  })

  it('saves a flow the user agreed to, tells the panel, and shows its steps to later turns', async () => {
    const input = {
      name: '发版说明',
      when: '准备发版时',
      steps: ['列出上个 tag 以来合并的 PR', '按新功能、修复、其他分组'],
      notes: ['贴到 Release 之前先给用户看'],
    }
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [{ name: 'save_flow', input }]), step('存好了。'), step('好的。')],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '以后都这么弄')
    const [flow] = store.get().bots.chief.flows
    expect(flow).toMatchObject(input)
    expect(toolOutputs(store, 'save_flow')).toEqual([expect.stringContaining(`[发版说明](flow:${flow.id})`)])
    expect(events).toContainEqual({ kind: 'flows', botId: 'chief', flows: [flow] })

    await harness.send('chief', '下周发版')
    expect(systemOf(model, 2)).toContain(`[${flow.id}] 发版说明（什么时候用：准备发版时）`)
    expect(systemOf(model, 2)).toContain('1. 列出上个 tag 以来合并的 PR')
    expect(systemOf(model, 2)).toContain('注意：贴到 Release 之前先给用户看')
  })

  it('rewrites a flow by its id, and refuses an id it does not have or a rewrite that leaves out the notes', async () => {
    const steps = ['列出合并的 PR', '草稿先发给用户确认']
    const notes = ['贴之前先给用户看', '不超过 20 条']
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [
          { name: 'save_flow', input: { id: 'f1', name: '发版说明', when: '准备发版时', steps } },
          { name: 'save_flow', input: { id: 'f1', name: '发版说明', when: '准备发版时', steps, notes } },
          { name: 'save_flow', input: { id: 'f-missing', name: '周报', when: '周五', steps: ['汇总'], notes: [] } },
        ]),
        step('改好了。'),
      ],
    })
    const { store, harness } = setup(model)
    withFlow(store)
    await harness.send('chief', '以后草稿先给我看')
    const [flow] = store.get().bots.chief.flows
    expect(store.get().bots.chief.flows).toHaveLength(1)
    expect(flow).toMatchObject({ id: 'f1', steps, notes })
    expect(flow.updatedAt).toBeGreaterThan(1)
    const outputs = toolOutputs(store, 'save_flow')
    expect(outputs.some((output) => output.includes('notes'))).toBe(true)
    expect(outputs.some((output) => output.includes('没有 id 为 f-missing 的流程'))).toBe(true)
  })

  it('takes an empty id as a new flow, never storing one without an id', async () => {
    const input = { id: '', name: '周报', when: '周五', steps: ['汇总'], notes: [] }
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [{ name: 'save_flow', input }]), step(undefined, [{ name: 'save_flow', input }])],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '存两次')
    const ids = store.get().bots.chief.flows.map((flow) => flow.id)
    expect(ids).toHaveLength(2)
    expect(ids.every((id) => id.length > 0)).toBe(true)
    expect(new Set(ids).size).toBe(2)
  })

  it('refuses flows past their total length, which goes into every system prompt', async () => {
    const long = (n: number) => `${n}${'很长的一步'.repeat(58)}`
    const input = (n: number) => ({ name: `流程${n}`, when: '随时', steps: [1, 2, 3, 4, 5, 6].map(long), notes: [] })
    const saves = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => ({ name: 'save_flow', input: input(n) }))
    const model = new MockLanguageModelV4({ doStream: [step(undefined, saves), step('存不下了。')] })
    const { store, harness } = setup(model)
    await harness.send('chief', '全存上')
    const outputs = toolOutputs(store, 'save_flow')
    expect(outputs.some((output) => output.includes('流程加起来超过'))).toBe(true)
    const chars = store.get().bots.chief.flows.flatMap((flow) => [flow.name, flow.when, ...flow.steps, ...flow.notes])
    expect(chars.join('').length).toBeLessThanOrEqual(20_000)
  })

  it('refuses a new flow past the limit, and deletes a flow it no longer needs', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [
          { name: 'save_flow', input: { name: '周报', when: '周五', steps: ['汇总'], notes: [] } },
          { name: 'delete_flow', input: { id: 'f1' } },
        ]),
        step('好了。'),
      ],
    })
    const { store, harness } = setup(model, () => ({ maxFlows: 1 }))
    withFlow(store)
    await harness.send('chief', '周报也存一个，发版那个不要了')
    expect(toolOutputs(store, 'save_flow')).toEqual([expect.stringContaining('最多 1 个流程')])
    expect(store.get().bots.chief.flows).toEqual([])
  })

  it('refuses to delete a flow a routine follows, saying what to do instead', async () => {
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [{ name: 'delete_flow', input: { id: 'f1' } }]), step('删不了。')],
    })
    const { store, harness } = setup(model)
    withFlow(store)
    store.updateBot('chief', {
      routines: [
        {
          id: 'r1',
          name: '周五发版',
          prompt: '整理',
          cron: '0 9 * * 5',
          timezone: 'Asia/Shanghai',
          isEnabled: true,
          flowId: 'f1',
        },
      ],
    })
    await harness.send('chief', '发版流程不要了')
    expect(toolOutputs(store, 'delete_flow')).toEqual([expect.stringContaining('例行任务「周五发版」[r1]')])
    expect(store.get().bots.chief.flows).toHaveLength(1)
  })

  it('creates a routine that runs by one of its flows, and refuses a flow it does not have', async () => {
    const routine = { name: '发版说明', prompt: '整理本周发版说明', cron: '0 9 * * 5', timezone: 'Asia/Shanghai' }
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [
          { name: 'create_routine', input: { ...routine, flowId: 'f1' } },
          { name: 'create_routine', input: { ...routine, flowId: 'f-missing' } },
        ]),
        step('建好了。'),
      ],
    })
    const { store, harness } = setup(model)
    withFlow(store)
    await harness.send('chief', '每周五按发版流程整理')
    expect(store.get().bots.chief.routines).toMatchObject([{ name: '发版说明', flowId: 'f1' }])
    expect(toolOutputs(store, 'create_routine').some((output) => output.includes('没有 id 为 f-missing 的流程'))).toBe(
      true,
    )
  })

  it('hooks an existing routine onto one of its flows, telling the panel, and refuses a flow it does not have', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [
          { name: 'set_routine_flow', input: { id: 'r1', flowId: 'f1' } },
          { name: 'set_routine_flow', input: { id: 'r1', flowId: 'f-missing' } },
        ]),
        step('挂好了。'),
      ],
    })
    const { store, harness } = setup(model)
    withFlow(store)
    store.updateBot('chief', {
      routines: [
        { id: 'r1', name: '周五发版', prompt: '整理', cron: '0 9 * * 5', timezone: 'Asia/Shanghai', isEnabled: true },
      ],
    })
    await harness.send('chief', '周五发版按发版流程做')
    expect(store.get().bots.chief.routines).toMatchObject([{ id: 'r1', flowId: 'f1' }])
    expect(events).toContainEqual({
      kind: 'routines',
      botId: 'chief',
      routines: [expect.objectContaining({ flowId: 'f1' })],
    })
    expect(
      toolOutputs(store, 'set_routine_flow').some((output) => output.includes('没有 id 为 f-missing 的流程')),
    ).toBe(true)
  })

  /** A model whose first turn waits until `release` is called, so messages can arrive while it runs. */
  function holdFirstTurn() {
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    let calls = 0
    const model = new MockLanguageModelV4({
      doStream: async () => {
        calls += 1
        if (calls > 1) return step('B 和 C 一起回答')
        await held
        return step('A 的回答')
      },
    })
    const isBusy = () => expect(events).toContainEqual(expect.objectContaining({ kind: 'busy', busy: true }))
    return { model, release, isBusy }
  }

  it('answers the messages that arrived during a turn together, in one next turn', async () => {
    const { model, release, isBusy } = holdFirstTurn()
    const { store, harness } = setup(model)
    const first = harness.send('chief', 'A')
    await vi.waitFor(isBusy)
    const later = [harness.send('chief', 'B'), harness.send('chief', 'C')]
    release()
    await Promise.all([first, ...later])
    expect(model.doStreamCalls).toHaveLength(2)
    expect(store.history('chief').map((e) => ('text' in e ? e.text : ''))).toEqual([
      'A',
      'A 的回答',
      'B',
      'C',
      'B 和 C 一起回答',
    ])
  })

  it('shows messages that arrive during a turn as queued until the next turn reads them', async () => {
    const { model, release, isBusy } = holdFirstTurn()
    const { harness } = setup(model)
    const first = harness.send('chief', 'A')
    await vi.waitFor(isBusy)
    const later = [harness.send('chief', 'B'), harness.send('chief', 'C')]
    release()
    await Promise.all([first, ...later])
    const queued = events.flatMap((e) => (e.kind === 'queued' ? [e.texts] : []))
    expect(queued).toEqual([['B'], ['B', 'C'], []])
    const cleared = events.findIndex((e) => e.kind === 'queued' && e.texts.length === 0)
    const recorded = events.findIndex((e) => e.kind === 'entry' && e.entry.kind === 'user' && e.entry.text === 'B')
    expect(cleared).toBeLessThan(recorded) // the queued bubble gives way to the recorded message, never both at once
  })

  it('shows a message of attachments only, sent during a turn, as a queued attachment', async () => {
    const { model, release, isBusy } = holdFirstTurn()
    const { harness } = setup(model)
    const first = harness.send('chief', 'A')
    await vi.waitFor(isBusy)
    const later = harness.send('chief', '', [{ name: '猫.png', data: new Uint8Array([7]) }])
    release()
    await Promise.all([first, later])
    const queued = events.flatMap((e) => (e.kind === 'queued' ? [e.texts] : []))
    expect(queued).toEqual([['（附件）'], []])
  })

  it('restores an interrupted queue once in send order, without executing it or replaying a consumed queue', async () => {
    const { model, release, isBusy } = holdFirstTurn()
    const { store, harness } = setup(model)
    const first = harness.send('chief', 'A')
    await vi.waitFor(isBusy)
    const later = [
      harness.send('chief', '不要发布', [{ name: '稿件.txt', data: new Uint8Array([7]) }], 1),
      harness.send('chief', '改成内部版'),
    ]
    const snapshot = path.join(dir, 'queue.db')
    try {
      expect(store.history('chief')).toMatchObject([{ text: 'A' }])
      store.backupTo(snapshot)
    } finally {
      release()
      await Promise.all([first, ...later])
      store.close()
    }
    const restarted = new MockLanguageModelV4({ doStream: [step('在')] })
    const normal = setup(restarted).store
    expect(normal.history('chief').map((entry) => entry.kind)).toEqual(['user', 'bot', 'user', 'user', 'bot'])
    normal.close()
    fs.renameSync(snapshot, path.join(dir, 'app.db'))
    for (let index = 0; index < 2; index++) {
      const reopened = setup(restarted).store
      expect(reopened.history('chief')).toMatchObject([
        { kind: 'user', text: 'A' },
        {
          kind: 'unsent',
          text: '不要发布',
          attachments: [expect.stringMatching(/稿件\.txt$/)],
          quote: { seq: 1, text: 'A' },
        },
        { kind: 'unsent', text: '改成内部版' },
      ])
      reopened.close()
    }
    const resumed = setup(restarted)
    expect(restarted.doStreamCalls).toHaveLength(0)
    await resumed.harness.send('chief', '在吗')
    expect(restarted.doStreamCalls).toHaveLength(1)
    expect(JSON.stringify(transcriptOf(restarted, 0))).not.toMatch(/不要发布|改成内部版|稿件/)
  })

  it('keeps an unsent answer out of decisions and model history tools', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [{ name: 'search_history', input: { query: '机密草稿' } }]),
        step(undefined, [{ name: 'read_history', input: { ref: 'chief#1', around: 2 } }]),
        step('好。'),
      ],
    })
    const { store, harness } = setup(model)
    store.append('chief', { kind: 'tool', name: 'ask_user', output: { question: '发布吗', answers: ['是', '否'] } })
    store.append('chief', { kind: 'unsent', text: '发布机密草稿', quote: { seq: 1, text: '发布吗' } })
    expect(store.decisionCount('chief')).toBe(1)
    await harness.send('chief', '核对记录', [], 1)
    const [found, opened] = toolOutputs(store, 'search_history', 'read_history')
    expect(found).toBe('[]')
    expect(opened).not.toContain('发布机密草稿')
    harness.deleteMessages('chief', [2])
    expect(store.history('chief').map((entry) => entry.seq)).not.toContain(2)
  })

  it('leaves the content of unsent messages out of the summary', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: {
        content: [{ type: 'text', text: '继续讨论周报' }],
        finishReason: { unified: 'stop', raw: undefined },
        usage,
        warnings: [],
      },
      doStream: [step('好')],
    })
    const { store, harness } = setup(model, () => ({ recentEntries: 1 }))
    store.append('chief', { kind: 'unsent', text: '发布机密草稿' })
    store.append('chief', { kind: 'user', text: '继续整理周报' })
    await harness.send('chief', '继续')
    const prompt = JSON.stringify(model.doGenerateCalls[0].prompt)
    expect(prompt).toContain('继续整理周报')
    expect(prompt).not.toContain('发布机密草稿')
  })

  /** The run ids of the chat turns started so far, oldest first. */
  const startedRuns = () => events.flatMap((e) => (e.kind === 'busy' && e.busy ? [e.runId] : []))

  it('stops a reply the user stops, keeping what it wrote so far, without an error', async () => {
    const model = new MockLanguageModelV4({ doStream: async ({ abortSignal }) => stalled(abortSignal, '写到一半') })
    const { store, harness } = setup(model)
    const reply = harness.send('chief', '写首长诗')
    await vi.waitFor(() => expect(events).toContainEqual({ kind: 'streaming', botId: 'chief', text: '写到一半' }))
    harness.stopReply('chief', startedRuns()[0])
    await reply
    expect(store.history('chief').at(-1)).toMatchObject({ kind: 'bot', text: '写到一半' })
    expect(events.filter((e) => e.kind === 'error')).toEqual([])
    expect(events.filter((e) => e.kind === 'busy').at(-1)).toMatchObject({ busy: false })
  })

  it('answers the messages queued behind a stopped reply in the next turn', async () => {
    let isFirst = true
    const model = new MockLanguageModelV4({
      doStream: async ({ abortSignal }) => {
        if (!isFirst) return step('B 的回答')
        isFirst = false
        return stalled(abortSignal)
      },
    })
    const { store, harness } = setup(model)
    const first = harness.send('chief', 'A')
    await vi.waitFor(() => expect(model.doStreamCalls).toHaveLength(1))
    const later = harness.send('chief', 'B')
    harness.stopReply('chief', startedRuns()[0])
    await Promise.all([first, later])
    expect(store.history('chief').map((e) => ('text' in e ? e.text : ''))).toEqual(['A', 'B', 'B 的回答'])
  })

  it('leaves the next turn running when a stop meant for the one before it comes late', async () => {
    let release = () => {}
    const released = new Promise<void>((resolve) => {
      release = resolve
    })
    let isFirst = true
    const model = new MockLanguageModelV4({
      doStream: async ({ abortSignal }) => {
        if (!isFirst) return released.then(() => step('B 的回答'))
        isFirst = false
        return stalled(abortSignal)
      },
    })
    const { store, harness } = setup(model)
    const first = harness.send('chief', 'A')
    await vi.waitFor(() => expect(model.doStreamCalls).toHaveLength(1))
    const later = harness.send('chief', 'B')
    const [firstRun] = startedRuns()
    harness.stopReply('chief', firstRun)
    await vi.waitFor(() => expect(model.doStreamCalls).toHaveLength(2))
    harness.stopReply('chief', firstRun)
    release()
    await Promise.all([first, later])
    expect(store.history('chief').at(-1)).toMatchObject({ kind: 'bot', text: 'B 的回答' })
  })

  it('records the result of a tool call under way before stopping, and starts no further step', async () => {
    let release = () => {}
    const released = new Promise<void>((resolve) => {
      release = resolve
    })
    const model = new MockLanguageModelV4({
      doStream: async () =>
        model.doStreamCalls.length === 1
          ? step(undefined, [{ name: 'list_models', input: { accountId: 'kimi' } }])
          : step('停了以后不该说的话'),
    })
    const slowList: ModelChoices = { ...choicesOf(), listModels: () => released.then(() => ['kimi-k2']) }
    const { store, harness } = setup(model, () => ({}), NO_MCP, slowList)
    const reply = harness.send('chief', '有哪些模型')
    await vi.waitFor(() => expect(events).toContainEqual(expect.objectContaining({ kind: 'activity' })))
    harness.stopReply('chief', startedRuns()[0])
    release()
    await reply
    expect(toolOutputs(store, 'list_models')).toEqual([JSON.stringify({ models: ['kimi-k2'] })])
    expect(JSON.stringify(store.history('chief'))).not.toContain('停了以后不该说的话')
  })

  it('ends a reply whose model goes silent mid-answer with an error, instead of waiting forever', async () => {
    const model = new MockLanguageModelV4({ doStream: async ({ abortSignal }) => stalled(abortSignal, '写到一半') })
    const { harness } = setup(model, () => ({ modelSilenceSeconds: 0.05 }))
    await harness.send('chief', '写首长诗')
    expect(events).toContainEqual(
      expect.objectContaining({ kind: 'error', message: expect.stringContaining('没有回应') }),
    )
  })

  it('tells the user a reply that used up its steps mid-work may be unfinished, instead of stopping quietly', async () => {
    const working = () => step('再记一条', [{ name: 'remember', input: { text: '喜欢简洁', scope: 'user' } }])
    const model = new MockLanguageModelV4({ doStream: [working(), working()] })
    const { harness } = setup(model, () => ({ chatSteps: 2 }))
    await harness.send('chief', '把我的偏好都记下来')
    expect(events).toContainEqual(
      expect.objectContaining({ kind: 'error', message: expect.stringContaining('用完了 2 步') }),
    )
  })

  it('finds an old message by keyword and opens it with the conversation around it', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [{ name: 'search_history', input: { query: '周报格式' } }]),
        step(undefined, [{ name: 'read_history', input: { ref: 'chief#3', around: 1 } }]),
        step('找到了。'),
      ],
    })
    const { store, harness } = setup(model)
    for (const text of ['早', '早上好', '周报格式定成三段', '好的，按三段写', '谢谢'])
      store.append('chief', { kind: 'user', text })
    await harness.send('chief', '上次周报格式怎么定的？')
    const [found] = toolOutputs(store, 'search_history')
    expect(found).toContain('"ref":"chief#3"')
    const [opened] = toolOutputs(store, 'read_history')
    expect(opened).toContain('早上好')
    expect(opened).toContain('好的，按三段写')
    expect(opened).not.toContain('谢谢')
    expect(opened).toContain('"ref":"chief#4"')
  })

  it('keeps the task ref when searching or opening a short conclusion, even outside the recent tasks', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [{ name: 'search_history', input: { query: '上季复盘' } }]),
        step(undefined, [{ name: 'read_history', input: { ref: 'chief#1', around: 0 } }]),
        step('找到原委托。'),
      ],
    })
    const { store, harness } = setup(model)
    store.append('chief', { kind: 'task-result', taskId: 't1', title: '上季复盘', status: 'done', text: '三件事' })
    await harness.send('chief', '查一下上次的结论')
    for (const tool of ['search_history', 'read_history']) {
      const [result] = toolOutputs(store, tool)
      expect(result).toContain('"ref":"chief#1"')
      expect(result).toContain('"taskRef":"t1#1"')
    }
  })

  it('finds the latest matches across all bots, not only those of the bot listed last', async () => {
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [{ name: 'search_history', input: { query: '周报' } }]), step('找到了。')],
    })
    const { store, harness } = setup(model)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    for (let n = 1; n <= 20; n++) store.append('secretary', { kind: 'user', text: `周报 ${n}` })
    vi.setSystemTime(new Date('2026-02-01T00:00:00Z'))
    store.append('chief', { kind: 'user', text: '新的周报' })
    vi.useRealTimers()
    await harness.send('chief', '上次的周报呢？')
    const [found] = toolOutputs(store, 'search_history')
    expect(found).toContain('"ref":"chief#1"')
    expect(found).not.toContain('"ref":"secretary#1"')
  })

  it('shows the tool calls inside an opened stretch of history as one-line notes, not their full output', async () => {
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [{ name: 'read_history', input: { ref: 'chief#1', around: 3 } }]), step('看到了。')],
    })
    const { store, harness } = setup(model)
    store.append('chief', { kind: 'user', text: '读一下那个网页' })
    store.append('chief', {
      kind: 'tool',
      name: 'fetch_url',
      input: { url: 'https://a.example' },
      output: 'x'.repeat(500),
    })
    store.append('chief', {
      kind: 'tool',
      name: 'forget',
      input: { id: 'u1' },
      output: { error: '没有 id 为 u1 的记忆' },
    })
    store.append('chief', { kind: 'bot', text: '读完了' })
    await harness.send('chief', '刚才你真的读了吗？')
    const [opened] = toolOutputs(store, 'read_history')
    expect(opened).toContain('"ref":"chief#2"')
    expect(opened).toContain('调用了 fetch_url')
    expect(opened).toContain('当时拿到了 500 字的结果（这里不再重复原文）')
    expect(opened).toContain('调用 forget 失败')
    expect(opened).not.toContain('x'.repeat(100))
  })

  it('opens a long message one window at a time, keeping the messages around it to a short preview', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [{ name: 'read_history', input: { ref: 'chief#2', around: 1 } }]),
        step(undefined, [{ name: 'read_history', input: { ref: 'chief#2', around: 0, offset: 20_000 } }]),
        step('读完了。'),
      ],
    })
    const { store, harness } = setup(model)
    store.append('chief', { kind: 'user', text: 'b'.repeat(500) })
    store.append('chief', { kind: 'user', text: 'a'.repeat(25_000) })
    store.append('chief', { kind: 'bot', text: '收到' })
    await harness.send('chief', '再看看那段日志')
    const [first, second] = toolOutputs(store, 'read_history')
    expect(first).toContain('用 offset=20000 再读')
    expect(first).toContain('共 500 字，打开这条的 ref 看全文')
    expect(first).not.toContain('b'.repeat(301))
    expect(second).toContain('已到结尾')
  })

  it("opens a stretch of a task's transcript, naming the bot the task ran as", async () => {
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [{ name: 'read_history', input: { ref: 't1#2', around: 1 } }]), step('看到了。')],
    })
    const { store, harness } = setup(model)
    store.saveTask({
      id: 't1',
      botId: 'secretary',
      requestedBy: 'chief',
      source: { kind: 'chat' },
      title: '查日程',
      status: 'done',
      statusText: '',
      createdAt: 1,
    })
    store.append('t1', { kind: 'from-bot', from: 'chief', text: '查明天的日程' })
    store.append('t1', { kind: 'bot', text: '明天 10 点开会' })
    await harness.send('chief', '那个任务查到什么了？')
    const [opened] = toolOutputs(store, 'read_history')
    expect(opened).toContain('"ref":"t1#1","who":"委托自 CEO"')
    expect(opened).toContain('"ref":"t1#2","who":"秘书"')
  })

  it('reminds the model of the tools it called in earlier turns, one line each, without their output', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [{ name: 'search_history', input: { query: '周报' } }]),
        step('找到了。'),
        step('刚才查了历史。'),
      ],
    })
    const { store, harness } = setup(model)
    store.append('chief', { kind: 'user', text: `周报${'z'.repeat(500)}` })
    await harness.send('chief', '找一下周报')
    await harness.send('chief', '你刚才真的查了吗？')
    const later = JSON.stringify(model.doStreamCalls[2].prompt)
    expect(later).toContain('系统记录，不是用户发的')
    expect(later).toContain('调用了 search_history')
    expect(later).toContain('字的结果（这里不再重复原文）')
    expect(later).not.toContain('打开这条的 ref 看全文')
  })

  it('reports an error when the model stream ends without finishing, instead of staying silent', async () => {
    const interrupted = {
      stream: simulateReadableStream({
        chunks: [
          { type: 'stream-start' as const, warnings: [] },
          { type: 'finish' as const, finishReason: { unified: 'interrupted' as const, raw: undefined }, usage },
        ],
      }),
    }
    const { harness } = setup(new MockLanguageModelV4({ doStream: [interrupted] }))
    await harness.send('chief', '你都会些什么？')
    expect(events).toContainEqual(expect.objectContaining({ kind: 'error', message: expect.stringContaining('/v1') }))
  })

  it('asks for a key and records nothing when there is no model', async () => {
    const { store, harness } = setup(null)
    await harness.send('chief', 'hi')
    expect(events).toContainEqual(expect.objectContaining({ kind: 'error', code: 'no-key' }))
    expect(store.history('chief')).toEqual([])
  })

  it('shows the chat as many ended tasks as the limits say, past the panel', async () => {
    const model = new MockLanguageModelV4({ doStream: [step('好。')] })
    const { store, harness } = setup(model, () => ({ endedTasksShown: 50 }))
    const task = { botId: 'chief', requestedBy: 'chief', source: { kind: 'chat' as const }, statusText: '' }
    for (let n = 1; n <= 50; n++)
      store.saveTask({ ...task, id: `t${n}`, title: `调研 ${n}`, status: 'done', createdAt: n, endedAt: n })
    await harness.send('chief', '最近做了什么')
    expect(JSON.stringify(model.doStreamCalls[0].prompt.at(-1)).match(/- \[t\d+\] 调研 \d+：/g)).toHaveLength(50)
  })

  it('keeps the summary for a recent deletion but rebuilds it without a deleted older message', async () => {
    const model = new MockLanguageModelV4({ doStream: [step('好')] })
    const { store, harness } = setup(model)
    for (const text of ['旧地址', '保留的消息', '最近一条']) store.append('chief', { kind: 'user', text })
    store.updateBot('chief', { summary: '旧地址和其他信息', summarizedUpTo: 2 })
    harness.deleteMessages('chief', [3])
    expect(store.get().bots.chief.summary).toContain('旧地址')
    harness.deleteMessages('chief', [1])
    await harness.send('chief', '继续')
    expect(JSON.stringify(model.doStreamCalls[0].prompt)).not.toContain('旧地址')
    expect(JSON.stringify(transcriptOf(model, 0))).toContain('保留的消息')
  })

  it('discards a summary if the user deletes one of its inputs while the model is writing it', async () => {
    const model = new MockLanguageModelV4({
      doStream: [step('好')],
      doGenerate: async () => {
        harness.deleteMessages('chief', [1])
        return {
          content: [{ type: 'text', text: '旧地址' }],
          finishReason: { unified: 'stop', raw: undefined },
          usage,
          warnings: [],
        }
      },
    })
    const { store, harness } = setup(model, () => ({ recentEntries: 2 }))
    for (const text of ['旧地址', '保留的消息', '三', '四']) store.append('chief', { kind: 'user', text })
    await harness.send('chief', '继续')
    expect(JSON.stringify(model.doStreamCalls[0].prompt)).not.toContain('旧地址')
    expect(JSON.stringify(transcriptOf(model, 0))).toContain('保留的消息')
  })

  it.each([
    { text: '   ', reason: 'stop' as const },
    { text: '不完整', reason: 'length' as const },
  ])('retains the previous summary when its replacement is unusable ($reason)', async ({ text, reason }) => {
    const model = new MockLanguageModelV4({
      doGenerate: {
        content: [{ type: 'text', text }],
        finishReason: { unified: reason, raw: undefined },
        usage,
        warnings: [],
      },
    })
    const { store, harness } = setup(model, () => ({ recentEntries: 10 }))
    for (let index = 0; index < 21; index++) store.append('chief', { kind: 'user', text: '历史' })
    store.updateBot('chief', { summary: '之前的摘要', summarizedUpTo: 1 })
    await harness.send('chief', '接着说')
    expect(store.get().bots.chief).toMatchObject({ summary: '之前的摘要', summarizedUpTo: 1 })
    expect(events).toContainEqual(expect.objectContaining({ kind: 'error' }))
    expect(model.doStreamCalls).toHaveLength(0)
  })

  it('accepts a complete summary from a compatible model that omits the finish reason', async () => {
    const model = new MockLanguageModelV4({
      doStream: [step('好')],
      doGenerate: {
        content: [{ type: 'text', text: '完整摘要' }],
        finishReason: { unified: 'other', raw: undefined },
        usage,
        warnings: [],
      },
    })
    const { store, harness } = setup(model, () => ({ recentEntries: 10 }))
    for (let index = 0; index < 20; index++) store.append('chief', { kind: 'user', text: '历史' })
    await harness.send('chief', '继续')
    expect(systemOf(model, 0)).toContain('完整摘要')
  })

  it('rebuilds a long summary in bounded batches and reuses it after a restart', async () => {
    const model = new MockLanguageModelV4({
      doStream: [step('好')],
      doGenerate: {
        content: [{ type: 'text', text: '新摘要' }],
        finishReason: { unified: 'stop', raw: undefined },
        usage,
        warnings: [],
      },
    })
    const { store, harness } = setup(model, () => ({ recentEntries: 10 }))
    for (let index = 1; index <= 70; index++) store.append('chief', { kind: 'user', text: `msg-${index}-` })
    store.updateBot('chief', { summary: '旧摘要', summarizedUpTo: 60 })
    harness.deleteMessages('chief', [1])
    await harness.send('chief', '继续')
    const prompts = model.doGenerateCalls.map((call) => JSON.stringify(call.prompt))
    expect(prompts.length).toBeGreaterThan(1)
    for (const prompt of prompts) {
      expect(prompt.match(/msg-\d+-/g)?.length).toBeLessThanOrEqual(20)
      expect(prompt).not.toContain('msg-1-')
      expect(prompt).not.toContain('旧摘要')
    }
    expect(transcriptOf(model, 0)).toHaveLength(10)
    store.close()
    const reopened = setup(model).store
    expect(reopened.get().bots.chief.summary).toBe('新摘要')
    reopened.close()
  })

  it('folds old turns into a summary once the transcript grows', async () => {
    const model = new MockLanguageModelV4({
      doStream: [step('ok')],
      doGenerate: {
        content: [{ type: 'text', text: '摘要：用户在做开源项目' }],
        finishReason: { unified: 'stop', raw: undefined },
        usage,
        warnings: [],
      },
    })
    const { store, harness } = setup(model)
    for (let i = 0; i < 170; i++) store.append('chief', { kind: i % 2 ? 'bot' : 'user', text: `msg ${i}` })
    await harness.send('chief', '继续')
    expect(store.get().bots.chief.summary).toBe('摘要：用户在做开源项目')
    expect(systemOf(model, 0)).toContain('摘要：用户在做开源项目')
    expect(transcriptOf(model, 0).length).toBe(80)
  })

  it('records every model call of a turn, its summary included, as one run on the model with the tokens the API counted', async () => {
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [{ name: 'update_my_name', input: { name: '新名字' } }]), step('好了')],
      doGenerate: {
        content: [{ type: 'text', text: '摘要' }],
        finishReason: { unified: 'stop', raw: undefined },
        usage,
        warnings: [],
      },
    })
    const { store, harness } = setup(model)
    for (let i = 0; i < 170; i++) store.append('chief', { kind: i % 2 ? 'bot' : 'user', text: `msg ${i}` })
    await harness.send('chief', '继续')
    expect(store.usageRuns(0)).toEqual([
      expect.objectContaining({ transcriptId: 'chief', botId: 'chief', model: 'mock-model-id', input: 3, output: 3 }),
    ])
  })

  it('names the chat as the session of every model call of its turns, since OpenCode Go refuses calls without one', async () => {
    const model = new MockLanguageModelV4({
      doStream: [step('ok')],
      doGenerate: {
        content: [{ type: 'text', text: '摘要' }],
        finishReason: { unified: 'stop', raw: undefined },
        usage,
        warnings: [],
      },
    })
    const { store, harness } = setup(model)
    for (let i = 0; i < 170; i++) store.append('chief', { kind: i % 2 ? 'bot' : 'user', text: `msg ${i}` })
    await harness.send('chief', '继续')
    const calls = [...model.doGenerateCalls, ...model.doStreamCalls]
    expect(calls).toHaveLength(2)
    expect(calls.map((call) => call.headers?.['x-opencode-session'])).toEqual(['chief', 'chief'])
  })

  it('counts tool records toward the recent window set in the limits and folds them into the summary as one-line notes', async () => {
    const model = new MockLanguageModelV4({
      doStream: [step('ok')],
      doGenerate: {
        content: [{ type: 'text', text: '摘要' }],
        finishReason: { unified: 'stop', raw: undefined },
        usage,
        warnings: [],
      },
    })
    const { store, harness } = setup(model, () => ({ recentEntries: 40 }))
    for (let i = 0; i < 30; i++) {
      store.append('chief', { kind: 'user', text: `问 ${i}` })
      store.append('chief', { kind: 'tool', name: 'read_file', input: { path: 'a.md' }, output: 'q'.repeat(50) })
      store.append('chief', { kind: 'bot', text: `答 ${i}` })
    }
    await harness.send('chief', '继续')
    expect(transcriptOf(model, 0).length).toBe(40)
    expect(JSON.stringify(model.doGenerateCalls[0].prompt)).toContain('工具：调用了 read_file')
  })
})

describe('background tasks', () => {
  type Scripted = (abortSignal: AbortSignal | undefined) => ModelReply | Promise<ModelReply>
  const TASK_MARKER = '你正在后台执行一个任务'
  type Prompt = MockLanguageModelV4['doStreamCalls'][number]['prompt']
  const isTaskCall = (prompt: Prompt) =>
    prompt.some((message) => message.role === 'system' && message.content.includes(TASK_MARKER))

  /** One model for the chat and its tasks: each call takes the next step of its own script; a used-up script says 好的。 */
  function scriptedModel(script: { chat: Scripted[]; task: Scripted[] }) {
    return new MockLanguageModelV4({
      doStream: async (options) => {
        const next = (isTaskCall(options.prompt) ? script.task : script.chat).shift()
        return next ? next(options.abortSignal) : step('好的。')
      },
    })
  }
  const now =
    (text?: string, calls: { name: string; input: object }[] = []): Scripted =>
    () =>
      step(text, calls)
  function gate() {
    let open = () => {}
    const opened = new Promise<void>((resolve) => {
      open = resolve
    })
    const held =
      (text: string): Scripted =>
      async () => {
        await opened
        return step(text)
      }
    return { open, held }
  }
  const withRoutine = (store: Store, isEnabled: boolean, flowId?: string) =>
    store.update((s) => ({
      ...s,
      bots: {
        ...s.bots,
        chief: {
          ...s.bots.chief,
          routines: [
            {
              id: 'r1',
              name: '日报',
              prompt: '写日报',
              cron: '0 8 * * *',
              timezone: 'Asia/Shanghai',
              isEnabled,
              flowId,
            },
          ],
        },
      },
    }))
  const startTask = (title: string, brief = `做${title}`, botId = 'chief') => ({
    name: 'start_task',
    input: { title, brief, botId },
  })
  const taskCalls = (model: MockLanguageModelV4) => model.doStreamCalls.filter((call) => isTaskCall(call.prompt))
  const chatCalls = (model: MockLanguageModelV4) => model.doStreamCalls.filter((call) => !isTaskCall(call.prompt))
  const kinds = (store: Store) => store.history('chief').map((entry) => entry.kind)
  const reported = (store: Store) =>
    vi.waitFor(() => expect(kinds(store).slice(-2)).toEqual(['task-result', 'bot']), { interval: 10 })
  const userText = (call: MockLanguageModelV4['doStreamCalls'][number]) =>
    JSON.stringify(call.prompt.filter((message) => message.role === 'user'))

  it('replies right after starting a task, before the task ends', async () => {
    const task = gate()
    const model = scriptedModel({
      chat: [now(undefined, [startTask('日报')]), now('开了任务，做完告诉你。')],
      task: [task.held('日报写好了')],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '写份日报')
    expect(store.history('chief').at(-1)).toMatchObject({ kind: 'bot', text: '开了任务，做完告诉你。' })
    expect(store.tasksOf('chief', 10)).toMatchObject([{ title: '日报', status: 'running' }])
    const card = store.history('chief').find((entry) => entry.kind === 'tool')
    expect(card).toMatchObject({ name: 'start_task', input: { title: '日报', botId: 'chief' } })
    expect(events).toContainEqual({ kind: 'entry', botId: 'chief', entry: card })
    task.open()
    await reported(store)
  })

  it('hands the conclusion back to the chat, where the bot reports it in a turn of its own', async () => {
    const model = scriptedModel({
      chat: [now(undefined, [startTask('日报')]), now('开了。'), now('日报写好了，要点三条。')],
      task: [now('日报：三件事')],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '写份日报')
    await reported(store)
    expect(store.history('chief').at(-2)).toMatchObject({
      kind: 'task-result',
      status: 'done',
      text: '日报：三件事',
      isRoutine: false,
    })
    expect(userText(chatCalls(model)[2])).toContain('任务「日报」')
    expect(userText(chatCalls(model)[2])).toContain('日报：三件事')
    expect(store.tasksOf('chief', 10)).toMatchObject([{ status: 'done' }])
  })

  it('recovers a finished task exactly once if the app quits before its busy chat reads the result', async () => {
    const chat = gate()
    const model = scriptedModel({
      chat: [now(undefined, [startTask('调研')]), chat.held('开了。')],
      task: [now('调研完了')],
    })
    const { store, harness } = setup(model)
    const sending = harness.send('chief', '调研一下')
    const snapshot = path.join(dir, 'snapshot.db')
    try {
      await vi.waitFor(() => expect(store.tasksOf('chief', 1)[0]?.status).toBe('done'))
      expect(kinds(store)).not.toContain('task-result')
      store.backupTo(snapshot)
    } finally {
      chat.open()
      await sending
      await reported(store)
      store.close()
    }
    const restarted = scriptedModel({ chat: [], task: [] })
    const normal = setup(restarted).store
    expect(kinds(normal).filter((kind) => kind === 'task-result')).toHaveLength(1)
    normal.close()
    fs.renameSync(snapshot, path.join(dir, 'app.db'))
    for (let restart = 0; restart < 2; restart++) {
      const reopened = setup(restarted).store
      expect(reopened.history('chief').filter((entry) => entry.kind === 'task-result')).toMatchObject([
        { title: '调研', text: '调研完了', status: 'done' },
      ])
      reopened.close()
    }
    expect(restarted.doStreamCalls).toHaveLength(0)
  })

  it('records the failed routine in its chat even when there is no model available to reply', async () => {
    const { store, harness } = setup(null)
    withRoutine(store, true)
    harness.startRoutine('chief', 'r1')
    await vi.waitFor(() => expect(events).toContainEqual(expect.objectContaining({ kind: 'error', code: 'no-key' })))
    expect(store.history('chief')).toMatchObject([{ kind: 'task-result', isRoutine: true, status: 'failed' }])
  })

  it('answers the user while a task is still running', async () => {
    const task = gate()
    const model = scriptedModel({
      chat: [now(undefined, [startTask('调研')]), now('开了。'), now('10 点开会。')],
      task: [task.held('调研完了')],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '调研五个仓库')
    await harness.send('chief', '明天几点开会？')
    expect(store.history('chief').at(-1)).toMatchObject({ kind: 'bot', text: '10 点开会。' })
    expect(store.tasksOf('chief', 10)).toMatchObject([{ status: 'running' }])
    task.open()
    await reported(store)
  })

  it('reads a result that arrives during a turn together with the messages queued behind that turn', async () => {
    const task = gate()
    const chat = gate()
    const model = scriptedModel({
      chat: [now(undefined, [startTask('调研')]), now('开了。'), chat.held('B 的回答'), now('C 和结果一起回答')],
      task: [task.held('调研完了')],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', 'A')
    const turnB = harness.send('chief', 'B')
    await vi.waitFor(() => expect(chatCalls(model)).toHaveLength(3))
    const turnC = harness.send('chief', 'C')
    task.open()
    await vi.waitFor(() => expect(store.tasksOf('chief', 10)).toMatchObject([{ status: 'done' }]))
    chat.open()
    await Promise.all([turnB, turnC])
    expect(kinds(store)).toEqual(['user', 'tool', 'bot', 'user', 'bot', 'user', 'task-result', 'bot'])
    expect(chatCalls(model)).toHaveLength(4)
  })

  it('runs two tasks of the same bot at the same time', async () => {
    const tasks = gate()
    const model = scriptedModel({
      chat: [now(undefined, [startTask('甲'), startTask('乙')]), now('开了两个。')],
      task: [tasks.held('甲好了'), tasks.held('乙好了')],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '做甲和乙')
    await vi.waitFor(() => expect(taskCalls(model)).toHaveLength(2))
    tasks.open()
    await vi.waitFor(() => expect(store.tasksOf('chief', 10).map((task) => task.status)).toEqual(['done', 'done']))
  })

  it('keeps a fourth task waiting until one of the three running tasks ends', async () => {
    const tasks = gate()
    const model = scriptedModel({
      chat: [
        now(
          undefined,
          ['甲', '乙', '丙', '丁'].map((title) => startTask(title)),
        ),
        now('开了四个。'),
      ],
      task: [tasks.held('好了'), tasks.held('好了'), tasks.held('好了'), now('丁好了')],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '做四件事')
    await vi.waitFor(() => expect(taskCalls(model)).toHaveLength(3))
    const statusOf = (title: string) => store.tasksOf('chief', 10).find((task) => task.title === title)?.status
    expect(['甲', '乙', '丙', '丁'].map(statusOf)).toEqual(['running', 'running', 'running', 'waiting'])
    tasks.open()
    await vi.waitFor(() => expect(['甲', '乙', '丙', '丁'].map(statusOf)).toEqual(['done', 'done', 'done', 'done']))
    expect(taskCalls(model)).toHaveLength(4)
  })

  it('stops a named task before the busy chat can read the stop request, leaving its sibling alone', async () => {
    const chat = gate()
    const daily = gate()
    const weekly = gate()
    const script = {
      chat: [now(undefined, [startTask('整理周报'), startTask('日报')]), chat.held('开始了')],
      task: [
        async (signal: AbortSignal | undefined) => {
          await weekly.held('等待')(signal)
          return step(undefined, [{ name: 'write_file', input: { path: 'weekly.md', content: '旧稿' } }])
        },
        daily.held('日报好了'),
      ],
    }
    const model = scriptedModel(script)
    const { store, harness } = setup(model)
    const first = harness.send('chief', '整理周报和日报')
    await vi.waitFor(() => {
      expect(chatCalls(model)).toHaveLength(2)
      expect(taskCalls(model)).toHaveLength(2)
    })
    const status = (title: string) => store.tasksOf('chief', 2).find((task) => task.title === title)?.status
    const stop = harness.send('chief', '停下整理周报，不要再写文件')
    try {
      expect(status('整理周报')).toBe('stopped')
      expect(status('日报')).toBe('running')
      expect(events).toContainEqual(
        expect.objectContaining({
          kind: 'queued',
          taskNotice: expect.stringContaining('已向「整理周报」发出停止请求'),
        }),
      )
      expect(chatCalls(model)).toHaveLength(2)
    } finally {
      weekly.open()
      daily.open()
      chat.open()
      await Promise.all([first, stop])
    }
    await vi.waitFor(() => expect(status('日报')).toBe('done'))
    expect(fs.existsSync(path.join(dir, 'library', 'weekly.md'))).toBe(false)
  })

  it('does not retarget a follow-up to the remaining task or recover an applied stop as unsent', async () => {
    const chat = gate()
    const tasks = gate()
    const model = scriptedModel({
      chat: [now(undefined, [startTask('周报'), startTask('日报')]), chat.held('开始了')],
      task: [tasks.held('周报'), tasks.held('日报')],
    })
    const { store, harness } = setup(model)
    const first = harness.send('chief', '整理周报和日报')
    await vi.waitFor(() => expect(chatCalls(model)).toHaveLength(2))
    const stop = harness.send('chief', '停下周报')
    const later = harness.send('chief', '先不要写文件')
    const snapshot = path.join(dir, 'snapshot.db')
    const saved = store.tasksOf('chief', 2)
    store.backupTo(snapshot)
    chat.open()
    await Promise.all([first, stop, later])
    tasks.open()
    await reported(store)
    store.close()
    expect(saved.find((task) => task.title === '日报')?.amendments).toBeUndefined()
    fs.renameSync(snapshot, path.join(dir, 'app.db'))
    const restarted = setup(null).store
    expect(restarted.history('chief').slice(-2)).toMatchObject([
      { kind: 'user', text: '停下周报' },
      { kind: 'unsent', text: '先不要写文件' },
    ])
    restarted.close()
  })

  it('blocks the next write on a direct restriction while the chat is busy, without applying it twice', async () => {
    const chat = gate()
    const task = gate()
    const script = {
      chat: [now(undefined, [startTask('周报')]), chat.held('开始了')],
      task: [
        async (signal: AbortSignal | undefined) => {
          await task.held('等待')(signal)
          return step(undefined, [{ name: 'write_file', input: { path: 'blocked.md', content: '旧稿' } }])
        },
        now('只在聊天里回复'),
      ],
    }
    const model = scriptedModel(script)
    const { store, harness } = setup(model)
    const first = harness.send('chief', '写周报')
    await vi.waitFor(() => expect(chatCalls(model)).toHaveLength(2))
    const [running] = store.tasksOf('chief', 1)
    const text = '先不要写文件'
    script.chat.push(now(undefined, [{ name: 'amend_task', input: { taskId: running.id, text } }]))
    const update = harness.send('chief', text)
    try {
      expect(store.task(running.id)?.amendments).toEqual([{ text, isDelivered: false }])
      expect(events).toContainEqual(
        expect.objectContaining({ kind: 'queued', taskNotice: expect.stringContaining('「周报」已记录新要求') }),
      )
      task.open()
      await vi.waitFor(() => expect(taskCalls(model)).toHaveLength(2))
      expect(userText(taskCalls(model)[1])).toContain(text)
      expect(fs.existsSync(path.join(dir, 'library', 'blocked.md'))).toBe(false)
    } finally {
      task.open()
      chat.open()
      await Promise.all([first, update])
    }
    expect(store.task(running.id)?.amendments).toEqual([{ text, isDelivered: true }])
  })

  const weeklyOnKimi = { name: 'start_task', input: { title: '周报', brief: '写周报', botId: 'chief', model: KIMI } }

  it('blocks an obsolete launch after model validation and prevents the withdrawal turn from starting it again', async () => {
    const validation = Promise.withResolvers<string[]>()
    const listModels = vi.fn(() => validation.promise)
    const model = scriptedModel({
      chat: [now(undefined, [weeklyOnKimi]), now('等新要求。'), now(undefined, [startTask('周报')]), now('不做了。')],
      task: [now('完成')],
    })
    const { store, harness } = setup(model, () => ({}), NO_MCP, { ...choicesOf(), listModels })
    const first = harness.send('chief', '用 Kimi 写周报')
    await vi.waitFor(() => expect(listModels).toHaveBeenCalledOnce())
    const stop = harness.send('chief', '先别做周报了，不要创建文件')
    validation.resolve(['kimi-k2'])
    await Promise.all([first, stop])
    expect(store.tasksOf('chief', 1)).toEqual([])
    expect(taskCalls(model)).toHaveLength(0)
    expect(store.history('chief').filter((entry) => entry.kind === 'user')).toHaveLength(2)
  })

  it('does not let the same reply reopen a task stopped from its card during model validation', async () => {
    const validation = Promise.withResolvers<string[]>()
    const listModels = vi.fn(() => validation.promise)
    const task = gate()
    const model = scriptedModel({
      chat: [
        now(undefined, [startTask('周报')]),
        now(undefined, [weeklyOnKimi]),
        now('停了。'),
        now(undefined, [startTask('周报')]),
        now('按新要求重做。'),
      ],
      task: [task.held('旧稿'), now('新稿')],
    })
    const { store, harness } = setup(model, () => ({}), NO_MCP, { ...choicesOf(), listModels })
    const first = harness.send('chief', '用 Kimi 写周报')
    await vi.waitFor(() => expect(listModels).toHaveBeenCalledOnce())
    const [running] = store.tasksOf('chief', 1)
    harness.stopTask('chief', running.id)
    validation.resolve(['kimi-k2'])
    task.open()
    await first
    expect(store.tasksOf('chief', 2)).toMatchObject([{ status: 'stopped' }])
    await harness.send('chief', '现在可以重新写周报了')
    await reported(store)
    expect(store.tasksOf('chief', 2)).toMatchObject([{ status: 'done' }, { status: 'stopped' }])
  })

  it('keeps a late task launch from a stopped reply out of the task queue', async () => {
    const validation = Promise.withResolvers<string[]>()
    const listModels = vi.fn(() => validation.promise)
    const model = scriptedModel({
      chat: [now(undefined, [weeklyOnKimi])],
      task: [now('完成')],
    })
    const { store, harness } = setup(model, () => ({}), NO_MCP, { ...choicesOf(), listModels })
    const first = harness.send('chief', '用 Kimi 写周报')
    await vi.waitFor(() => expect(listModels).toHaveBeenCalledOnce())
    const busy = events.find((event) => event.kind === 'busy' && event.busy)
    if (busy?.kind !== 'busy') throw new Error('missing run')
    harness.stopReply('chief', busy.runId)
    validation.resolve(['kimi-k2'])
    await first
    expect(store.tasksOf('chief', 1)).toEqual([])
  })

  it.each(['别停周报，继续做。', '周报停了吗？', '明天几点开会？', '停下日报', '改用乙方案可以吗'])(
    'requires confirmation even if a model tries both task controls in response to “%s”',
    async (text) => {
      const task = gate()
      const script = { chat: [now(undefined, [startTask('周报')]), now('在做')], task: [task.held('好了')] }
      const { store, harness } = setup(scriptedModel(script))
      await harness.send('chief', '写周报')
      const [running] = store.tasksOf('chief', 1)
      script.chat.push(
        now(undefined, [
          { name: 'stop_task', input: { taskId: running.id } },
          { name: 'amend_task', input: { taskId: running.id, text } },
        ]),
      )
      await harness.send('chief', text)
      task.open()
      expect(store.task(running.id)?.status).toBe('running')
      expect(store.task(running.id)?.amendments).toBeUndefined()
      for (const name of ['stop_task', 'amend_task'])
        expect(store.toolEntries('chief', name)).toMatchObject([{ output: { confirm: true } }])
      await reported(store)
    },
  )

  it('stops a running task without reporting it back or starting a turn', async () => {
    let isAborted = false
    const hangUntilAborted: Scripted = (abortSignal) =>
      new Promise((_, reject) =>
        abortSignal?.addEventListener('abort', () => {
          isAborted = true
          reject(abortSignal.reason)
        }),
      )
    const script = { chat: [now(undefined, [startTask('调研')]), now('开了。')], task: [hangUntilAborted] }
    const model = scriptedModel(script)
    const { store, harness } = setup(model)
    await harness.send('chief', '调研一下')
    const [task] = store.tasksOf('chief', 10)
    script.chat.push(now(undefined, [{ name: 'stop_task', input: { taskId: task.id } }]), now('停了。'))
    await harness.send('chief', '别做了')
    await vi.waitFor(() => expect(isAborted).toBe(true))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(store.task(task.id)?.status).toBe('stopped')
    expect(kinds(store)).not.toContain('task-result')
    expect(chatCalls(model)).toHaveLength(4)
  })

  it('holds the task slot until a stopped command has finished exiting', async () => {
    const model = scriptedModel({
      chat: [now(undefined, [startTask('甲'), startTask('乙')]), now('开了。')],
      task: [now(undefined, [{ name: 'run_command', input: { command: 'echo ok' } }]), now('好了')],
    })
    const { store, harness } = setup(model, () => ({ runningTasks: 1 }))
    const commandExit = Promise.withResolvers<string>()
    const run = vi.spyOn(command, 'runCommand').mockReturnValueOnce(commandExit.promise)
    try {
      await harness.send('chief', '做两件事')
      await vi.waitFor(() => expect(run).toHaveBeenCalledOnce())
      const active = store.tasksOf('chief', 10).find((task) => task.status === 'running')
      if (!active) throw new Error('Missing running task')
      harness.stopTask('chief', active.id)
      expect(run.mock.calls[0][4]?.aborted).toBe(true)
      expect(harness.taskProcess('chief', active.id).task).toMatchObject({
        status: 'running',
        isStopRequested: true,
        endedAt: null,
      })
      expect(() => harness.amendTask('chief', active.id, '再试一次', 0)).toThrow('没有进行中的任务')
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(taskCalls(model)).toHaveLength(1)
    } finally {
      commandExit.resolve('ok')
      run.mockRestore()
    }
    await vi.waitFor(() => expect(taskCalls(model)).toHaveLength(2))
    expect(store.tasksOf('chief', 2).find((task) => task.title === '甲')?.status).toBe('stopped')
  })

  it('reports a failed stop and holds the slot until the remaining process exits', async () => {
    const model = scriptedModel({
      chat: [now(undefined, [startTask('甲'), startTask('乙')]), now('开了。')],
      task: [now(undefined, [{ name: 'run_command', input: { command: 'echo ok' } }]), now('好了')],
    })
    const { store, harness } = setup(model, () => ({ runningTasks: 1 }))
    const commandExit = Promise.withResolvers<string>()
    const exited = Promise.withResolvers<void>()
    const run = vi.spyOn(command, 'runCommand').mockReturnValueOnce(commandExit.promise)
    try {
      await harness.send('chief', '做两件事')
      await vi.waitFor(() => expect(run).toHaveBeenCalledOnce())
      const [active] = store.tasksOf('chief', 2).filter((task) => task.status === 'running')
      harness.stopTask('chief', active.id)
      commandExit.reject(new ProcessStopError(exited.promise))
      const failureReason = strings().harness.tasks.stopFailed
      await vi.waitFor(() => expect(store.task(active.id)).toMatchObject({ status: 'failed', failureReason }))
      expect(store.process(active.id)?.steps).toContainEqual(
        expect.objectContaining({ tool: 'run_command', error: failureReason }),
      )
      expect(events).toContainEqual(
        expect.objectContaining({ kind: 'error', botId: 'chief', message: expect.stringContaining(failureReason) }),
      )
      expect(
        events
          .flatMap((event) => (event.kind === 'tasks' ? event.tasks : []))
          .some((task) => task.id === active.id && task.status === 'stopped'),
      ).toBe(false)
      harness.startWaitingTasks()
      expect(taskCalls(model)).toHaveLength(1)
      expect(kinds(store)).not.toContain('task-result')
    } finally {
      commandExit.resolve('ok')
      exited.resolve()
      run.mockRestore()
    }
    await vi.waitFor(() => expect(taskCalls(model)).toHaveLength(2))
  })

  it('blocks another task in the same reply even after the requested stop fails', async () => {
    const validation = Promise.withResolvers<string[]>()
    const listModels = vi.fn(() => validation.promise)
    const model = scriptedModel({
      chat: [
        now(undefined, [startTask('原任务')]),
        now(undefined, [
          { name: 'start_task', input: { title: '重复任务', brief: '再做一遍', botId: 'chief', model: KIMI } },
        ]),
        now('不再重开。'),
      ],
      task: [now(undefined, [{ name: 'run_command', input: { command: 'echo ready' } }])],
    })
    const { store, harness } = setup(model, () => ({}), NO_MCP, { ...choicesOf(), listModels })
    const commandExit = Promise.withResolvers<string>()
    const run = vi.spyOn(command, 'runCommand').mockReturnValueOnce(commandExit.promise)
    const reply = harness.send('chief', '开始')
    try {
      await vi.waitFor(() => {
        expect(run).toHaveBeenCalledOnce()
        expect(listModels).toHaveBeenCalledOnce()
      })
      const [active] = store.tasksOf('chief', 1)
      harness.stopTask('chief', active.id)
      commandExit.reject(new ProcessStopError(Promise.resolve()))
      await vi.waitFor(() => expect(store.task(active.id)?.status).toBe('failed'))
    } finally {
      commandExit.resolve('ok')
      validation.resolve(['kimi-k2'])
      run.mockRestore()
      await reply
    }
    expect(store.tasksOf('chief', 2)).toMatchObject([{ status: 'failed' }])
  })

  it('reports an unconfirmed automatic stop to the chat that requested the task', async () => {
    const model = scriptedModel({
      chat: [now(undefined, [startTask('巡检')]), now('开了。')],
      task: [now(undefined, [{ name: 'run_command', input: { command: 'echo ready' } }])],
    })
    const { store, harness } = setup(model)
    const run = vi.spyOn(command, 'runCommand').mockRejectedValueOnce(new ProcessStopError(Promise.resolve()))
    try {
      await harness.send('chief', '开始巡检')
      await reported(store)
      expect(store.history('chief').at(-2)).toMatchObject({
        kind: 'task-result',
        status: 'failed',
        text: strings().harness.tasks.stopFailed,
      })
    } finally {
      run.mockRestore()
    }
  })

  it('waits for command cleanup on quit and does not launch more routines', async () => {
    const model = scriptedModel({
      chat: [now(undefined, [startTask('保存')]), now('开了。')],
      task: [now(undefined, [{ name: 'run_command', input: { command: 'echo ready' } }])],
    })
    const { store, harness } = setup(model)
    withRoutine(store, true)
    const commandExit = Promise.withResolvers<string>()
    const run = vi.spyOn(command, 'runCommand').mockReturnValueOnce(commandExit.promise)
    try {
      await harness.send('chief', '保存')
      await vi.waitFor(() => expect(run).toHaveBeenCalledOnce())
      const quit = vi.fn()
      const pending = Promise.resolve(harness.stopAllTasks()).then(quit)
      await Promise.resolve()
      expect(quit).not.toHaveBeenCalled()
      expect(run.mock.calls[0][4]?.aborted).toBe(true)
      harness.startRoutine('chief', 'r1')
      expect(store.tasksOf('chief', 2)).toHaveLength(1)
      commandExit.resolve('saved')
      await pending
      expect(quit).toHaveBeenCalledOnce()
    } finally {
      commandExit.resolve('ok')
      run.mockRestore()
    }
  })

  it('saves a confirmed manual stop if the user quits while the command is still closing', async () => {
    const model = scriptedModel({
      chat: [now(undefined, [startTask('保存')]), now('开了。')],
      task: [now(undefined, [{ name: 'run_command', input: { command: 'echo ready' } }])],
    })
    const { store, harness } = setup(model)
    const commandExit = Promise.withResolvers<string>()
    const run = vi.spyOn(command, 'runCommand').mockReturnValueOnce(commandExit.promise)
    try {
      await harness.send('chief', '保存')
      await vi.waitFor(() => expect(run).toHaveBeenCalledOnce())
      const [task] = store.tasksOf('chief', 1)
      harness.stopTask('chief', task.id)
      const pending = harness.stopAllTasks()
      commandExit.resolve('saved')
      await pending
      store.close()
      const reopened = setup(null).store
      expect(reopened.task(task.id)?.status).toBe('stopped')
      expect(kinds(reopened)).not.toContain('task-result')
      reopened.close()
    } finally {
      commandExit.resolve('ok')
      run.mockRestore()
    }
  })

  it('saves each manual stop independently while quitting with another command still pending', async () => {
    const model = scriptedModel({
      chat: [now(undefined, [startTask('甲'), startTask('乙')]), now('开了。')],
      task: ['one', 'two'].map((name) => now(undefined, [{ name: 'run_command', input: { command: name } }])),
    })
    const { store, harness } = setup(model, () => ({ runningTasks: 2 }))
    const first = Promise.withResolvers<string>()
    const second = Promise.withResolvers<string>()
    const run = vi.spyOn(command, 'runCommand').mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    try {
      await harness.send('chief', '保存两份')
      await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2))
      for (const task of store.tasksOf('chief', 2)) harness.stopTask('chief', task.id)
      const pending = harness.stopAllTasks()
      first.resolve('saved')
      await vi.waitFor(() =>
        expect(store.tasksOf('chief', 2).filter((task) => task.status === 'stopped')).toHaveLength(1),
      )
      second.resolve('saved')
      await expect(pending).resolves.toBe(true)
      expect(store.unfinishedTasks()).toEqual([])
    } finally {
      first.resolve('ok')
      second.resolve('ok')
      run.mockRestore()
    }
  })

  it('keeps the failure visible when the app exits during process shutdown', () => {
    const { store } = setup(null)
    store.saveTask({
      id: 'stopping',
      botId: 'chief',
      requestedBy: 'chief',
      source: { kind: 'chat' },
      title: '保存',
      status: 'running',
      isStopRequested: true,
      statusText: '',
      createdAt: 1,
    })
    store.close()
    const reopened = setup(null).store
    expect(reopened.task('stopping')).toMatchObject({
      status: 'failed',
      failureReason: strings().harness.tasks.stopFailed,
    })
    expect(reopened.unfinishedTasks()).toEqual([])
    reopened.close()
  })

  it('shows a task that already ended as ended when stopped from the panel', async () => {
    const model = scriptedModel({
      chat: [now(undefined, [startTask('调研')]), now('开了。')],
      task: [now('好了')],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '调研一下')
    await reported(store)
    const [task] = store.tasksOf('chief', 10)
    events.length = 0
    harness.stopTask('chief', task.id)
    expect(store.task(task.id)?.status).toBe('done')
    expect(events).toContainEqual({
      kind: 'tasks',
      botId: 'chief',
      tasks: [expect.objectContaining({ id: task.id, status: 'done' })],
    })
  })

  it('refuses to stop a task that is not running', async () => {
    const model = scriptedModel({
      chat: [now(undefined, [{ name: 'stop_task', input: { taskId: 't-ghost' } }])],
      task: [],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '停掉那个任务')
    expect(toolOutputs(store, 'stop_task')).toEqual([expect.stringContaining('没有进行中的任务 t-ghost')])
  })

  it('reports a task that failed, with the reason', async () => {
    const model = scriptedModel({
      chat: [now(undefined, [startTask('调研')]), now('开了。')],
      task: [
        () => {
          throw new Error('网络断了')
        },
      ],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '调研一下')
    await reported(store)
    expect(store.history('chief').at(-2)).toMatchObject({ kind: 'task-result', status: 'failed' })
    expect(JSON.stringify(store.history('chief').at(-2))).toContain('网络断了')
  })

  it('fails a task whose model goes silent, saying so', async () => {
    const model = scriptedModel({
      chat: [now(undefined, [startTask('调研')]), now('开了。')],
      task: [(abortSignal) => stalled(abortSignal, '查到一半')],
    })
    const { store, harness } = setup(model, () => ({ modelSilenceSeconds: 0.05 }))
    await harness.send('chief', '调研一下')
    await reported(store)
    expect(store.tasksOf('chief', 10)).toMatchObject([
      { status: 'failed', failureReason: expect.stringContaining('没有回应') },
    ])
  })

  it('gives a task the tools for doing the work, not the ones for talking to the user or managing bots', async () => {
    const model = scriptedModel({ chat: [now(undefined, [startTask('调研')]), now('开了。')], task: [now('好了')] })
    const { store, harness } = setup(model)
    await harness.send('chief', '调研一下')
    await reported(store)
    const names = (taskCalls(model)[0].tools ?? []).map((tool) => tool.name)
    expect(names).toEqual(
      expect.arrayContaining(['fetch_url', 'write_file', 'edit_file', 'run_command', 'read_history', 'set_status']),
    )
    for (const name of [
      'remember',
      'create_bot',
      'start_task',
      'stop_task',
      'create_routine',
      'ask_bot',
      'save_flow',
      'request_flow_change',
      'request_follow_up',
    ])
      expect(names).not.toContain(name)
  })

  it('sends chat and task tool patterns that compile under strict character class rules', async () => {
    const installed = [{ id: 'codex', name: 'Codex', canSetEffort: true }]
    const agents: CodingAgents = { installed: () => installed, found: async () => installed, run: vi.fn() }
    const model = scriptedModel({ chat: [now(undefined, [startTask('调研')]), now('开了。')], task: [now('好了')] })
    const { store, harness } = setup(model, undefined, twoServers().mcp, choicesOf(), agents)
    await harness.send('chief', '调研一下')
    await reported(store)
    const task = taskCalls(model)[0]
    expect(toolNames(task)).toContain('run_coding_agent')
    for (const call of [chatCalls(model)[0], task]) {
      for (const tool of call.tools ?? []) {
        if (tool.type === 'function') checkPatterns(tool.inputSchema, tool.name)
      }
    }
  })

  function checkPatterns(schema: unknown, path: string) {
    if (!schema || typeof schema !== 'object') return
    for (const [key, value] of Object.entries(schema)) {
      if (key === 'pattern' && typeof value === 'string') expect.soft(() => new RegExp(value, 'v'), path).not.toThrow()
      else checkPatterns(value, `${path}.${key}`)
    }
  }

  it('hands code work to a coding agent on this computer and shows what it does as the progress of the task', async () => {
    const run = vi.fn(async ({ onEvent }: CodingAgentRun) => {
      onEvent({ kind: 'action', text: 'Edit login.ts' })
      return { text: '改好了', sessionId: 's-1' }
    })
    const claude = [{ id: 'claude', name: 'Claude Code', canSetEffort: true }]
    const agents: CodingAgents = { installed: () => claude, found: async () => claude, run }
    const handOff = { name: 'run_coding_agent', input: { agent: 'claude', prompt: '修好登录页的 bug', dir: '.' } }
    const model = scriptedModel({
      chat: [now(undefined, [startTask('修 bug')]), now('开了。')],
      task: [now(undefined, [handOff]), now('修好了，会话 s-1')],
    })
    const { store, harness } = setup(model, () => ({}), NO_MCP, choicesOf(), agents)
    await harness.send('chief', '修个 bug')
    await reported(store)
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({ agentId: 'claude', prompt: '修好登录页的 bug', sessionId: null }),
    )
    const statuses = events.flatMap((e) => (e.kind === 'tasks' ? e.tasks.map((task) => task.statusText) : []))
    expect(statuses).toEqual(expect.arrayContaining(['交给 Claude Code', 'Claude Code：Edit login.ts']))
    expect(store.history('chief').at(-2)).toMatchObject({
      kind: 'task-result',
      status: 'done',
      text: '修好了，会话 s-1',
    })
  })

  it('records what a task and its coding agent did step by step, and who did it, for the task to be looked into', async () => {
    const run = vi.fn(async ({ onEvent }: CodingAgentRun) => {
      onEvent({ kind: 'session', id: 's-1', model: 'claude-fable-5-2' })
      onEvent({ kind: 'thinking', tokens: 900 })
      onEvent({ kind: 'action', text: 'Edit login.ts' })
      return { text: '改好了', sessionId: 's-1' }
    })
    const claude = [{ id: 'claude', name: 'Claude Code', canSetEffort: true }]
    const agents: CodingAgents = { installed: () => claude, found: async () => claude, run }
    const handOff = { name: 'run_coding_agent', input: { agent: 'claude', prompt: '修好登录页的 bug', dir: '.' } }
    const model = scriptedModel({
      chat: [now(undefined, [startTask('修 bug')]), now('开了。')],
      task: [now(undefined, [handOff]), now('修好了')],
    })
    const { store, harness } = setup(model, () => ({}), NO_MCP, choicesOf(), agents)
    await harness.send('chief', '修个 bug')
    await reported(store)
    const [task] = store.tasksOf('chief', 1)
    expect(task).toMatchObject({
      startedAt: expect.any(Number),
      deadline: expect.any(Number),
      agent: { id: 'claude', name: 'Claude Code', model: 'claude-fable-5-2', sessionId: 's-1' },
    })
    const view = task && harness.taskProcess('chief', task.id)
    expect(view?.task).toMatchObject({ id: task.id, title: task.title, status: 'done' })
    const process = view?.process
    expect(process?.steps.map((step) => step.kind)).toEqual(['tool', 'thinking', 'action', 'say'])
    expect(process?.steps[0]).toMatchObject({ tool: 'run_coding_agent', target: 'claude', endedAt: expect.any(Number) })
    expect(process?.steps[1]).toMatchObject({ tokens: 900, isAgent: true })
    expect(process?.steps[3]).toMatchObject({ text: '修好了', isAgent: false })
    await vi.waitFor(() => expect(events).toContainEqual(expect.objectContaining({ kind: 'task-process' })))
  })

  it('notes which task a task takes up when its coding agent continues that one’s session', async () => {
    const run = vi.fn(async ({ onEvent }: CodingAgentRun) => {
      onEvent({ kind: 'session', id: 's-1' })
      return { text: '改好了', sessionId: 's-1' }
    })
    const claude = [{ id: 'claude', name: 'Claude Code', canSetEffort: true }]
    const agents: CodingAgents = { installed: () => claude, found: async () => claude, run }
    const handOff = (sessionId?: string) => ({
      name: 'run_coding_agent',
      input: { agent: 'claude', prompt: '改页面', dir: '.', ...(sessionId ? { sessionId } : {}) },
    })
    const model = scriptedModel({
      chat: [
        now(undefined, [startTask('修登录页')]),
        now('开了。'),
        now('修好了。'),
        now(undefined, [startTask('改注册页')]),
        now('开了。'),
      ],
      task: [now(undefined, [handOff()]), now('修好了'), now(undefined, [handOff('s-1')]), now('改好了')],
    })
    const { store, harness } = setup(model, () => ({}), NO_MCP, choicesOf(), agents)
    await harness.send('chief', '修登录页')
    await reported(store)
    await harness.send('chief', '注册页也照着改')
    await vi.waitFor(() => expect(store.tasksOf('chief', 2).map((task) => task.status)).toEqual(['done', 'done']))
    const [second, first] = store.tasksOf('chief', 2)
    expect(first?.continues).toBeUndefined()
    expect(second?.continues).toBe(first?.id)
  })

  it('lists a file written by a task in the library of its bot', async () => {
    const model = scriptedModel({
      chat: [now(undefined, [startTask('日报')]), now('开了。')],
      task: [now(undefined, [{ name: 'write_file', input: { path: '日报/1.md', content: '三件事' } }]), now('写好了')],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '写份日报')
    await reported(store)
    const libraries = events.flatMap((e) => (e.kind === 'library' && e.botId === 'chief' ? [e.library] : []))
    expect(libraries.at(-1)?.map((item) => item.path)).toEqual(['日报/1.md'])
  })

  it('shows its progress on the task while it runs', async () => {
    const model = scriptedModel({
      chat: [now(undefined, [startTask('日报')]), now('开了。')],
      task: [now(undefined, [{ name: 'set_status', input: { text: '核对 star 数' } }]), now('好了')],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '写份日报')
    await reported(store)
    const views = events.flatMap((e) => (e.kind === 'tasks' && e.botId === 'chief' ? e.tasks : []))
    expect(views).toContainEqual(expect.objectContaining({ status: 'running', statusText: '核对 star 数' }))
    expect(store.tasksOf('chief', 10)).toMatchObject([{ status: 'done', statusText: '核对 star 数' }])
  })

  it('points the result at the task transcript, which opens with the brief', async () => {
    const script = {
      chat: [now(undefined, [startTask('日报', '写份日报，分三段')]), now('开了。'), now('写好了。')],
      task: [now('日报：三件事')],
    }
    const model = scriptedModel(script)
    const { store, harness } = setup(model)
    await harness.send('chief', '写份日报')
    await reported(store)
    const [task] = store.tasksOf('chief', 10)
    expect(userText(chatCalls(model)[2])).toContain(`${task.id}#1`)
    script.chat.push(
      now(undefined, [{ name: 'read_history', input: { ref: `${task.id}#1`, around: 0 } }]),
      now('看到了。'),
    )
    await harness.send('chief', '任务说明是什么？')
    const [opened] = toolOutputs(store, 'read_history')
    expect(opened).toContain('写份日报，分三段')
  })

  it('clips a long conclusion and says where to read all of it', async () => {
    const full = '长'.repeat(3000) + '结尾的例外'
    const model = scriptedModel({
      chat: [now(undefined, [startTask('长文')]), now('开了。')],
      task: [now(full)],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '写长文')
    await reported(store)
    const [task] = store.tasksOf('chief', 10)
    const result = store.history('chief').at(-2)
    const text = result?.kind === 'task-result' ? result.text : ''
    expect(text.length).toBeLessThan(2100)
    expect(text).toContain(`${task.id}#2`)
    expect(result).toMatchObject({ isClipped: true })
    expect(userText(chatCalls(model)[2])).not.toContain('结尾的例外')
    expect(harness.taskConclusion('chief', result?.seq ?? 0)).toBe(full)
  })

  it('opens a delegated conclusion after two offline restarts without running the task or reporting twice', () => {
    const { store } = setup(null)
    const full = '长'.repeat(3000) + '九点集合'
    store.append('t1', { kind: 'from-bot', from: 'chief', text: '排班' })
    store.append('t1', { kind: 'bot', text: '中间进度' })
    store.append('t1', { kind: 'bot', text: full })
    store.saveTask(
      {
        id: 't1',
        title: '排班',
        botId: 'secretary',
        requestedBy: 'chief',
        source: { kind: 'chat' },
        status: 'done',
        statusText: '',
        createdAt: 1,
      },
      {
        kind: 'task-result',
        title: '排班',
        status: 'done',
        taskId: 't1',
        text: '长…（结论共 3004 字，全文用 read_history 打开 t1#3，按提示续读）',
      },
    )
    store.close()
    for (let restart = 0; restart < 2; restart++) {
      const reopened = setup(null)
      expect(reopened.harness.taskConclusion('chief', 1)).toBe(full)
      expect(reopened.store.history('chief')).toHaveLength(1)
      expect(reopened.store.history('chief')[0]).toMatchObject({ text: expect.not.stringContaining('九点集合') })
      expect(reopened.store.pendingResults()).toEqual([])
      reopened.store.close()
    }
  })

  it('refuses unrelated chat entries, wrong owners, unfinished tasks and non-final task text', () => {
    const { store, harness } = setup(null)
    const task = {
      id: 't1',
      title: '排班',
      botId: 'secretary',
      requestedBy: 'chief',
      source: { kind: 'chat' },
      status: 'done',
      statusText: '',
      createdAt: 1,
    } as const
    const result = { kind: 'task-result', title: task.title, status: 'done', taskId: task.id, text: '旧消息' } as const
    store.append(task.id, { kind: 'bot', text: '中间进度' })
    store.saveTask(task)
    store.append('chief', { kind: 'user', text: '排班' })
    store.append('chief', { ...result, status: 'failed' })
    store.append('secretary', result)
    expect(() => harness.taskConclusion('chief', 1)).toThrow()
    expect(() => harness.taskConclusion('chief', 2)).toThrow()
    expect(() => harness.taskConclusion('secretary', 1)).toThrow()
    expect(() => harness.taskConclusion(task.id, 1)).toThrow()
    const entry = store.append('chief', result)
    store.syncRoster([{ id: 'secretary', name: '秘书' }])
    expect(() => harness.taskConclusion('chief', entry.seq)).toThrow()
    store.syncRoster([
      { id: 'chief', name: 'CEO' },
      { id: 'secretary', name: '秘书' },
    ])
    store.saveTask({ ...task, status: 'running' })
    expect(() => harness.taskConclusion('chief', entry.seq)).toThrow()
    store.saveTask(task)
    store.append(task.id, { kind: 'tool', name: 'read_file', output: '内部文件' })
    expect(() => harness.taskConclusion('chief', entry.seq)).toThrow()
  })

  it('hands the task its brief as the one message, saying who it came from', async () => {
    const model = scriptedModel({ chat: [now(undefined, [startTask('调研', '查五个仓库')]), now('开了。')], task: [] })
    const { store, harness } = setup(model)
    await harness.send('chief', '调研一下')
    await reported(store)
    expect(taskCalls(model)[0].prompt.filter((message) => message.role === 'user')).toEqual([
      { role: 'user', content: [{ type: 'text', text: '任务说明（来自「CEO」）：\n查五个仓库' }] },
    ])
  })

  const noConclusion = { status: 'failed', text: '任务结束了，但没有写出结论' }
  for (const progress of [[], ['我先读取源文档。'], ['读完了。', '正在校对第 2 页。']]) {
    it.each([
      { closing: undefined, expected: noConclusion },
      { closing: '  ', expected: noConclusion },
      { closing: '...', expected: noConclusion },
      { closing: '已改好。', expected: { status: 'done', text: '已改好。' } },
      { closing: '42', expected: { status: 'done', text: '42' } },
    ])(
      `judges the task by its final reply "$closing" regardless of earlier progress ${JSON.stringify(progress)}`,
      async ({ closing, expected }) => {
        const steps = progress.map((text) => now(text, [{ name: 'set_status', input: { text } }]))
        const model = scriptedModel({
          chat: [now(undefined, [startTask('改文档')]), now('开了。')],
          task: [...steps, now(closing)],
        })
        const { store, harness } = setup(model)
        await harness.send('chief', '改一下文档')
        await reported(store)
        expect(store.tasksOf('chief', 1)[0].status).toBe(expected.status)
        expect(store.history('chief').at(-2)).toMatchObject({ kind: 'task-result', ...expected })
      },
    )
  }

  it('fails a task the model cut off at its output limit, saying to write in parts', async () => {
    const cutOff = {
      stream: simulateReadableStream({
        chunks: [
          { type: 'stream-start' as const, warnings: [] },
          { type: 'text-start' as const, id: 't' },
          { type: 'text-delta' as const, id: 't', delta: '需求文档第一章' },
          { type: 'text-end' as const, id: 't' },
          { type: 'finish' as const, finishReason: { unified: 'length' as const, raw: undefined }, usage },
        ],
      }),
    }
    const model = scriptedModel({ chat: [now(undefined, [startTask('写文档')]), now('开了。')], task: [() => cutOff] })
    const { store, harness } = setup(model)
    await harness.send('chief', '写份文档')
    await reported(store)
    expect(store.tasksOf('chief', 10)).toMatchObject([
      { status: 'failed', failureReason: expect.stringContaining('分几次写') },
    ])
  })

  it('reports a task that used up its steps mid-work as failed, not done', async () => {
    const working = now('接下来打开第二个仓库', [{ name: 'set_status', input: { text: '读仓库' } }])
    const model = scriptedModel({
      chat: [now(undefined, [startTask('调研')]), now('开了。')],
      task: Array.from({ length: 3 }, () => working),
    })
    const { store, harness } = setup(model, () => ({ taskSteps: 3 }))
    await harness.send('chief', '调研一下')
    await reported(store)
    expect(store.history('chief').at(-2)).toMatchObject({
      kind: 'task-result',
      status: 'failed',
      text: '步数用完仍未完成，停在「读仓库」',
    })
  })

  it('stops a waiting task so that it never starts', async () => {
    const tasks = gate()
    const script = {
      chat: [
        now(
          undefined,
          ['甲', '乙', '丙', '丁'].map((title) => startTask(title)),
        ),
        now('开了四个。'),
      ],
      task: [tasks.held('好了'), tasks.held('好了'), tasks.held('好了'), now('丁好了')],
    }
    const model = scriptedModel(script)
    const { store, harness } = setup(model)
    await harness.send('chief', '做四件事')
    const fourth = store.tasksOf('chief', 10).find((task) => task.title === '丁')
    script.chat.push(now(undefined, [{ name: 'stop_task', input: { taskId: fourth?.id } }]), now('丁停了。'))
    await harness.send('chief', '丁不用做了')
    tasks.open()
    await vi.waitFor(() =>
      expect(
        store
          .tasksOf('chief', 10)
          .map((task) => task.status)
          .sort(),
      ).toEqual(['done', 'done', 'done', 'stopped']),
    )
    expect(taskCalls(model)).toHaveLength(3)
  })

  it('starts a waiting task as soon as more tasks may run at once', async () => {
    const tasks = gate()
    const model = scriptedModel({
      chat: [now(undefined, [startTask('甲'), startTask('乙')]), now('开了两个。')],
      task: [tasks.held('好了'), tasks.held('好了')],
    })
    let runningTasks = 1
    const { store, harness } = setup(model, () => ({ runningTasks }))
    await harness.send('chief', '做两件事')
    const statuses = () =>
      store
        .tasksOf('chief', 10)
        .map((task) => task.status)
        .sort()
    expect(statuses()).toEqual(['running', 'waiting'])
    runningTasks = 2
    harness.startWaitingTasks()
    expect(statuses()).toEqual(['running', 'running'])
    tasks.open()
    await vi.waitFor(() => expect(statuses()).toEqual(['done', 'done']))
  })

  it('marks tasks that were running when the app quit as interrupted and says so in the chat that started them, without starting a turn', () => {
    const model = scriptedModel({ chat: [], task: [] })
    const { store } = setup(model)
    const task = {
      botId: 'chief',
      requestedBy: 'chief',
      source: { kind: 'chat' as const },
      title: '调研',
      statusText: '',
      createdAt: 1,
    }
    store.saveTask({ ...task, id: 't1', status: 'running' })
    const amendments = [{ text: '只列来源', isDelivered: false }]
    store.saveTask({ ...task, id: 't2', status: 'waiting', amendments })
    store.saveTask({ ...task, id: 't3', status: 'done' })
    createHarness({
      store,
      workspace: createWorkspace(path.join(dir, 'library')),
      skills: createSkills({ dir: path.join(dir, 'skills'), store, emit: () => {} }),
      getModel: () => model,
      models: choicesOf(),
      searchConfig: () => null,
      windowTokensOf: () => 1_000_000,
      mcp: NO_MCP,
      codingAgents: NO_CODING_AGENTS,
      cliTools: NO_CLI_TOOLS,
      emit: (e) => events.push(e),
      limits: () => DEFAULT_LIMITS,
      isOkrOn: () => true,
    })
    expect(['t1', 't2', 't3'].map((id) => store.task(id)?.status)).toEqual(['interrupted', 'interrupted', 'done'])
    const results = store.history('chief').flatMap((entry) => (entry.kind === 'task-result' ? [entry] : []))
    expect(results.map((entry) => entry.taskId).sort()).toEqual(['t1', 't2'])
    expect(results[0]).toMatchObject({ status: 'failed', title: '调研', text: expect.stringContaining('被打断') })
    expect(store.task('t2')?.amendments).toEqual(amendments)
    expect(results.find((result) => result.taskId === 't2')?.text).toContain('未送达')
    expect(model.doStreamCalls).toHaveLength(0)
  })

  /** Two configured MCP servers, browser and files, with one tool each; a task gets the tools of the servers it asks for. */
  function twoServers() {
    const click = vi.fn(async () => '点到了')
    const byServer: Record<string, ToolSet> = {
      browser: { browser__click: tool({ description: '点击', inputSchema: z.object({}), execute: click }) },
      files: { files__read: tool({ description: '读', inputSchema: z.object({}), execute: async () => '读到了' }) },
    }
    const mcp: Mcp = {
      configured: () => Object.keys(byServer),
      toolbox: async (servers) => ({
        servers,
        tools: Object.fromEntries(servers.flatMap((name) => Object.entries(byServer[name] ?? {}))),
      }),
    }
    return { mcp, click }
  }
  const toolNames = (call: MockLanguageModelV4['doStreamCalls'][number]) =>
    (call.tools ?? []).map((definition) => definition.name)
  const giveServers = (servers: string[]) =>
    now(undefined, [{ name: 'set_mcp_servers', input: { botId: 'secretary', servers } }])

  it('gives a task the tools of the connected MCP servers, and keeps them out of the chat', async () => {
    const { mcp, click } = twoServers()
    const model = scriptedModel({
      chat: [now(undefined, [startTask('点按钮')]), now('开了。')],
      task: [now(undefined, [{ name: 'browser__click', input: {} }]), now('点好了')],
    })
    const { store, harness } = setup(model, undefined, mcp)
    await harness.send('chief', '帮我点一下按钮')
    await reported(store)
    expect(click).toHaveBeenCalledOnce()
    expect(toolNames(chatCalls(model)[0])).not.toContain('browser__click')
  })

  it('keeps MCP away from a new bot: its chat never mentions it and its tasks get none of its tools', async () => {
    const model = scriptedModel({
      chat: [now(undefined, [startTask('查资料', '查一下资料', 'secretary')]), now('开了。')],
      task: [],
    })
    const { store, harness } = setup(model, undefined, twoServers().mcp)
    await harness.send('secretary', '查一下资料')
    await vi.waitFor(() => expect(store.tasksOf('secretary', 10)).toMatchObject([{ status: 'done' }]))
    expect(JSON.stringify(chatCalls(model)[0].prompt)).not.toContain('MCP')
    expect(JSON.stringify(chatCalls(model)[0].tools)).not.toContain('MCP')
    expect(toolNames(taskCalls(model)[0]).filter((name) => name.includes('__'))).toEqual([])
  })

  it('gives a bot only the MCP servers the main bot handed it, and names only those in its prompt', async () => {
    const script = { chat: [giveServers(['browser']), now('分好了。')], task: [] }
    const model = scriptedModel(script)
    const { store, harness } = setup(model, undefined, twoServers().mcp)
    await harness.send('chief', '让秘书能用浏览器')
    script.chat.push(now(undefined, [startTask('点按钮', '点一下按钮', 'secretary')]), now('开了。'))
    await harness.send('secretary', '帮我点一下按钮')
    await vi.waitFor(() => expect(store.tasksOf('secretary', 10)).toMatchObject([{ status: 'done' }]))
    expect(toolNames(taskCalls(model)[0]).filter((name) => name.includes('__'))).toEqual(['browser__click'])
    expect(systemOf(model, 2)).toContain('browser')
    expect(systemOf(model, 2)).not.toContain('files')
  })

  it('refuses to hand out an MCP server that is not configured, naming the ones that are', async () => {
    const model = scriptedModel({ chat: [giveServers(['playwright']), now('没分成。')], task: [] })
    const { store, harness } = setup(model, undefined, twoServers().mcp)
    await harness.send('chief', '让秘书能用 playwright')
    expect(toolOutputs(store, 'set_mcp_servers')).toEqual([expect.stringContaining('browser、files')])
    expect(store.get().bots.secretary.mcpServers).toEqual([])
  })

  it('shows the main bot which MCP servers each bot was handed', async () => {
    const model = scriptedModel({ chat: [giveServers(['files']), now('分好了。')], task: [] })
    const { harness } = setup(model, undefined, twoServers().mcp)
    await harness.send('chief', '让秘书能读文件')
    await harness.send('chief', '现在谁能用什么？')
    expect(systemOf(model, 2)).toContain('秘书（secretary）：files')
  })

  it('lets a bot saved before servers were handed out keep using every MCP server', async () => {
    const model = scriptedModel({
      chat: [now(undefined, [startTask('点按钮', '点一下按钮', 'secretary')]), now('开了。')],
      task: [],
    })
    const { store, harness } = setup(model, undefined, twoServers().mcp)
    store.updateBot('secretary', { mcpServers: undefined })
    await harness.send('secretary', '帮我点一下按钮')
    await vi.waitFor(() => expect(store.tasksOf('secretary', 10)).toMatchObject([{ status: 'done' }]))
    expect(toolNames(taskCalls(model)[0]).filter((name) => name.includes('__'))).toEqual([
      'browser__click',
      'files__read',
    ])
  })

  it('gives the chat no tools for doing the work itself, so it has to start a task', async () => {
    const model = scriptedModel({ chat: [now('你好。')], task: [] })
    const { harness } = setup(model)
    await harness.send('chief', '你好')
    const names = (chatCalls(model)[0].tools ?? []).map((tool) => tool.name)
    expect(names).toEqual(
      expect.arrayContaining(['start_task', 'stop_task', 'remember', 'search_history', 'read_history']),
    )
    for (const name of [
      'fetch_url',
      'read_file',
      'write_file',
      'run_command',
      'web_search',
      'list_files',
      'set_status',
      'ask_bot',
    ])
      expect(names).not.toContain(name)
  })

  const askSecretary = () =>
    scriptedModel({
      chat: [
        now(undefined, [{ name: 'start_task', input: { title: '查日程', brief: '查明天的日程', botId: 'secretary' } }]),
        now('交给秘书了。'),
        now('秘书说明天 10 点开会。'),
      ],
      task: [now('明天 10 点开会')],
    })

  it('runs a task as another bot, with its duty, and hands the result to the bot that asked', async () => {
    const model = askSecretary()
    const { store, harness } = setup(model)
    await harness.send('chief', '明天有什么安排？')
    await reported(store)
    expect(JSON.stringify(taskCalls(model)[0].prompt[0])).toContain('你是「秘书」')
    expect(userText(taskCalls(model)[0])).toContain('任务说明（来自「CEO」）')
    expect(store.history('secretary')).toEqual([])
    expect(store.tasksOf('secretary', 10)).toMatchObject([{ requestedBy: 'chief', status: 'done' }])
  })

  it('shows the asking bot the tasks it started under another bot', async () => {
    const model = askSecretary()
    const { store, harness } = setup(model)
    await harness.send('chief', '明天有什么安排？')
    await reported(store)
    expect(JSON.stringify(chatCalls(model)[2].prompt.at(-1))).toContain('查日程：完成')
  })

  it('sends a later turn what an earlier one sent before its note unchanged, so the API can read it from its cache', async () => {
    const model = askSecretary()
    const { store, harness } = setup(model)
    await harness.send('chief', '明天有什么安排？')
    await reported(store)
    const first = chatCalls(model)[0].prompt.slice(0, -1)
    expect(chatCalls(model)[2].prompt.slice(0, first.length)).toEqual(first)
  })

  it.each([{}, { bot_id: 'secretary' }, { botID: 'secretary' }, { botId: '' }, { botId: '   ' }])(
    'does not start a task without an explicit botId (%j)',
    async (target) => {
      const input = { title: '查日程', brief: '让秘书查明天的日程', ...target }
      const model = scriptedModel({ chat: [now(undefined, [{ name: 'start_task', input }])], task: [] })
      const { store, harness } = setup(model)
      await harness.send('chief', '让秘书查明天的日程')
      expect(store.tasksRequestedBy('chief', 10)).toEqual([])
      expect(taskCalls(model)).toHaveLength(0)
      expect(toolOutputs(store, 'start_task')).toEqual([expect.stringContaining('必须填写 botId')])
    },
  )

  it('starts only the delegated task when the model corrects a missing botId', async () => {
    const input = { title: '查日程', brief: '查明天的日程' }
    const model = scriptedModel({
      chat: [
        now(undefined, [{ name: 'start_task', input }]),
        now(undefined, [{ name: 'start_task', input: { ...input, botId: 'secretary' } }]),
        now('交给秘书了。'),
      ],
      task: [now('明天 10 点开会')],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '让秘书查明天的日程')
    await reported(store)
    const feedback = chatCalls(model)[1].prompt.filter((message) => message.role === 'tool')
    expect(JSON.stringify(feedback)).toContain('必须填写 botId')
    expect(store.tasksRequestedBy('chief', 10)).toMatchObject([{ botId: 'secretary', requestedBy: 'chief' }])
  })

  it('refuses to start a task as a bot that does not exist', async () => {
    const model = scriptedModel({
      chat: [now(undefined, [{ name: 'start_task', input: { title: '查日程', brief: '查', botId: 'ghost' } }])],
      task: [],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '让 ghost 去查')
    expect(toolOutputs(store, 'start_task')).toEqual([expect.stringContaining('没有 id 为 ghost 的 Bot')])
    expect(store.tasksOf('ghost', 10)).toEqual([])
  })

  it('runs a routine that comes due as a task of its bot, reporting back to its chat', async () => {
    const model = scriptedModel({ chat: [now('日报写好了，三件事。')], task: [now('日报：三件事')] })
    const { store, harness } = setup(model)
    withRoutine(store, true)
    harness.startRoutine('chief', 'r1')
    await reported(store)
    expect(kinds(store)).toEqual(['task-result', 'bot'])
    expect(store.history('chief')[0]).toMatchObject({ isRoutine: true })
    expect(userText(chatCalls(model)[0])).toContain('例行任务「日报」')
    expect(store.tasksOf('chief', 10)).toMatchObject([
      { title: '日报', source: { kind: 'routine', routineId: 'r1' }, status: 'done' },
    ])
    expect(userText(taskCalls(model)[0])).toContain('写日报')
  })

  it('marks an unchanged routine for live and historical chats without another model call', async () => {
    const model = scriptedModel({ chat: [now('本轮无变化。')], task: [now('本轮无变化。')] })
    const { store, harness } = setup(model)
    withRoutine(store, true)
    harness.startRoutine('chief', 'r1')
    await reported(store)
    const [task] = store.tasksOf('chief', 1)
    const routineReport = { kind: 'unchanged', routineId: 'r1', taskId: task.id }
    expect(store.range('chief', 1)[0]).toMatchObject({ routineId: 'r1', isUnchanged: true })
    expect(store.history('chief')[1]).toMatchObject({ routineReport })
    expect(events).toContainEqual(
      expect.objectContaining({ kind: 'entry', entry: expect.objectContaining({ routineReport }) }),
    )
    expect(model.doStreamCalls).toHaveLength(2)
  })

  it('never folds a reply that adds a warning to a quiet task', async () => {
    const model = scriptedModel({ chat: [now('本轮无变化。但今天漏跑了两次。')], task: [now('本轮无变化。')] })
    const { store, harness } = setup(model)
    withRoutine(store, true)
    harness.startRoutine('chief', 'r1')
    await reported(store)
    expect(store.history('chief')[1]).not.toHaveProperty('routineReport')
  })

  it('keeps an apparently quiet routine visible after a tool failed', async () => {
    const model = scriptedModel({
      chat: [now('本轮无变化。')],
      task: [now(undefined, [{ name: 'read_file', input: { path: 'missing.md' } }]), now('本轮无变化。')],
    })
    const { store, harness } = setup(model)
    withRoutine(store, true)
    harness.startRoutine('chief', 'r1')
    await reported(store)
    expect(store.history('chief')[0]).toMatchObject({ status: 'done', isUnchanged: false })
    expect(store.history('chief')[1]).not.toHaveProperty('routineReport')
  })

  it('does not start a routine again while its last run is unfinished, nor one that is paused', async () => {
    const task = gate()
    const model = scriptedModel({ chat: [], task: [task.held('日报')] })
    const { store, harness } = setup(model)
    withRoutine(store, true)
    harness.startRoutine('chief', 'r1')
    harness.startRoutine('chief', 'r1')
    expect(store.tasksOf('chief', 10)).toHaveLength(1)
    task.open()
    await reported(store)
    withRoutine(store, false)
    harness.startRoutine('chief', 'r1')
    expect(store.tasksOf('chief', 10)).toHaveLength(1)
  })

  it('stops a task that runs too long and reports it as timed out', async () => {
    const hangUntilAborted: Scripted = (abortSignal) =>
      new Promise((_, reject) => abortSignal?.addEventListener('abort', () => reject(abortSignal.reason)))
    const model = scriptedModel({
      chat: [now(undefined, [startTask('调研')]), now('开了。')],
      task: [hangUntilAborted],
    })
    const { store, harness } = setup(model, () => ({ taskTimeoutMinutes: 50 / 60_000 }))
    await harness.send('chief', '调研一下')
    await reported(store)
    expect(store.history('chief').at(-2)).toMatchObject({ kind: 'task-result', status: 'failed' })
    expect(JSON.stringify(store.history('chief').at(-2))).toContain('超时')
    expect(store.tasksOf('chief', 10)).toMatchObject([
      { status: 'failed', failureReason: expect.stringContaining('超时') },
    ])
  })

  it('reports a task the model provider refused for an empty balance in words the user understands', async () => {
    const model = scriptedModel({
      chat: [now(undefined, [startTask('调研')]), now('开了。')],
      task: [
        () => {
          throw new APICallError({
            message: 'Payment Required',
            url: 'https://api',
            requestBodyValues: {},
            statusCode: 402,
          })
        },
      ],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '调研一下')
    await reported(store)
    expect(store.history('chief').at(-2)).toMatchObject({ kind: 'task-result', status: 'failed', text: '账户余额不足' })
  })

  it('runs a routine again once its last run has ended', async () => {
    const model = scriptedModel({ chat: [], task: [now('日报一'), now('日报二')] })
    const { store, harness } = setup(model)
    withRoutine(store, true)
    harness.startRoutine('chief', 'r1')
    await vi.waitFor(() => expect(store.tasksOf('chief', 10)).toMatchObject([{ status: 'done' }]))
    harness.startRoutine('chief', 'r1')
    await vi.waitFor(() => expect(store.tasksOf('chief', 10).map((task) => task.status)).toEqual(['done', 'done']))
  })

  it('stops a task from the panel only through the bot that runs it', async () => {
    const task = gate()
    const model = scriptedModel({
      chat: [now(undefined, [startTask('调研')]), now('开了。')],
      task: [task.held('好了')],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '调研一下')
    const [running] = store.tasksOf('chief', 10)
    expect(() => harness.stopTask('secretary', running.id)).toThrow('没有进行中的任务')
    harness.stopTask('chief', running.id)
    expect(store.task(running.id)?.status).toBe('stopped')
    task.open()
  })

  it('offers the user a stop confirmation in the executing chat without granting the bot control', async () => {
    const task = gate()
    const script = {
      chat: [
        now(undefined, [{ name: 'start_task', input: { title: '查日程', brief: '查', botId: 'secretary' } }]),
        now('交给秘书了。'),
      ],
      task: [task.held('10 点')],
    }
    const model = scriptedModel(script)
    const { store, harness } = setup(model)
    await harness.send('chief', '让秘书查日程')
    const [asked] = store.tasksOf('secretary', 10)
    script.chat.push(now(undefined, [{ name: 'stop_task', input: { taskId: asked.id } }]), now('请确认。'))
    await harness.send('secretary', '把 CEO 让你查的停掉')
    expect(store.task(asked.id)?.status).toBe('running')
    expect(userText(chatCalls(model)[2])).toContain(asked.id)
    expect(store.toolEntries('secretary', 'stop_task')).toMatchObject([
      { output: { confirm: true, taskId: asked.id, botId: 'secretary', title: '查日程' } },
    ])
    expect(
      harness.context('secretary')?.transcript.messages.some((message) => message.text.includes('只展示确认卡')),
    ).toBe(true)
    harness.stopTask('secretary', asked.id)
    expect(store.task(asked.id)?.status).toBe('stopped')
    task.open()
  })

  it('gives a running task an explicit amendment even when the previous step would have ended it', async () => {
    const task = gate()
    const script = {
      chat: [now(undefined, [startTask('日报', '用甲方案')]), now('开始了')],
      task: [task.held('旧稿'), now('新稿')],
    }
    const model = scriptedModel(script)
    const { store, harness } = setup(model)
    await harness.send('chief', '写日报')
    const [running] = store.tasksOf('chief', 1)
    script.chat.push(
      now(undefined, [{ name: 'amend_task', input: { taskId: running.id, text: '改用乙方案' } }]),
      now('收到'),
    )
    await harness.send('chief', '改用乙方案')
    expect(store.task(running.id)?.amendments).toEqual([{ text: '改用乙方案', isDelivered: false }])
    task.open()
    await reported(store)
    expect(userText(taskCalls(model)[1])).toContain('改用乙方案')
    expect(store.task(running.id)?.amendments).toEqual([{ text: '改用乙方案', isDelivered: true }])
    expect(store.history('chief').at(-2)).toMatchObject({ kind: 'task-result', text: '新稿' })
    expect(store.range(running.id, 1)).toContainEqual(expect.objectContaining({ kind: 'user', text: '改用乙方案' }))
  })

  it('delivers a repeated instruction again when the previous one already reached the task', async () => {
    const first = gate()
    const second = gate()
    const script = {
      chat: [now(undefined, [startTask('日报')]), now('开始了')],
      task: [first.held('旧稿'), second.held('初稿'), now('新稿')],
    }
    const model = scriptedModel(script)
    const { store, harness } = setup(model)
    await harness.send('chief', '写日报')
    const [running] = store.tasksOf('chief', 1)
    const amend = async () => {
      script.chat.push(
        now(undefined, [{ name: 'amend_task', input: { taskId: running.id, text: '不要写文件' } }]),
        now('收到'),
      )
      await harness.send('chief', '不要写文件')
    }
    await amend()
    first.open()
    await vi.waitFor(() => expect(taskCalls(model)).toHaveLength(2))
    await amend()
    expect(store.task(running.id)?.amendments).toHaveLength(2)
    second.open()
    await reported(store)
    expect(taskCalls(model)).toHaveLength(3)
    expect(store.history('chief').at(-2)).toMatchObject({ text: '新稿' })
  })

  it('asks for confirmation when a newer correction overtakes an earlier chat request', async () => {
    const task = gate()
    const delay = gate()
    const script = {
      chat: [now(undefined, [startTask('日报')]), now('开始了')],
      task: [task.held('旧稿'), now('丙稿')],
    }
    const model = scriptedModel(script)
    const { store, harness } = setup(model)
    await harness.send('chief', '写日报')
    const [running] = store.tasksOf('chief', 1)
    script.chat.push(async (signal) => {
      await delay.held('等待')(signal)
      return step(undefined, [{ name: 'amend_task', input: { taskId: running.id, text: '改用乙' } }])
    })
    const earlier = harness.send('chief', '改用乙')
    await vi.waitFor(() => expect(chatCalls(model)).toHaveLength(3))
    harness.amendTask('chief', running.id, '改用丙', 0)
    delay.open()
    await earlier
    expect(store.task(running.id)?.amendments).toEqual([{ text: '改用丙', isDelivered: false }])
    expect(store.toolEntries('chief', 'amend_task')).toMatchObject([{ output: { confirm: true, revision: 1 } }])
    task.open()
    await reported(store)
    expect(userText(chatCalls(model)[4])).toContain('改用丙')
  })

  it('does not use a quoted reply as a direct amendment or stop instruction', async () => {
    const task = gate()
    const script = { chat: [now(undefined, [startTask('日报')]), now('开始了')], task: [task.held('旧稿')] }
    const model = scriptedModel(script)
    const { store, harness } = setup(model)
    await harness.send('chief', '写日报')
    const [running] = store.tasksOf('chief', 1)
    script.chat.push(
      now(undefined, [
        { name: 'amend_task', input: { taskId: running.id, text: '只做摘要' } },
        { name: 'stop_task', input: { taskId: running.id } },
      ]),
    )
    await harness.send('chief', '只做摘要', [], 1)
    expect(store.task(running.id)?.amendments).toBeUndefined()
    expect(store.task(running.id)?.status).toBe('running')
    expect(store.toolEntries('chief', 'amend_task')).toMatchObject([{ output: { confirm: true, revision: 0 } }])
    task.open()
    await reported(store)
  })

  it('rejects stale tool calls before writing and applies successive changes in order only to the intended task', async () => {
    const task = gate()
    const first = task.held('旧稿')
    const model = scriptedModel({
      chat: [now(undefined, [startTask('日报'), startTask('周报')]), now('开始了')],
      task: [
        async (signal) => {
          await first(signal)
          return step(undefined, [{ name: 'write_file', input: { path: 'old.md', content: '不应写入' } }])
        },
        now('周报好了'),
        now(undefined, [{ name: 'set_status', input: { text: '按新要求做摘要' } }]),
        now('日报好了'),
      ],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '写日报和周报')
    const daily = store.tasksOf('chief', 2).find((task) => task.title === '日报')
    if (!daily) throw new Error('missing task')
    expect(() => harness.amendTask('secretary', daily.id, '错误任务', 0)).toThrow()
    harness.amendTask('chief', daily.id, '不要写入', 0)
    expect(() => harness.amendTask('chief', daily.id, '过期确认', 0)).toThrow()
    harness.amendTask('chief', daily.id, '只要摘要', 1)
    task.open()
    await vi.waitFor(() => expect(store.task(daily.id)?.status).toBe('done'))
    expect(fs.existsSync(path.join(dir, 'library', 'old.md'))).toBe(false)
    expect(userText(taskCalls(model)[1])).not.toContain('不要写入')
    expect(userText(taskCalls(model)[2])).toMatch(/不要写入.*只要摘要/)
    expect(store.task(daily.id)?.statusText).toBe('按新要求做摘要')
    expect(() => harness.amendTask('chief', daily.id, '来晚了', 2)).toThrow()
  })

  it('delivers a change to a waiting task in its very first step', async () => {
    const first = gate()
    const model = scriptedModel({
      chat: [now(undefined, [startTask('日报'), startTask('周报')]), now('开始了')],
      task: [first.held('日报好了'), now('周报好了')],
    })
    const { store, harness } = setup(model, () => ({ runningTasks: 1 }))
    await harness.send('chief', '写日报和周报')
    const waiting = store.tasksOf('chief', 2).find((task) => task.status === 'waiting')
    if (!waiting) throw new Error('missing waiting task')
    harness.amendTask('chief', waiting.id, '写英文版', 0)
    first.open()
    await vi.waitFor(() => expect(store.task(waiting.id)?.status).toBe('done'))
    expect(userText(taskCalls(model)[1])).toContain('写英文版')
  })

  it('never reports a superseded conclusion when the task step limit prevents delivery', async () => {
    const first = gate()
    const model = scriptedModel({
      chat: [now(undefined, [startTask('日报')]), now('开始了')],
      task: [first.held('旧版')],
    })
    const { store, harness } = setup(model, () => ({ taskSteps: 1 }))
    await harness.send('chief', '写日报')
    const [running] = store.tasksOf('chief', 1)
    harness.amendTask('chief', running.id, '只要摘要', 0)
    first.open()
    await reported(store)
    expect(store.history('chief').at(-2)).toMatchObject({
      kind: 'task-result',
      status: 'failed',
      text: expect.stringContaining('未送达'),
    })
    expect(store.task(running.id)?.amendments).toEqual([{ text: '只要摘要', isDelivered: false }])
  })

  it('runs a task by one of its flows, which the task follows step by step', async () => {
    const byFlow = {
      name: 'start_task',
      input: { title: '发版说明', brief: '整理 v0.9 的发版说明', botId: 'chief', flowId: 'f1' },
    }
    const model = scriptedModel({ chat: [now(undefined, [byFlow]), now('开了。')], task: [now('草稿写好了')] })
    const { store, harness } = setup(model)
    withFlow(store)
    await harness.send('chief', '整理发版说明')
    await reported(store)
    const system = JSON.stringify(taskCalls(model)[0].prompt[0])
    expect(system).toContain('按流程「发版说明」做')
    expect(system).toContain('1. 列出合并的 PR')
    expect(system).toContain('注意：贴之前先给用户看')
    expect(store.tasksOf('chief', 10)).toMatchObject([{ flowId: 'f1', status: 'done' }])
    expect(store.history('chief').at(-2)).toMatchObject({ kind: 'task-result', status: 'done', flowId: 'f1' })
    const views = events.flatMap((event) => (event.kind === 'tasks' ? event.tasks : []))
    expect(views.at(-1)).toMatchObject({ title: '发版说明', flowId: 'f1' })
  })

  it.each([{ flowId: 'f1' }, { miniAppId: 'a1' }])('requires the owner as botId when passing %j', async (resource) => {
    const input = { title: '发版说明', brief: '整理', botId: 'secretary', ...resource }
    const model = scriptedModel({ chat: [now(undefined, [{ name: 'start_task', input }])], task: [] })
    const { store, harness } = setup(model)
    withFlow(store)
    await harness.send('chief', '让秘书整理发版说明')
    expect(toolOutputs(store, 'start_task')).toEqual([expect.stringContaining('botId 必须是「chief」')])
    expect(store.tasksRequestedBy('chief', 10)).toEqual([])
  })

  it('runs a task without a flow when the flow id is left empty', async () => {
    const empty = { name: 'start_task', input: { title: '周报', brief: '写周报', botId: 'chief', flowId: '' } }
    const model = scriptedModel({ chat: [now(undefined, [empty]), now('开了。')], task: [now('周报')] })
    const { store, harness } = setup(model)
    await harness.send('chief', '写周报')
    await reported(store)
    expect(store.tasksOf('chief', 10)).toMatchObject([{ status: 'done' }])
    expect(store.tasksOf('chief', 10)[0].flowId).toBeUndefined()
  })

  it('refuses a task by a flow its bot does not have', async () => {
    const byFlow = {
      name: 'start_task',
      input: { title: '周报', brief: '写周报', botId: 'chief', flowId: 'f-missing' },
    }
    const model = scriptedModel({ chat: [now(undefined, [byFlow])], task: [] })
    const { store, harness } = setup(model)
    await harness.send('chief', '按周报流程写')
    expect(toolOutputs(store, 'start_task')).toEqual([expect.stringContaining('没有 id 为 f-missing 的流程')])
    expect(store.tasksOf('chief', 10)).toEqual([])
  })

  it('runs a routine by the flow it names', async () => {
    const model = scriptedModel({ chat: [now('发版说明好了。')], task: [now('草稿')] })
    const { store, harness } = setup(model)
    withFlow(store)
    withRoutine(store, true, 'f1')
    harness.startRoutine('chief', 'r1')
    await reported(store)
    expect(store.tasksOf('chief', 10)).toMatchObject([{ flowId: 'f1' }])
    expect(JSON.stringify(taskCalls(model)[0].prompt[0])).toContain('按流程「发版说明」做')
  })

  const onKimi = { name: 'start_task', input: { title: '巡检', brief: '看五个仓库', botId: 'chief', model: KIMI } }

  it('runs a task on the model the bot names, and tells the chat which one it ran on', async () => {
    const model = scriptedModel({ chat: [now(undefined, [onKimi]), now('开了。')], task: [] })
    const { store, harness } = setup(model, undefined, NO_MCP, choicesOf({ 'kimi-k2': kimiModel([step('巡检完了')]) }))
    await harness.send('chief', '用 Kimi 巡检')
    await reported(store)
    expect(taskCalls(model)).toHaveLength(0)
    expect(store.history('chief').at(-2)).toMatchObject({ kind: 'task-result', text: '巡检完了', model: 'kimi-k2' })
  })

  it('names the task as the session of its model calls', async () => {
    const model = scriptedModel({ chat: [now(undefined, [startTask('日报')])], task: [now('日报写好了')] })
    const { store, harness } = setup(model)
    await harness.send('chief', '写份日报')
    await reported(store)
    const [task] = store.tasksOf('chief', 10)
    expect(taskCalls(model)[0].headers?.['x-opencode-session']).toBe(task.id)
  })

  it('refuses a model the account does not list, naming the ones it does', async () => {
    const wrong = { ...onKimi, input: { ...onKimi.input, model: { accountId: 'kimi', model: 'kimi-k9' } } }
    const model = scriptedModel({ chat: [now(undefined, [wrong])], task: [] })
    const { store, harness } = setup(model)
    await harness.send('chief', '用 Kimi 巡检')
    expect(toolOutputs(store, 'start_task')).toEqual([expect.stringContaining('kimi-k2-turbo')])
    expect(store.tasksOf('chief', 10)).toEqual([])
  })

  it('runs a task by a flow on the model set for that flow', async () => {
    const byFlow = {
      name: 'start_task',
      input: { title: '发版说明', brief: '写 0.8 的', botId: 'chief', flowId: 'f1' },
    }
    const model = scriptedModel({ chat: [now(undefined, [byFlow]), now('开了。')], task: [] })
    const { store, harness } = setup(model, undefined, NO_MCP, choicesOf({ 'kimi-k2': kimiModel([step('草稿')]) }))
    await harness.setBotModel('chief', 'tasks', { ...KIMI, model: 'kimi-k2-turbo' })
    store.updateBot('chief', { flows: [{ ...RELEASE_FLOW, model: KIMI }] })
    await harness.send('chief', '写发版说明')
    await reported(store)
    expect(taskCalls(model)).toHaveLength(0)
    expect(store.tasksOf('chief', 10)).toMatchObject([{ model: KIMI, status: 'done' }])
  })

  it('switches a routine to another model, telling the panel, and runs it there from then on', async () => {
    const toKimi = { name: 'set_model', input: { target: 'routine', id: 'r1', model: KIMI } }
    const model = scriptedModel({ chat: [now(undefined, [toKimi]), now('改好了。')], task: [] })
    const { store, harness } = setup(
      model,
      undefined,
      NO_MCP,
      choicesOf({ 'kimi-k2': kimiModel([step('日报：三件事')]) }),
    )
    withRoutine(store, true)
    await harness.send('chief', '日报改用 Kimi')
    const views = events.flatMap((event) => (event.kind === 'routines' ? event.routines : []))
    expect(views.at(-1)).toMatchObject({ id: 'r1', model: 'kimi-k2' })
    harness.startRoutine('chief', 'r1')
    await reported(store)
    expect(taskCalls(model)).toHaveLength(0)
    expect(store.tasksOf('chief', 10)).toMatchObject([{ model: KIMI, status: 'done' }])
  })

  it('uses the manual task default for a routine but keeps its custom prompt in chat', async () => {
    const main = scriptedModel({ chat: [now('日报好了。')], task: [] })
    const kimi = kimiModel([step('日报：三件事')])
    const { store, harness } = setup(main, undefined, NO_MCP, choicesOf({ 'kimi-k2': kimi }))
    withRoutine(store, true)
    harness.setCustomPrompt('chief', '请在每句话前放一个星号')
    await harness.setBotModel('chief', 'tasks', KIMI)
    harness.startRoutine('chief', 'r1')
    await reported(store)
    expect(systemOf(kimi, 0)).not.toContain('请在每句话前放一个星号')
    expect(systemOf(main, 0)).toContain('请在每句话前放一个星号')
  })

  it('switches the model its tasks run on when asked, telling the panel, and runs tasks naming none there', async () => {
    const toKimi = { name: 'set_model', input: { target: 'tasks', model: KIMI } }
    const patrol = startTask('巡检', '看五个仓库')
    const model = scriptedModel({
      chat: [now(undefined, [toKimi]), now('改好了。'), now(undefined, [patrol]), now('开了。')],
      task: [],
    })
    const { store, harness } = setup(model, undefined, NO_MCP, choicesOf({ 'kimi-k2': kimiModel([step('巡检完了')]) }))
    await harness.setBotModel('chief', 'tasks', { ...KIMI, model: 'kimi-k2-turbo' })
    await harness.send('chief', '后台任务都用 Kimi')
    expect(store.get().bots.chief.taskModel).toEqual(KIMI)
    const shown = events.flatMap((event) => (event.kind === 'models' ? [event.models] : []))
    expect(shown.at(-1)).toMatchObject({ chat: null, tasks: { model: 'kimi-k2', isGone: false } })
    await harness.send('chief', '巡检一下')
    await reported(store)
    expect(taskCalls(model)).toHaveLength(0)
    expect(store.tasksOf('chief', 10)).toMatchObject([{ model: KIMI, status: 'done' }])
  })

  it('runs a task on the main model when its model cannot be reached, and tells the chat it fell back', async () => {
    const model = scriptedModel({ chat: [now(undefined, [onKimi]), now('开了。')], task: [now('巡检完了')] })
    const { store, harness } = setup(model, undefined, NO_MCP, choicesOf({ 'kimi-k2': unreachableModel() }))
    await harness.send('chief', '用 Kimi 巡检')
    await reported(store)
    expect(store.history('chief').at(-2)).toMatchObject({
      kind: 'task-result',
      status: 'done',
      model: 'mock-model-id',
      fallbackFrom: 'kimi-k2',
    })
  })
})

describe('debug reports', () => {
  const traces = () => events.flatMap((e) => (e.kind === 'trace' ? [e.trace] : []))
  const contexts = () => events.flatMap((e) => (e.kind === 'context' ? [e.context] : []))
  const debugSetup = (model: MockLanguageModelV4) => {
    const made = setup(model)
    made.harness.setDebug(true)
    return made
  }

  it('sends no context or trace while debug mode is off', async () => {
    const { harness } = setup(new MockLanguageModelV4({ doStream: [step('好。')] }))
    await harness.send('chief', '你好')
    expect(events.filter((e) => e.kind === 'context' || e.kind === 'trace')).toEqual([])
  })

  it('reports a chat turn step by step: each call with its input and output, and the API count', async () => {
    const remember = { name: 'remember', input: { text: '周报周五交', scope: 'user' } }
    const model = new MockLanguageModelV4({ doStream: [step(undefined, [remember]), step('记下了。')] })
    const { harness } = debugSetup(model)
    await harness.send('chief', '记住周报周五交')
    const last = traces().at(-1)
    expect(last).toMatchObject({ id: 'chief', title: '聊天', inputs: ['用户：记住周报周五交'], finishReason: 'stop' })
    expect(last?.endedAt).not.toBeNull()
    expect(last?.compaction).toEqual({ pending: 1, threshold: 160, folded: 0 })
    expect(last?.steps.map((s) => s.calls.map((call) => call.name))).toEqual([['remember'], []])
    expect(last?.steps[0]?.calls[0]).toMatchObject({ input: '{"text":"周报周五交","scope":"user"}', isError: false })
    expect(last?.steps[1]).toMatchObject({ text: '记下了。', usage: { input: 1, output: 1 } })
  })

  it('reports the run as it goes: it starts with no steps before the model answers', async () => {
    const { harness } = debugSetup(new MockLanguageModelV4({ doStream: [step('好。')] }))
    await harness.send('chief', '你好')
    expect(traces()[0]).toMatchObject({ steps: [], endedAt: null })
  })

  it('sends the tool records of a chat turn to the renderer as they are written', async () => {
    const remember = { name: 'remember', input: { text: '周报周五交', scope: 'bot' } }
    const { harness } = debugSetup(new MockLanguageModelV4({ doStream: [step(undefined, [remember]), step('好。')] }))
    await harness.send('chief', '记住')
    const kinds = events.flatMap((e) => (e.kind === 'entry' ? [e.entry.kind] : []))
    expect(kinds).toEqual(['user', 'tool', 'bot'])
  })

  it('ends the report with the reason a turn failed', async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => {
        throw new Error('接口挂了')
      },
    })
    const { harness } = debugSetup(model)
    await harness.send('chief', '你好')
    expect(traces().at(-1)).toMatchObject({ error: expect.stringContaining('接口挂了') })
    expect(traces().at(-1)?.endedAt).not.toBeNull()
  })

  it('shows the context a turn sends: its sections make up the system prompt, and the API count replaces the guess', async () => {
    const model = new MockLanguageModelV4({ doStream: [step('好。')] })
    const { harness } = debugSetup(model)
    await harness.send('chief', '你好')
    const [guessed, counted, after] = contexts()
    expect(guessed?.measured).toBeNull()
    expect(guessed?.sections.map((s) => (s.heading ? `## ${s.heading}\n\n${s.text}` : s.text)).join('\n\n')).toBe(
      systemOf(model, 0),
    )
    expect(guessed?.transcript).toMatchObject({ from: 1, to: 1, counts: { user: 1 } })
    expect(guessed?.tools.definitions.map((tool) => tool.name)).toContain('remember')
    expect(counted?.measured).toMatchObject({ input: 1 })
    expect(harness.context('chief')?.tokensPerChar).toBe(counted?.tokensPerChar)
    expect(after?.transcript.counts).toMatchObject({ user: 1, bot: 1 }) // sent again once the reply is in
  })

  it('has no context for a bot it does not know', () => {
    const { harness } = debugSetup(new MockLanguageModelV4({ doStream: [] }))
    expect(harness.context('nobody')).toBeNull()
  })

  it('reports a task to the bot that runs it, under the task id', async () => {
    const start = { name: 'start_task', input: { title: '查日程', brief: '查明天', botId: 'secretary' } }
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [start]), step('交给秘书了。'), step('明天 10 点开会。'), step('秘书说 10 点。')],
    })
    const { store, harness } = debugSetup(model)
    await harness.send('chief', '让秘书查日程')
    await vi.waitFor(() => expect(store.tasksOf('secretary', 1)[0]?.status).toBe('done'))
    const [task] = store.tasksOf('secretary', 1)
    const reported = events.flatMap((e) => (e.kind === 'trace' && e.trace.id === task.id ? [e] : []))
    expect(reported.at(-1)).toMatchObject({ botId: 'secretary', trace: { title: '查日程', inputs: ['查明天'] } })
  })
})

describe('bot customization', () => {
  it('refreshes the idle debug context after editing the prompt or model, only while debug is on', async () => {
    const { harness } = setup(null)
    const contexts = () => events.flatMap((event) => (event.kind === 'context' ? [event.context] : []))
    harness.setDebug(true)
    harness.setCustomPrompt('secretary', '用短句')
    expect(contexts().at(-1)?.sections.at(-1)).toEqual({ heading: '自定义提示词', text: '用短句' })
    await harness.setBotModel('secretary', 'chat', KIMI)
    expect(contexts().at(-1)?.model).toBe(KIMI.model)
    harness.setCustomPrompt('secretary', '')
    expect(
      contexts()
        .at(-1)
        ?.sections.some((section) => section.heading === '自定义提示词'),
    ).toBe(false)
    harness.setDebug(false)
    const count = contexts().length
    harness.setCustomPrompt('secretary', '用长句')
    expect(contexts()).toHaveLength(count)
  })

  it('keeps the model and prompt paired while compacting and picks up both edits on the next turn', async () => {
    const summary = Promise.withResolvers<string>()
    const main = new MockLanguageModelV4({
      doStream: [step('收到')],
      doGenerate: async () => ({
        content: [{ type: 'text', text: await summary.promise }],
        finishReason: { unified: 'stop', raw: undefined },
        usage,
        warnings: [],
      }),
    })
    const kimi = kimiModel()
    const { store, harness } = setup(main, () => ({ recentEntries: 2 }), NO_MCP, choicesOf({ 'kimi-k2': kimi }))
    for (const text of ['一', '二', '三', '四']) store.append('chief', { kind: 'user', text })
    harness.setDebug(true)
    harness.setCustomPrompt('chief', '先给三个例子')
    const first = harness.send('chief', '继续')
    await vi.waitFor(() => expect(main.doGenerateCalls).toHaveLength(1))
    const count = events.filter((event) => event.kind === 'context').length
    await harness.setBotModel('chief', 'chat', KIMI)
    harness.setCustomPrompt('chief', '请用一行概括')
    expect(events.filter((event) => event.kind === 'context')).toHaveLength(count)
    expect(harness.context('chief')?.sections.at(-1)?.text).toBe('先给三个例子')
    summary.resolve('本轮刚生成的摘要')
    await first
    expect(systemOf(main, 0)).toContain('本轮刚生成的摘要')
    expect(systemOf(main, 0)).toContain('先给三个例子')
    expect(systemOf(main, 0)).not.toContain('请用一行概括')
    const firstContext = events
      .flatMap((event) => (event.kind === 'context' ? [event.context] : []))
      .find((context) => context.sections.some((section) => section.text === '本轮刚生成的摘要'))
    expect(firstContext?.model).toBe('mock-model-id')
    expect(firstContext?.sections.at(-1)?.text).toBe('先给三个例子')
    expect(harness.context('chief')?.sections.at(-1)?.text).toBe('请用一行概括')
    expect(kimi.doStreamCalls).toHaveLength(0)
    await harness.send('chief', '再说说')
    expect(systemOf(kimi, 0)).toContain('请用一行概括')
    expect(systemOf(kimi, 0)).not.toContain('先给三个例子')
  })

  it('adds the saved prompt only to this bot’s chat and debug view without writing memories or messages', async () => {
    const main = new MockLanguageModelV4({ doStream: [step('收到'), step('好'), step('行')] })
    const { store, harness } = setup(main)
    const prompt = '  每次都用一句谚语开头。\n\n给两个例子。  '
    expect(harness.getCustomPrompt('chief')).toBe('')
    harness.setCustomPrompt('chief', prompt)
    expect(harness.getCustomPrompt('chief')).toBe(prompt)
    expect(harness.getCustomPrompt('secretary')).toBe('')
    expect(store.get().userFacts).toEqual([])
    expect(store.get().bots.chief.memories).toEqual([])
    expect(store.history('chief')).toEqual([])
    expect(harness.context('chief')?.sections.at(-1)).toEqual({ heading: '自定义提示词', text: prompt })
    expect(harness.context('chief')?.tools.definitions.map((tool) => tool.name)).not.toContain('set_custom_prompt')
    await harness.send('chief', '你好')
    await harness.send('secretary', '你好')
    harness.setCustomPrompt('chief', ' \n\t')
    expect(harness.getCustomPrompt('chief')).toBe('')
    await harness.send('chief', '你好')
    expect(systemOf(main, 0)).toContain(prompt)
    expect(systemOf(main, 1)).not.toContain(prompt)
    expect(systemOf(main, 2)).not.toContain(prompt)
  })

  it('persists the prompt and the source of manual choices on restart, leaving older choices intact', async () => {
    const { store, harness } = setup(null)
    const prompt = '例'.repeat(CUSTOM_PROMPT_MAX_CHARS)
    harness.setCustomPrompt('chief', prompt)
    expect(() => harness.setCustomPrompt('chief', prompt + '子')).toThrow()
    await harness.setBotModel('chief', 'tasks', KIMI)
    store.updateBot('chief', { model: KIMI })
    store.close()
    const reopened = setup(null)
    expect(reopened.harness.getCustomPrompt('chief')).toBe(prompt)
    expect(reopened.harness.botModels('chief')).toEqual({
      main: null,
      chat: { ...KIMI, isGone: true },
      tasks: { ...KIMI, isManual: true, isGone: true },
    })
    reopened.store.close()
  })

  it('switches chat and task defaults independently, reporting the account and source to the panel', async () => {
    const kimi = kimiModel()
    const main = new MockLanguageModelV4({ doStream: [step('主模型的回复')] })
    const { harness } = setup(main, undefined, NO_MCP, choicesOf({ 'kimi-k2': kimi }))
    const manual = { ...KIMI, isManual: true, isGone: false }
    await harness.setBotModel('chief', 'chat', KIMI)
    await harness.setBotModel('chief', 'tasks', KIMI)
    expect(events.at(-1)).toMatchObject({ kind: 'models', botId: 'chief', models: { chat: manual, tasks: manual } })
    expect(harness.botModels('secretary')).toMatchObject({ chat: null, tasks: null })
    await harness.send('chief', '你好')
    expect(kimi.doStreamCalls).toHaveLength(1)
    await harness.setBotModel('chief', 'chat', null)
    expect(harness.botModels('chief')).toMatchObject({ chat: null, tasks: manual })
    await harness.send('chief', '再聊聊')
    expect(main.doStreamCalls).toHaveLength(1)
    await harness.setBotModel('chief', 'tasks', null)
    expect(harness.botModels('chief')).toMatchObject({ chat: null, tasks: null })
  })

  it('rejects a missing model or account and refuses even a pending change when the bot leaves', async () => {
    const { store, harness } = setup(null)
    await expect(harness.setBotModel('chief', 'chat', { ...KIMI, accountId: 'unknown' })).rejects.toThrow('unknown')
    await expect(harness.setBotModel('chief', 'chat', { ...KIMI, model: 'missing' })).rejects.toThrow('missing')
    const pending = harness.setBotModel('secretary', 'tasks', KIMI)
    store.syncRoster([{ id: 'chief', name: 'CEO' }])
    await expect(pending).rejects.toThrow('secretary')
    expect(() => harness.getCustomPrompt('secretary')).toThrow('secretary')
    expect(() => harness.setCustomPrompt('secretary', '新要求')).toThrow('secretary')
    await expect(harness.setBotModel('secretary', 'tasks', null)).rejects.toThrow('secretary')
    expect(events.filter((event) => event.kind === 'models')).toEqual([])
  })

  it('leaves the old choice in place if the account disconnects while listing models', async () => {
    const choices = choicesOf()
    const { harness } = setup(null, undefined, NO_MCP, choices)
    const pending = harness.setBotModel('chief', 'chat', KIMI)
    choices.accounts = () => []
    await expect(pending).rejects.toThrow(KIMI.accountId)
    expect(harness.botModels('chief').chat).toBeNull()
  })

  it('lets a later chat request supersede a manual switch still waiting for the account', async () => {
    const listing = Promise.withResolvers<string[]>()
    const choices = choicesOf()
    choices.listModels = vi.fn(choices.listModels).mockImplementationOnce(() => listing.promise)
    const change = { name: 'set_model', input: { target: 'tasks', model: KIMI } }
    const main = new MockLanguageModelV4({ doStream: [step(undefined, [change]), step('换好了')] })
    const { store, harness } = setup(main, undefined, NO_MCP, choices)
    const earlier = harness.setBotModel('chief', 'tasks', { ...KIMI, model: 'kimi-k2-turbo' })
    await harness.send('chief', '后台任务改用 Kimi')
    listing.resolve(['kimi-k2-turbo'])
    await expect(earlier).rejects.toThrow(strings().harness.modelList.superseded)
    expect(store.get().bots.chief.taskModel).toEqual(KIMI)
  })

  it('supersedes only the pending change to the same bot and target, even when resetting to main', async () => {
    const listing = Promise.withResolvers<string[]>()
    const choices = { ...choicesOf(), listModels: () => listing.promise }
    const { harness } = setup(null, undefined, NO_MCP, choices)
    const earlier = harness.setBotModel('chief', 'chat', KIMI)
    const tasks = harness.setBotModel('chief', 'tasks', KIMI)
    const secretary = harness.setBotModel('secretary', 'chat', KIMI)
    await harness.setBotModel('chief', 'chat', null)
    listing.resolve(['kimi-k2'])
    await expect(earlier).rejects.toThrow(strings().harness.modelList.superseded)
    await Promise.all([tasks, secretary])
    expect(harness.botModels('chief')).toMatchObject({ chat: null, tasks: KIMI })
    expect(harness.botModels('secretary')).toMatchObject({ chat: KIMI, tasks: null })
  })
})

describe('model choices', () => {
  const switchChat = (model?: object) => ({ name: 'set_model', input: { target: 'chat', ...(model ? { model } : {}) } })

  it('replies on the model the user had it switch to', async () => {
    const main = new MockLanguageModelV4({ doStream: [step('主模型的回复')] })
    const { store, harness } = setup(main, undefined, NO_MCP, choicesOf({ 'kimi-k2': kimiModel() }))
    store.updateBot('chief', { model: KIMI })
    await harness.send('chief', '在吗')
    expect(main.doStreamCalls).toHaveLength(0)
    expect(store.history('chief').at(-1)).toMatchObject({ kind: 'bot', text: 'Kimi 的回复', model: 'kimi-k2' })
  })

  it('replies on the main model when the chosen one cannot be reached, noting which one it stood in for', async () => {
    const main = new MockLanguageModelV4({ doStream: [step('主模型的回复')] })
    const { store, harness } = setup(main, undefined, NO_MCP, choicesOf({ 'kimi-k2': unreachableModel() }))
    store.updateBot('chief', { model: KIMI })
    await harness.send('chief', '在吗')
    expect(store.history('chief').at(-1)).toMatchObject({
      kind: 'bot',
      text: '主模型的回复',
      model: 'mock-model-id',
      fallbackFrom: 'kimi-k2',
    })
    expect(events).not.toContainEqual(expect.objectContaining({ kind: 'error' }))
  })

  it.each([
    { message: "Model 'kimi-k2' not found. Available models: qwen3" },
    { message: 'The model `kimi-k2` was not found' },
    { message: 'Not Found', data: { error: "model 'kimi-k2' not found" } },
    { message: 'Not Found', data: { error: 'Not Found', message: "Model 'kimi-k2' was not found" } },
    { message: 'Not Found', data: { error: { code: 404, message: "Model 'kimi-k2' does not exist" } } },
    { message: 'Not found', data: { error: { code: 'model_not_found' } } },
    { message: 'Not found', data: { type: 'error', error: { type: 'not_found_error', message: 'model: kimi-k2' } } },
  ])(
    'replies on the main model when the server of the chosen one no longer has it ($message)',
    async ({ message, data }) => {
      const main = new MockLanguageModelV4({ doStream: [step('主模型的回复')] })
      const chosen = modelReturning404(message, data)
      const { store, harness } = setup(main, undefined, NO_MCP, choicesOf({ 'kimi-k2': chosen }))
      store.updateBot('chief', { model: KIMI })
      await harness.send('chief', '在吗')
      expect(store.history('chief').at(-1)).toMatchObject({
        kind: 'bot',
        text: '主模型的回复',
        model: 'mock-model-id',
        fallbackFrom: 'kimi-k2',
      })
    },
  )

  it.each([
    { message: 'Not Found' },
    { message: 'Not Found', data: { error: 'Route /model was not found' } },
    { message: 'Not Found', data: { error: "Model 'kimi-k2' not found", message: 'Please use /v1/responses' } },
    { message: 'Not Found', data: { error: 'Route not found', message: "Model 'kimi-k2' not found" } },
    { message: 'Not Found', data: { error: { code: 'model_not_found' }, message: 'Endpoint not found' } },
    { message: 'Not Found', data: { error: { code: 404, message: 'Not Found' } } },
    { message: 'Model endpoint not found. Please use /v1/responses instead.' },
    { message: 'Unsupported endpoint /v1/chat/completions', data: { error: { code: 'model_not_found' } } },
  ])('keeps a request off the main model when the chosen API says "$message"', async ({ message, data }) => {
    const main = new MockLanguageModelV4({ doStream: [step('主模型的回复')] })
    const chosen = modelReturning404(message, data)
    const { store, harness } = setup(main, undefined, NO_MCP, choicesOf({ 'kimi-k2': chosen }))
    store.updateBot('chief', { model: KIMI })
    await harness.send('chief', '在吗')
    expect(main.doStreamCalls).toHaveLength(0)
    expect(events).toContainEqual(expect.objectContaining({ kind: 'error', message: expect.stringContaining('协议') }))
  })

  it('replies on the main model when the account of the chosen one is gone', async () => {
    const main = new MockLanguageModelV4({ doStream: [step('主模型的回复')] })
    const { store, harness } = setup(main)
    store.updateBot('chief', { model: KIMI })
    await harness.send('chief', '在吗')
    expect(store.history('chief').at(-1)).toMatchObject({
      kind: 'bot',
      model: 'mock-model-id',
      fallbackFrom: 'kimi-k2',
    })
  })

  it('switches its chat model when asked, telling the panel, and replies there from the next turn', async () => {
    const main = new MockLanguageModelV4({ doStream: [step(undefined, [switchChat(KIMI)]), step('换好了。')] })
    const { store, harness } = setup(main, undefined, NO_MCP, choicesOf({ 'kimi-k2': kimiModel() }))
    await harness.send('chief', '以后用 Kimi 跟我聊')
    expect(store.get().bots.chief.model).toEqual(KIMI)
    const shown = events.flatMap((event) => (event.kind === 'models' ? [event.models] : []))
    expect(shown.at(-1)).toEqual({ main: 'mock-model-id', chat: { ...KIMI, isGone: false }, tasks: null })
    await harness.send('chief', '在吗')
    expect(store.history('chief').at(-1)).toMatchObject({ kind: 'bot', model: 'kimi-k2' })
  })

  it('goes back to the main model when asked to switch to none', async () => {
    const main = new MockLanguageModelV4({ doStream: [step(undefined, [switchChat()]), step('换回来了。')] })
    const { store, harness } = setup(main)
    store.updateBot('chief', { model: KIMI })
    await harness.send('chief', '换回主模型')
    expect(store.get().bots.chief.model).toBeUndefined()
  })

  it('refuses an account the user has not connected, naming the ones there are', async () => {
    const main = new MockLanguageModelV4({
      doStream: [step(undefined, [switchChat({ accountId: 'openai', model: 'gpt-5' })]), step('没有这个账号。')],
    })
    const { store, harness } = setup(main)
    await harness.send('chief', '用 GPT 聊')
    expect(toolOutputs(store, 'set_model')).toEqual([expect.stringContaining('Kimi')])
    expect(store.get().bots.chief.model).toBeUndefined()
  })

  it('switches a flow to another model', async () => {
    const toKimi = { name: 'set_model', input: { target: 'flow', id: 'f1', model: KIMI } }
    const main = new MockLanguageModelV4({ doStream: [step(undefined, [toKimi]), step('改好了。')] })
    const { store, harness } = setup(main)
    withFlow(store)
    await harness.send('chief', '发版说明改用 Kimi')
    expect(store.get().bots.chief.flows[0].model).toEqual(KIMI)
  })

  it('folds old turns into the summary with the main model even when it chats on another one', async () => {
    const main = new MockLanguageModelV4({
      doGenerate: {
        content: [{ type: 'text', text: '主模型的摘要' }],
        finishReason: { unified: 'stop', raw: undefined },
        usage,
        warnings: [],
      },
    })
    const { store, harness } = setup(main, undefined, NO_MCP, choicesOf({ 'kimi-k2': kimiModel() }))
    store.updateBot('chief', { model: KIMI })
    for (let i = 0; i < 170; i++) store.append('chief', { kind: i % 2 ? 'bot' : 'user', text: `msg ${i}` })
    await harness.send('chief', '继续')
    expect(store.get().bots.chief.summary).toBe('主模型的摘要')
  })

  it('lists the models of an account', async () => {
    const list = { name: 'list_models', input: { accountId: 'kimi' } }
    const main = new MockLanguageModelV4({ doStream: [step(undefined, [list]), step('有两个。')] })
    const { store, harness } = setup(main)
    await harness.send('chief', 'Kimi 有哪些模型')
    expect(toolOutputs(store, 'list_models')).toEqual([JSON.stringify({ models: ['kimi-k2', 'kimi-k2-turbo'] })])
  })

  it('switches the model of another bot when the main bot is asked, telling the panel of that bot', async () => {
    const toKimi = { name: 'set_model', input: { botId: 'secretary', target: 'chat', model: KIMI } }
    const main = new MockLanguageModelV4({ doStream: [step(undefined, [toKimi]), step('换好了。')] })
    const { store, harness } = setup(main)
    await harness.send('chief', '秘书改用 Kimi 聊天')
    expect(store.get().bots.secretary.model).toEqual(KIMI)
    expect(store.get().bots.chief.model).toBeUndefined()
    expect(events).toContainEqual(expect.objectContaining({ kind: 'models', botId: 'secretary' }))
  })

  it('lets no bot but the main one switch the model of another bot', async () => {
    const toKimi = { name: 'set_model', input: { botId: 'chief', target: 'chat', model: KIMI } }
    const main = new MockLanguageModelV4({ doStream: [step(undefined, [toKimi]), step('换不了。')] })
    const { store, harness } = setup(main)
    await harness.send('secretary', 'CEO 改用 Kimi')
    expect(store.get().bots.chief.model).toBeUndefined()
    const [refused] = store.toolEntries('secretary', 'set_model')
    expect(refused?.kind === 'tool' && JSON.stringify(refused.output)).toContain('只有 [CEO](bot:chief) 能换')
  })

  it('refuses to switch the model of a bot removed from the sidebar', async () => {
    const toKimi = { name: 'set_model', input: { botId: 'secretary', target: 'chat', model: KIMI } }
    const main = new MockLanguageModelV4({ doStream: [step(undefined, [toKimi]), step('换不了。')] })
    const { store, harness } = setup(main)
    store.syncRoster([{ id: 'chief', name: 'CEO' }])
    await harness.send('chief', '秘书改用 Kimi 聊天')
    expect(store.get().bots.secretary.model).toBeUndefined()
    expect(toolOutputs(store, 'set_model').join()).toContain('没有 id 为 secretary 的 Bot')
  })

  it('lists the models every bot runs on, with the ids of its routines and flows', async () => {
    const list = { name: 'list_bot_models', input: {} }
    const main = new MockLanguageModelV4({ doStream: [step(undefined, [list]), step('秘书用 Kimi。')] })
    const { store, harness } = setup(main)
    const routine = { id: 'r1', name: '日报', prompt: '写日报', cron: '0 8 * * *', timezone: 'Asia/Shanghai' }
    store.updateBot('secretary', {
      model: KIMI,
      routines: [{ ...routine, isEnabled: true, model: KIMI }],
      flows: [RELEASE_FLOW],
    })
    await harness.send('chief', '各个 Bot 用的什么模型')
    const [listed] = toolOutputs(store, 'list_bot_models')
    expect(JSON.parse(listed ?? '[]')).toContainEqual({
      mention: '[秘书](bot:secretary)',
      chat: KIMI,
      tasks: null,
      routines: [{ id: 'r1', name: '日报', model: KIMI }],
      flows: [{ id: RELEASE_FLOW.id, name: RELEASE_FLOW.name, model: null }],
    })
  })
})

describe('skills', () => {
  /** A skill folder on this computer, as the user would paste its path into the chat. */
  function skillFolder(name: string): string {
    const root = path.join(dir, 'sources', name)
    fs.mkdirSync(root, { recursive: true })
    fs.writeFileSync(
      path.join(root, 'SKILL.md'),
      `---\nname: ${name}\ndescription: Use ${name} for PDFs.\n---\n# Steps`,
    )
    return root
  }

  const offerOf = (store: Store, botId: string) => {
    const [entry] = store.toolEntries(botId, 'install_skill')
    const output = entry?.kind === 'tool' ? entry.output : undefined
    return z.object({ offer: z.string() }).parse(output).offer
  }

  it('installs only once the user says yes on the card, and the bot hears about it in its next turn', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [{ name: 'install_skill', input: { source: skillFolder('pdf') } }]),
        step('看一下卡片。'),
        step('装好了。'),
      ],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '装一下这个技能')
    expect(store.get().bots.chief.skills).toEqual([])
    harness.answerSkillOffer('chief', offerOf(store, 'chief'), ['pdf'])
    expect(store.history('chief').at(-1)).toMatchObject({ kind: 'skill-answer', names: ['pdf'] })
    await vi.waitFor(() => expect(model.doStreamCalls).toHaveLength(3))
    expect(store.get().bots.chief.skills).toMatchObject([{ name: 'pdf' }])
    expect(store.history('chief').map((entry) => entry.kind)).toContain('skill-answer')
    expect(JSON.stringify(model.doStreamCalls[2].prompt)).toContain('点了「装上」')
  })

  it('rejects a stale skill approval after ignoring the card and accepts it once after undo', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [{ name: 'install_skill', input: { source: skillFolder('pdf'), botId: 'secretary' } }]),
        step('看一下卡片。'),
        step('装好了。'),
      ],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '给秘书装这个技能')
    const offer = offerOf(store, 'chief')
    const [decision] = store.decisions('chief')
    const approve = () => harness.answerSkillOffer('chief', offer, ['pdf'])
    harness.ignoreAsk('chief', decision.seq, true)
    const before = store.history('chief')
    expect(approve).toThrow('这件事已经不等你决定了')
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(model.doStreamCalls).toHaveLength(2)
    expect(store.history('chief')).toEqual(before)
    expect(store.get().bots.secretary.skills).toEqual([])

    harness.ignoreAsk('chief', decision.seq, false)
    approve()
    expect(approve).toThrow('这件事已经不等你决定了')
    await vi.waitFor(() => expect(model.doStreamCalls).toHaveLength(3))
    expect(store.get().bots.secretary.skills).toMatchObject([{ name: 'pdf' }])
    expect(store.history('chief').filter((entry) => entry.kind === 'skill-answer')).toMatchObject([
      { offer, botId: 'secretary', names: ['pdf'] },
    ])
  })

  it('lets only the main bot install for another bot', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [{ name: 'install_skill', input: { source: skillFolder('pdf'), botId: 'chief' } }]),
        step('不行。'),
      ],
    })
    const { store, harness } = setup(model)
    await harness.send('secretary', '给 CEO 装个技能')
    const [entry] = store.toolEntries('secretary', 'install_skill')
    expect(JSON.stringify(entry?.kind === 'tool' ? entry.output : null)).toContain('只有')
  })

  it('refuses to install a skill on a bot removed from the sidebar', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [{ name: 'install_skill', input: { source: skillFolder('pdf'), botId: 'secretary' } }]),
        step('不行。'),
      ],
    })
    const { store, harness } = setup(model)
    store.syncRoster([{ id: 'chief', name: 'CEO' }])
    await harness.send('chief', '给秘书装个技能')
    const [entry] = store.toolEntries('chief', 'install_skill')
    expect(JSON.stringify(entry?.kind === 'tool' ? entry.output : null)).toContain('没有 id 为 secretary 的 Bot')
  })

  it("lists the team's skills to the main bot, and a bot only its own", async () => {
    const model = new MockLanguageModelV4({ doStream: [step('好。'), step('好。')] })
    const { store, harness } = setup(model)
    const skill = {
      name: 'notes',
      description: '整理发版说明',
      source: { kind: 'local' as const, root: '/x', path: '/x' },
      installedAt: 1,
      fileCount: 1,
      scripts: [],
      isUserInvoked: false,
    }
    store.updateBot('secretary', { skills: [skill] })
    await harness.send('chief', '你好')
    await harness.send('secretary', '你好')
    expect(systemOf(model, 0)).toContain('- secretary/notes（秘书 的）：整理发版说明')
    expect(systemOf(model, 1)).toContain('- notes：整理发版说明')
  })

  it('names the skills only the user calls on, without their descriptions', async () => {
    const model = new MockLanguageModelV4({ doStream: [step('好。')] })
    const { store, harness } = setup(model)
    const skill = (name: string, isUserInvoked: boolean) => ({
      name,
      description: `${name} 的说明`,
      source: { kind: 'local' as const, root: '/x', path: '/x' },
      installedAt: 1,
      fileCount: 1,
      scripts: [],
      isUserInvoked,
    })
    store.updateBot('secretary', {
      skills: [skill('grilling', false), skill('grill-me', true), skill('handoff', true)],
    })
    await harness.send('secretary', '你好')
    expect(systemOf(model, 0)).toContain('- grilling：grilling 的说明\n- 用户点名才用，不要自己挑：grill-me、handoff')
    expect(systemOf(model, 0)).not.toContain('grill-me 的说明')
  })
})

describe('collaboration', () => {
  const message = '以后发版后都由秘书关单并清理 worktree，同时更新双方流程'
  const own = { id: 'f2', steps: ['改标签，秘书负责关单和清理'], notes: [] }
  const proposal = {
    name: 'request_flow_change',
    input: { botId: 'secretary', flowName: '发版说明', request: '发版后关单并清理 worktree', own },
  }
  const draft = { id: 'f1', steps: [...RELEASE_FLOW.steps, '关单，确认合入后清理 worktree'], notes: RELEASE_FLOW.notes }
  function pair() {
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [proposal]), step('请确认。')],
      doGenerate: reviewResult(JSON.stringify(draft)),
    })
    const { store, harness } = setup(model)
    store.updateBot('secretary', { flows: [RELEASE_FLOW] })
    store.updateBot('chief', { flows: [{ ...RELEASE_FLOW, id: 'f2', name: '跟进问题', steps: ['自己关单'] }] })
    return { store, harness, model }
  }
  it('keeps both flows unchanged until the requester approves a verified transfer', async () => {
    const { store, harness } = pair()
    await harness.send('chief', message)
    const [card] = store.collaborations.list('chief')
    expect(card).toMatchObject({
      kind: 'flow-change',
      status: 'pending',
      sourceSeq: 1,
      to: 'secretary',
      after: { steps: draft.steps },
    })
    expect(store.get().bots.secretary.flows).toEqual([RELEASE_FLOW])
    expect(store.get().bots.chief.flows[0].steps).toEqual(['自己关单'])
    expect(
      events.some(
        (event) => event.kind === 'entry' && event.entry.kind === 'tool' && event.entry.name === proposal.name,
      ),
    ).toBe(false)
    expect(store.history('chief').at(-1)).toMatchObject({ kind: 'bot', text: expect.stringContaining('电脑') })
    expect(() => harness.answerCollaboration('secretary', card.id, true, 'pending')).toThrow()
    harness.answerCollaboration('chief', card.id, true, 'pending')
    expect(store.readBotFlows('secretary')[0].steps).toEqual(draft.steps)
    expect(store.readBotFlows('chief')[0].steps).toEqual(own.steps)
    expect(store.collaborations.list('secretary')[0].status).toBe('applied')
    expect(() => harness.answerCollaboration('chief', card.id, true, 'pending')).toThrow()
  })

  it('does not substitute a one-off task or a unilateral save for an explicit transfer', async () => {
    const task = { name: 'start_task', input: { botId: 'secretary', title: '交接', brief: '未发布就只回复状态' } }
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [task, { name: 'save_flow', input: { ...RELEASE_FLOW, steps: ['交给秘书'] } }]),
        step('已交接。'),
        step('已交接。'),
      ],
    })
    const { store, harness } = setup(model)
    withFlow(store)
    store.updateBot('secretary', { name: 'CCGUI 发版专员' })
    await harness.send(
      'chief',
      '流程也要更新一下，后续发版后由CCGUI发版专员关单。把关单和清理 Worktree 交给CCGUI专员去做。',
    )
    expect(store.tasksOf('secretary', 10)).toEqual([])
    expect(store.get().bots.chief.flows).toEqual([RELEASE_FLOW])
    expect(store.history('chief').some((entry) => entry.kind === 'bot' && entry.text === '已交接。')).toBe(false)
    expect(events.some((event) => event.kind === 'error')).toBe(true)
  })

  it('rejects a different recipient before sending any user text to its model', async () => {
    const { store, harness, model } = pair()
    store.syncRoster([
      { id: 'chief', name: 'CEO' },
      { id: 'secretary', name: '秘书' },
      { id: 'publisher', name: '发版助理' },
    ])
    await harness.send('chief', '以后每次发版由发版助理关单，更新双方流程')
    expect(model.doGenerateCalls).toHaveLength(0)
    expect(store.collaborations.list()).toEqual([])
  })

  it('rolls back the recipient when the sender changed its flow during approval', async () => {
    const { store, harness } = pair()
    await harness.send('chief', message)
    const [card] = store.collaborations.list()
    store.updateBot('chief', { flows: [{ ...store.get().bots.chief.flows[0], updatedAt: 2 }] })
    expect(() => harness.answerCollaboration('chief', card.id, true, 'pending')).toThrow()
    expect(store.readBotFlows('secretary')).toEqual([RELEASE_FLOW])
    expect(store.get().bots.secretary.flows).toEqual([RELEASE_FLOW])
    expect(store.collaborations.get(card.id)?.status).toBe('failed')
    expect(events.filter((event) => event.kind === 'flows')).toEqual([])
  })

  it('invalidates pending approvals when the user deletes the original request', async () => {
    const { store, harness } = pair()
    await harness.send('chief', message)
    const [card] = store.collaborations.list()
    harness.deleteMessages('chief', [card.sourceSeq])
    expect(() => harness.answerCollaboration('chief', card.id, true, 'pending')).toThrow()
    expect(store.collaborations.get(card.id)?.status).toBe('failed')
    expect(store.readBotFlows('secretary')).toEqual([RELEASE_FLOW])
  })

  const follow = {
    name: 'request_follow_up',
    input: {
      botId: 'secretary',
      title: '发版收尾',
      condition: { kind: 'github-release', repository: 'org/New-Bot', tag: 'v1.0.3' },
      request: '核对 #47',
    },
  }

  it('deduplicates repeated dispatches without losing different actions for the same release', async () => {
    const other = { ...follow, input: { ...follow.input, request: '核对 #48' } }
    const model = new MockLanguageModelV4({ doStream: [step(undefined, [follow, follow, other]), step('请确认')] })
    const { store, harness } = setup(model)
    await harness.send('chief', '等 org/New-Bot v1.0.3 发布后让秘书核对 #47、#48')
    expect(
      store.collaborations
        .list()
        .map((item) => item.request)
        .sort(),
    ).toEqual(['核对 #47', '核对 #48'])
    expect(store.collaborations.list().every((item) => item.status === 'pending')).toBe(true)
    expect(store.tasksOf('secretary', 10)).toEqual([])
  })

  it('preserves an approved future action on restart and lets only the initiator cancel it', async () => {
    const later = { ...follow, input: { ...follow.input, condition: { kind: 'time', at: Date.now() + 60_000 } } }
    const model = new MockLanguageModelV4({ doStream: [step(undefined, [later]), step('请确认')] })
    const { store, harness } = setup(model)
    await harness.send('chief', '一分钟后让秘书核对 #47')
    const [card] = store.collaborations.list()
    harness.answerCollaboration('chief', card.id, true, 'pending')
    store.close()
    const restored = setup(null)
    expect(restored.store.collaborations.get(card.id)?.status).toBe('waiting')
    expect(() => restored.harness.answerCollaboration('chief', card.id, false, 'pending')).toThrow()
    expect(() => restored.harness.answerCollaboration('secretary', card.id, false, 'waiting')).toThrow()
    restored.harness.answerCollaboration('chief', card.id, false, 'waiting')
    expect(restored.store.collaborations.get(card.id)?.status).toBe('cancelled')
  })

  it('keeps a returned task in review until the requester checks its actual result', async () => {
    const after = { ...follow, input: { ...follow.input, condition: { kind: 'task', taskId: 't1' } } }
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [after]), step('只查了状态，未处理。'), step('请核实。')],
    })
    const { store, harness } = setup(model)
    store.saveTask({
      id: 't1',
      botId: 'chief',
      requestedBy: 'chief',
      source: { kind: 'chat' },
      title: '核对版本',
      status: 'done',
      statusText: '',
      createdAt: 1,
    })
    await harness.send('chief', '等任务完成后让秘书核对 #47')
    const [card] = store.collaborations.list()
    harness.answerCollaboration('chief', card.id, true, 'pending')
    await vi.waitFor(() =>
      expect(store.collaborations.get(card.id)).toMatchObject({ status: 'review', result: '只查了状态，未处理。' }),
    )
    harness.deleteMessages('chief', [card.sourceSeq])
    expect(store.collaborations.get(card.id)).toMatchObject({ status: 'review', isSourceDeleted: true })
    expect(() => harness.answerCollaboration('chief', card.id, true, 'pending')).toThrow()
    harness.answerCollaboration('chief', card.id, false, 'review')
    expect(store.collaborations.get(card.id)?.status).toBe('failed')
    expect(store.tasksOf('secretary', 10)).toHaveLength(1)
  })

  it('requires both proposals when the user explicitly asks for both flows', async () => {
    const one = {
      name: proposal.name,
      input: { botId: 'secretary', flowName: '发版说明', request: proposal.input.request },
    }
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [one]), step('好了'), step('好了')],
      doGenerate: reviewResult(JSON.stringify(draft)),
    })
    const { store, harness } = setup(model)
    store.updateBot('secretary', { flows: [RELEASE_FLOW] })
    withFlow(store)
    await harness.send('chief', message)
    expect(store.collaborations.list()).toEqual([])
  })

  it('disallows substituting a routine, another version or a timer for the requested release', async () => {
    const routine = {
      name: 'create_routine',
      input: { name: '巡检', prompt: '查发版', cron: '0 * * * *', timezone: 'Asia/Shanghai' },
    }
    const later = { ...follow, input: { ...follow.input, condition: { kind: 'time', at: Date.now() + 60_000 } } }
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [routine, later, follow]), step('好了'), step('好了')],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '等 v1.0.4 正式发布后让秘书核对 #47')
    expect(store.get().bots.chief.routines).toEqual([])
    expect(store.collaborations.list()).toEqual([])
  })

  it('can request a flow and a specific follow-up across separate tool steps', async () => {
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [proposal]), step(undefined, [follow]), step('请确认')],
      doGenerate: reviewResult(JSON.stringify(draft)),
    })
    const { store, harness } = setup(model)
    store.updateBot('secretary', { flows: [RELEASE_FLOW] })
    store.updateBot('chief', { flows: [{ ...RELEASE_FLOW, id: 'f2', name: '跟进问题', steps: ['自己关单'] }] })
    await harness.send('chief', message + '。另等 org/New-Bot v1.0.3 正式发布后让秘书核对 #47。')
    expect(
      store.collaborations
        .list()
        .map((item) => item.kind)
        .sort(),
    ).toEqual(['flow-change', 'follow-up'])
    expect(store.collaborations.list().every((item) => item.status === 'pending')).toBe(true)
  })
})

describe('collaboration requests and clarifications', () => {
  const releaseRequest = '等 example/project 正式发布 v1.0.3 后，让发版助理核对 #47'
  const dispatch = { name: 'start_task', input: { botId: 'secretary', title: '核对工单', brief: '核对 #47' } }
  const askRepository = { name: 'ask_user', input: { question: '对应哪个仓库？', answers: ['org/repo', 'org/other'] } }
  const release = (repository: string, tag = 'v1.0.3') => ({
    name: 'request_follow_up',
    input: {
      botId: 'secretary',
      title: '核对工单',
      request: '核对 #47',
      condition: { kind: 'github-release', repository, tag },
    },
  })

  it('does not dispatch an immediate task for the Chinese README example', async () => {
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [dispatch]), step('请确认'), step('已核对'), step('已收到')],
    })
    const { store, harness } = setup(model)
    store.updateBot('secretary', { name: '发版助理' })
    await harness.send('chief', releaseRequest)
    await vi.waitFor(() => expect(store.unfinishedTasks()).toHaveLength(0))
    expect(store.tasksOf('secretary', 5)).toEqual([])
  })

  it.each([releaseRequest, '等 example/project 正式发布后，让发版助理核对 #47', '等任务完成后，让发版助理核对 #47'])(
    'rejects a timer in place of the requested condition in %s',
    async (request) => {
      const timer = {
        name: 'request_follow_up',
        input: {
          botId: 'secretary',
          title: '核对工单',
          request: '核对 #47',
          condition: { kind: 'time', at: Date.now() + 60_000 },
        },
      }
      const model = new MockLanguageModelV4({ doStream: [step(undefined, [timer]), step('请确认'), step('请确认')] })
      const { store, harness } = setup(model)
      store.updateBot('secretary', { name: '发版助理' })
      await harness.send('chief', request)
      expect(store.collaborations.list().some((item) => item.status === 'pending')).toBe(false)
    },
  )

  it('keeps the repository and collects the missing version before scheduling', async () => {
    const askVersion = { name: 'ask_user', input: { question: '等哪个版本？', answers: ['v1.0.3', 'v1.0.4'] } }
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [askVersion]), step(undefined, [release('example/project')]), step('请确认')],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '等 example/project 正式发布后，让秘书核对 #47')
    await harness.send('chief', 'v1.0.3')
    expect(store.collaborations.list()).toMatchObject([
      { sourceSeq: 1, status: 'pending', condition: { repository: 'example/project', tag: 'v1.0.3' } },
    ])
  })

  it('asks for the missing repository before proposing a release follow-up', async () => {
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [release('org/repo')]), step(undefined, [askRepository]), step('请确认')],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '等 v1.0.3 发布后让秘书核对 #47、#48')
    expect(store.collaborations.list()).toEqual([])
    expect(store.decisions('chief')).toHaveLength(1)
  })

  it('uses the project and tag in the condition instead of those in a separate check', async () => {
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [release('example/project')]), step('请确认'), step('请核对')],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '现在先检查 example/old v1.0.2，等 example/project 正式发布 v1.0.3 后让秘书核对 #47')
    expect(store.collaborations.list()).toMatchObject([{ condition: { repository: 'example/project', tag: 'v1.0.3' } }])
  })

  it('does not treat a task to edit release notes as a release condition', async () => {
    const follow = {
      name: 'request_follow_up',
      input: {
        botId: 'chief',
        title: '更新发布说明',
        request: '给 v1.0.3 发布说明加一项',
        condition: { kind: 'task', taskId: 't1' },
      },
    }
    const model = new MockLanguageModelV4({ doStream: [step(undefined, [follow]), step('请确认'), step('请核对')] })
    const { store, harness } = setup(model)
    store.saveTask({
      id: 't1',
      botId: 'chief',
      requestedBy: 'chief',
      source: { kind: 'chat' },
      title: '前置任务',
      status: 'done',
      statusText: '',
      createdAt: 1,
    })
    await harness.send('chief', '等前置任务完成后，帮我去给 v1.0.3 发布说明加一项')
    expect(store.collaborations.list()).toMatchObject([{ condition: { kind: 'task', taskId: 't1' } }])
  })

  it.each(['org/repo', 'org/repo，具体几点发布？'])(
    'keeps the release condition when the user answers a repository clarification with %s',
    async (answer) => {
      const model = new MockLanguageModelV4({
        doStream: [
          step(undefined, [askRepository]),
          step(undefined, [dispatch]),
          step('请确认'),
          step('已核对'),
          step('已收到'),
        ],
      })
      const { store, harness } = setup(model)
      await harness.send('chief', '等 v1.0.3 正式发布后让秘书核对 #47')
      const [question] = store.decisions('chief')
      await harness.send('chief', answer, [], question.seq)
      await vi.waitFor(() => expect(store.unfinishedTasks()).toHaveLength(0))
      expect(store.tasksOf('secretary', 5)).toEqual([])
    },
  )

  it.each([release('org/other'), release('org/repo', 'v1.0.2')])(
    'requires both the original tag and the repository selected on the next turn',
    async (wrong) => {
      const model = new MockLanguageModelV4({
        doStream: [step(undefined, [askRepository]), step(undefined, [wrong]), step('请核对'), step('请核对')],
      })
      const { store, harness } = setup(model)
      await harness.send('chief', '等 v1.0.3 正式发布后让秘书核对 #47')
      await harness.send('chief', 'org/repo')
      expect(store.collaborations.list()).toEqual([])
    },
  )

  it.each([1, 3])('invalidates the request if the user deletes source message %i', async (seq) => {
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [askRepository]), step(undefined, [release('org/repo')]), step('请确认')],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '等 v1.0.3 正式发布后让秘书核对 #47')
    await harness.send('chief', 'org/repo')
    const [item] = store.collaborations.list()
    expect(item).toMatchObject({ sourceSeq: 1, status: 'pending' })
    harness.deleteMessages('chief', [seq])
    expect(store.collaborations.get(item.id)?.status).toBe('failed')
  })

  it('does not treat a reply to a deleted request as a fresh authorization', async () => {
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [askRepository]), step(undefined, [release('org/repo')]), step('请确认')],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '等 v1.0.3 正式发布后让秘书核对 #47')
    harness.deleteMessages('chief', [1])
    await harness.send('chief', 'org/repo')
    expect(store.collaborations.list()).toEqual([])
  })

  it('keeps both flow changes mandatory after asking for the recipient', async () => {
    const ask = { name: 'ask_user', input: { question: '交给哪位 Bot？', answers: ['秘书', '暂不指定'] } }
    const change = {
      name: 'request_flow_change',
      input: { botId: 'secretary', flowName: RELEASE_FLOW.name, request: '每次发版核实订单' },
    }
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [ask]), step(undefined, [change]), step('请确认'), step('请确认')],
    })
    const { store, harness } = setup(model)
    store.updateBot('secretary', { flows: [RELEASE_FLOW] })
    await harness.send('chief', '以后每次发版都由另一位 Bot 核实订单，更新双方流程')
    expect(model.doStreamCalls).toHaveLength(1)
    await harness.send('chief', '秘书')
    expect(store.range('chief', 1)).toContainEqual(
      expect.objectContaining({ name: 'request_flow_change', output: { error: expect.stringContaining('own') } }),
    )
    expect(store.collaborations.list()).toEqual([])
    expect(model.doGenerateCalls).toHaveLength(0)
  })

  it('accepts cancellation of a clarification without allowing dispatch or a follow-up', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step(undefined, [askRepository]),
        step(undefined, [dispatch, release('org/repo')]),
        step('已取消。'),
        step('已取消。'),
      ],
    })
    const { store, harness } = setup(model)
    await harness.send('chief', '等 v1.0.3 正式发布后让秘书核对 #47')
    const [question] = store.decisions('chief')
    await harness.send('chief', '不用了，取消吧', [], question.seq)
    expect(store.preview('chief').reply).toBe('已取消。')
    expect(store.collaborations.list()).toEqual([])
    expect(store.tasksOf('secretary', 5)).toEqual([])
  })

  it('retains the requested recipient while clarifying a flow name', async () => {
    const ask = { name: 'ask_user', input: { question: '哪个流程？', answers: ['发版说明', '周报'] } }
    const change = {
      name: 'request_flow_change',
      input: { botId: 'secretary', flowName: RELEASE_FLOW.name, request: '列出所有修复内容后生成公告' },
    }
    const draft = { id: RELEASE_FLOW.id, steps: [...RELEASE_FLOW.steps, '生成公告'], notes: RELEASE_FLOW.notes }
    const model = new MockLanguageModelV4({
      doStream: [step(undefined, [ask]), step(undefined, [change]), step('请确认'), step('请确认')],
      doGenerate: reviewResult(JSON.stringify(draft)),
    })
    const { store, harness } = setup(model)
    store.updateBot('secretary', { flows: [RELEASE_FLOW] })
    await harness.send('chief', '更新秘书的流程，在列出所有修复内容后生成公告')
    const [question] = store.decisions('chief')
    await harness.send('chief', RELEASE_FLOW.name, [], question.seq)
    expect(store.collaborations.list()).toMatchObject([{ status: 'pending', to: 'secretary' }])
  })

  it.each([
    ['秘书', '发版秘书', '@发版秘书'],
    ['发版秘书', '发版秘书', '@发版秘书'],
    ['CC GUI', 'ＣＣＧＵＩ', 'ccgui'],
    ['CC GUI', 'ＣＣＧＵＩ', '@ＣＣＧＵＩ'],
  ])(
    'does not send the user message to %s when %s is present and the user wrote %s',
    async (otherName, name, mention) => {
      const change = {
        name: 'request_flow_change',
        input: { botId: 'secretary', flowName: RELEASE_FLOW.name, request: '每次发版后核对' },
      }
      const other = new MockLanguageModelV4({ modelId: 'kimi-k2', doGenerate: reviewResult('null') })
      const model = new MockLanguageModelV4({ doStream: [step(undefined, [change]), step('请核对'), step('请核对')] })
      const { store, harness } = setup(model, () => ({}), NO_MCP, choicesOf({ 'kimi-k2': other }))
      store.syncRoster([
        { id: 'chief', name: 'CEO' },
        { id: 'secretary', name: otherName },
        { id: 'publisher', name },
      ])
      store.updateBot('secretary', { flows: [RELEASE_FLOW], model: KIMI })
      store.updateBot('publisher', { flows: [RELEASE_FLOW] })
      await harness.send('chief', `以后每次发版由 ${mention} 负责核对，更新流程。`)
      expect(other.doGenerateCalls).toHaveLength(0)
    },
  )

  it('allows a normal summary when the release is in the past', async () => {
    const model = new MockLanguageModelV4({ doStream: [step('这是反馈摘要。'), step('这是反馈摘要。')] })
    const { store, harness } = setup(model)
    await harness.send('chief', '请总结昨天 v1.0.2 发布后收到的用户反馈')
    expect(store.preview('chief').reply).toBe('这是反馈摘要。')
  })
})
