import { expect, it } from 'vitest'
import { MAIN_BOT, secretary } from '../../shared/bot'
import { chatMessages } from './chatMessages'

const stamp = (seq: number, at = Date.now()) => ({ seq, at })
const now = Date.parse('2026-11-18T12:00:00+08:00')
const minutesAgo = (minutes: number) => now - minutes * 60_000

it('inserts time dividers after 20 minutes of silence and labels delegated requests and routine runs', () => {
  const messages = chatMessages(
    {
      entries: [
        { ...stamp(1, minutesAgo(60)), kind: 'user', text: 'a' },
        { ...stamp(2, minutesAgo(59)), kind: 'bot', text: 'b' },
        { ...stamp(3, minutesAgo(59)), kind: 'tool', name: 'remember', input: {}, output: {} },
        { ...stamp(4, minutesAgo(10)), kind: 'from-bot', from: 'chief', text: 'c' },
        { ...stamp(5, minutesAgo(9)), kind: 'routine', name: '日报', text: '写日报' },
      ],
      isStreaming: false,
      queued: [],
    },
    MAIN_BOT,
    [MAIN_BOT],
    now,
  )
  expect(messages).toEqual([
    { kind: 'note', text: '今天 11:00' },
    { kind: 'user', text: 'a', seq: 1, at: minutesAgo(60) },
    { kind: 'bot', text: 'b', seq: 2, at: minutesAgo(59) },
    { kind: 'note', text: '今天 11:50' },
    { kind: 'from-bot', from: 'CEO', text: 'c' },
    { kind: 'note', text: '例行任务「日报」开始运行' },
  ])
})

it('shows a delegation the bot took from the routing card as a one-line note where it started running it', () => {
  const messages = chatMessages(
    {
      entries: [
        {
          ...stamp(1, now),
          kind: 'delegation-run',
          delegationId: 'd1',
          taskId: 't1',
          fromUserName: '张三',
          title: '出周报',
        },
        { ...stamp(2, now), kind: 'task-result', taskId: 't1', title: '出周报', status: 'done', text: '写好了' },
      ],
      isStreaming: false,
      queued: [],
    },
    MAIN_BOT,
    [MAIN_BOT],
    now,
  )
  expect(messages).toEqual([
    { kind: 'note', text: '今天 12:00' },
    { kind: 'note', text: '接了平台同事「张三」的委派「出周报」，开始执行' },
    {
      isRoutine: undefined,
      kind: 'task-result',
      model: undefined,
      result: '写好了',
      resultSeq: undefined,
      taskId: 't1',
      text: '出周报 · 已完成',
      time: '今天 12:00',
    },
  ])
})

it('shows a task result as a one-line note, before the reply that reports it', () => {
  const entries = [
    {
      ...stamp(1, now),
      kind: 'task-result' as const,
      taskId: 't1',
      title: '日报',
      status: 'done' as const,
      text: '三件事',
    },
    {
      ...stamp(2, now),
      kind: 'task-result' as const,
      taskId: 't2',
      title: '周报',
      status: 'failed' as const,
      text: '断网',
    },
    { ...stamp(3, now), kind: 'bot' as const, text: '日报写好了' },
  ]
  expect(chatMessages({ entries, isStreaming: false, queued: [] }, MAIN_BOT, [MAIN_BOT], now)).toEqual([
    { kind: 'task-result', taskId: 't1', text: '日报 · 已完成', result: '三件事', time: '今天 12:00' },
    { kind: 'task-result', taskId: 't2', text: '周报 · 失败', result: '断网', time: '今天 12:00' },
    { kind: 'bot', text: '日报写好了', seq: 3, at: now },
  ])
})

it('opens a marked preview by chat seq even without the model hint and leaves ordinary history references alone', () => {
  const result = { kind: 'task-result', title: '日报', status: 'done' } as const
  const entries = [
    { ...result, ...stamp(5, now), taskId: 't1', text: '开头…', isClipped: true as const },
    { ...result, ...stamp(6, now), taskId: 't2', text: '原文…见 read_history t2#5。' },
  ]
  const messages = chatMessages({ entries, isStreaming: false, queued: [] }, MAIN_BOT, [MAIN_BOT], now)
  expect(messages[0]).toMatchObject({ resultSeq: 5, result: '开头…' })
  expect(messages[1]).toEqual({
    kind: 'task-result',
    taskId: 't2',
    text: '日报 · 已完成',
    result: entries[1].text,
    time: '今天 12:00',
  })
})

it('shows each task the bot started as a card where it started it, of the bot it went to, and none for a start that failed', () => {
  const startTask = (seq: number, input: object, output: object) => ({
    ...stamp(seq, now),
    kind: 'tool' as const,
    name: 'start_task',
    input,
    output,
  })
  const entries = [
    startTask(1, { title: '日报', brief: '写日报' }, { taskId: 't1', status: 'running' }),
    startTask(2, { title: '调研', brief: '查仓库', botId: 'secretary' }, { taskId: 't2', status: 'waiting' }),
    startTask(3, { title: '周报', brief: '写周报', botId: 'nobody' }, { error: '没有 id 为 nobody 的 Bot' }),
    { ...stamp(4, now), kind: 'bot' as const, text: '开了两个任务' },
  ]
  const bots = [MAIN_BOT, secretary()]
  expect(chatMessages({ entries, isStreaming: false, queued: [] }, MAIN_BOT, bots, now).slice(1)).toEqual([
    { kind: 'task', botId: MAIN_BOT.id, taskId: 't1', title: '日报', text: '开了任务「日报」' },
    { kind: 'task', botId: 'secretary', taskId: 't2', title: '调研', text: '开了任务「调研」，交给 秘书Bot' },
    { kind: 'bot', text: '开了两个任务', seq: 4, at: now },
  ])
})

it('shows the task for a stop or amendment only when the user must confirm it', () => {
  const tool = { kind: 'tool' } as const
  const task = { taskId: 't2', title: '查日程', botId: 'secretary' }
  const output = { ...task, confirm: true }
  const amendment = { text: '改查后天', revision: 1 }
  const entries = [
    { ...stamp(1, now), ...tool, name: 'stop_task', output },
    { ...stamp(2, now), ...tool, name: 'amend_task', output: { ...output, ...amendment } },
    { ...stamp(3, now), ...tool, name: 'stop_task', output: { ...output, confirm: false } },
    { ...stamp(4, now), ...tool, name: 'amend_task', output },
  ]
  const messages = chatMessages({ entries, isStreaming: false, queued: [] }, MAIN_BOT, [MAIN_BOT, secretary()], now)
  expect(messages.slice(1)).toEqual([
    { ...task, kind: 'task', text: task.title, confirmation: { kind: 'stop' } },
    { ...task, kind: 'task', text: task.title, confirmation: { kind: 'amend', ...amendment } },
  ])
})

it('keeps the task model in the details and a fallback warning in the visible label', () => {
  const result = { ...stamp(1, now), kind: 'task-result' as const, taskId: 't1', status: 'done' as const, text: '' }
  const entries = [
    { ...result, title: '日报', model: 'kimi-k2' },
    { ...result, seq: 2, title: '巡检', model: 'deepseek-flash', fallbackFrom: 'kimi-k2' },
  ]
  expect(chatMessages({ entries, isStreaming: false, queued: [] }, MAIN_BOT, [MAIN_BOT], now)).toEqual([
    { kind: 'task-result', taskId: 't1', text: '日报 · 已完成', result: '', time: '今天 12:00', model: 'kimi-k2' },
    {
      kind: 'task-result',
      taskId: 't1',
      text: '巡检 · 已完成 · kimi-k2 连不上，用了主模型',
      result: '',
      time: '今天 12:00',
      model: 'deepseek-flash',
    },
  ])
})

it('keeps on a reply the model the main model stood in for', () => {
  const entries = [
    { ...stamp(1, now), kind: 'bot' as const, text: '在', model: 'deepseek-flash', fallbackFrom: 'qwen3' },
  ]
  expect(chatMessages({ entries, isStreaming: false, queued: [] }, MAIN_BOT, [MAIN_BOT], now).at(-1)).toMatchObject({
    model: 'deepseek-flash',
    fallbackFrom: 'qwen3',
  })
})

it('greets in an empty conversation, then appends the streamed reply and the last error', () => {
  expect(
    chatMessages({ entries: [], isStreaming: true, queued: [], error: '余额不足' }, MAIN_BOT, [MAIN_BOT], now),
  ).toEqual([
    { kind: 'bot', text: '你好，我是CEO。告诉我你希望我负责什么，需要执行时我会先向你确认。' },
    { kind: 'streaming' },
    { kind: 'note', text: '出错了：余额不足' },
  ])
})

it('puts queued messages after the streamed reply, with a note that they are read when this turn ends', () => {
  const entries = [{ ...stamp(1, now), kind: 'user' as const, text: 'A' }]
  expect(chatMessages({ entries, isStreaming: true, queued: ['B', 'C'] }, MAIN_BOT, [MAIN_BOT], now)).toEqual([
    { kind: 'note', text: '今天 12:00' },
    { kind: 'user', text: 'A', seq: 1, at: now },
    { kind: 'streaming' },
    { kind: 'queued', text: 'B' },
    { kind: 'queued', text: 'C' },
    { kind: 'note', text: 'CEO 正忙，这一轮做完后一起看' },
  ])
})

it('offers the suggestions of the last message until anything follows it', () => {
  const greeting = { ...stamp(1, minutesAgo(1)), kind: 'bot' as const, text: '你好', suggestions: ['试试这个'] }
  const thread = { entries: [greeting], isStreaming: false, queued: [] }
  expect(chatMessages(thread, MAIN_BOT, [MAIN_BOT], now).at(-1)).toEqual({
    kind: 'bot',
    text: '你好',
    seq: 1,
    at: minutesAgo(1),
    suggestions: ['试试这个'],
  })
  const answered = chatMessages(
    { ...thread, entries: [greeting, { ...stamp(2, minutesAgo(1)), kind: 'user', text: '好' }] },
    MAIN_BOT,
    [MAIN_BOT],
    now,
  )
  expect(answered.find((message) => message.kind === 'bot')).toEqual({
    kind: 'bot',
    text: '你好',
    seq: 1,
    at: minutesAgo(1),
  })
})

it('carries what a user message quotes, and which model and API call wrote a reply', () => {
  const entries = [
    { ...stamp(1, now), kind: 'bot' as const, text: '三件事', model: 'deepseek-flash', requestId: 'chatcmpl-1' },
    { ...stamp(2, now), kind: 'user' as const, text: '第二件呢', quote: { seq: 1, text: '三件事' } },
  ]
  expect(chatMessages({ entries, isStreaming: false, queued: [] }, MAIN_BOT, [MAIN_BOT], now).slice(1)).toEqual([
    { kind: 'bot', text: '三件事', seq: 1, at: now, model: 'deepseek-flash', requestId: 'chatcmpl-1' },
    { kind: 'user', text: '第二件呢', seq: 2, at: now, quote: { seq: 1, text: '三件事' } },
  ])
})

it('shows each duty card once, as waiting, answered or replaced by a newer card for the same bot', () => {
  const offer = (id: string, botId = 'writer') => ({
    offer: id,
    botId,
    baseVersion: 0,
    plan: { purpose: '', responsibilities: [], outOfScope: [] },
    changes: [],
    isReviewOn: false,
  })
  const card = (seq: number, id: string, botId?: string) => ({
    ...stamp(seq, now),
    kind: 'tool' as const,
    name: 'propose_duty',
    input: {},
    output: { ...offer(id, botId), note: '' },
  })
  const entries = [
    card(1, 'd1'),
    card(2, 'd2'),
    card(3, 'd3', 'chief'),
    { ...stamp(4, now), kind: 'duty-answer' as const, offer: 'd2', botId: 'writer', isAccepted: true },
  ]
  const duty = (id: string, botId?: string) => ({ kind: 'duty', offer: offer(id, botId) })
  expect(chatMessages({ entries, isStreaming: false, queued: [] }, MAIN_BOT, [MAIN_BOT], now).slice(1)).toEqual([
    { kind: 'ask', seq: 1, ask: duty('d1'), outcome: { text: '这张已经被新的一张替代了', isYes: false } },
    { kind: 'ask', seq: 2, ask: duty('d2'), outcome: { text: '职责定下来了 · 第 1 版', isYes: true } },
    { kind: 'ask', seq: 3, ask: duty('d3', 'chief'), outcome: null },
  ])
})

it('keeps a question open on unrelated messages and shows a direct answer or dismissal', () => {
  const question = {
    ...stamp(1, now),
    kind: 'tool' as const,
    name: 'ask_user',
    input: {},
    output: { question: '现在补一次吗？', answers: ['补', '不补'], note: '' },
  }
  const ask = { kind: 'question', question: { question: '现在补一次吗？', answers: ['补', '不补'] } }
  const messagesOf = (entries: Parameters<typeof chatMessages>[0]['entries']) =>
    chatMessages({ entries, isStreaming: false, queued: [] }, MAIN_BOT, [MAIN_BOT], now).filter(
      (message) => message.kind === 'ask',
    )
  expect(messagesOf([question])).toEqual([{ kind: 'ask', seq: 1, ask, outcome: null }])
  const picked = { ...stamp(2, now), kind: 'user' as const, text: '补', quote: { seq: 1, text: '现在补一次吗？' } }
  expect(messagesOf([question, picked])).toEqual([
    { kind: 'ask', seq: 1, ask, outcome: { text: '你选了「补」', isYes: true } },
  ])
  expect(messagesOf([question, { ...picked, text: '先等等' }])).toEqual([
    { kind: 'ask', seq: 1, ask, outcome: { text: '你没选，直接回了', isYes: true } },
  ])
  const typed = { ...stamp(2, now), kind: 'user' as const, text: '明天几点开会？' }
  expect(messagesOf([question, typed])).toEqual([{ kind: 'ask', seq: 1, ask, outcome: null }])
  const ignored = { ...stamp(2, now), kind: 'ask-ignored' as const, ask: 1 }
  expect(messagesOf([question, ignored])).toEqual([
    { kind: 'ask', seq: 1, ask, outcome: { text: '你忽略了这件', isYes: false } },
  ])
  const shown = (entries: Parameters<typeof chatMessages>[0]['entries']) =>
    chatMessages({ entries, isStreaming: false, queued: [] }, MAIN_BOT, [MAIN_BOT], now)
  expect(shown([question, ignored])).toHaveLength(shown([question]).length)
})
