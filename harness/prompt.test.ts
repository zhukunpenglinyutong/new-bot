import { expect, it } from 'vitest'
import { joinSections } from '../shared/debug'
import type { MiniApp } from '../shared/miniApp'
import type { SidebarState } from '../shared/sidebar'
import { CLI_TOOLS } from './cliTools'
import { systemSections, taskSystem, turnNote } from './prompt'
import type { BotBrain, HarnessState, Task } from './types'
import { dutyOf } from '../shared/duty'

const task = (patch: Partial<Task>): Task => ({
  id: 't1',
  botId: 'chief',
  requestedBy: 'chief',
  source: { kind: 'chat' },
  title: '调研',
  status: 'running',
  statusText: '',
  createdAt: 0,
  ...patch,
})
const chatSystem = (...args: Parameters<typeof systemSections>) => joinSections(systemSections(...args))
const MODELS = { main: 'deepseek-chat', chat: undefined, tasks: undefined, accounts: [{ id: 'kimi', name: 'Kimi' }] }
const KIMI = { accountId: 'kimi', model: 'kimi-k2' }
const CLAUDE = [{ id: 'claude', name: 'Claude Code', canSetEffort: true }]
const state: HarnessState = { userFacts: [], bots: {}, roster: [], pending: [], onboardedAt: null }
const bot: BotBrain = {
  id: 'chief',
  name: 'CEO',
  duty: dutyOf(''),
  memories: [],
  summary: '',
  summarizedUpTo: 0,
  routines: [],
  flows: [],
  miniApps: [],
  skills: [],
}

it('notes the time, the running tasks with their progress, then as many that ended as the limits say', () => {
  const now = new Date(10 * 60_000)
  const ended = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => task({ id: `t${id}`, title: id, status: 'done' }))
  const note = turnNote(
    [
      task({ id: 't1', createdAt: 7 * 60_000, statusText: '核对 star 数' }),
      task({ id: 't2', status: 'waiting' }),
      ...ended,
      task({ id: 't3', status: 'failed' }),
    ],
    5,
    now,
  )
  expect(note).toContain('现在是 1970/1/1 08:10:00（Asia/Shanghai）')
  expect(note).toContain(
    '## 进行中的任务\n\n- [t1] 调研（运行中 3 分钟，进度：核对 star 数）\n- [t2] 调研（排队中）\n\n## 最近结束的任务\n\n- [ta] a：完成（过程从 ta#1 开始）',
  )
  expect(note).toContain('- [te] e：完成')
  expect(note).not.toContain('[tf]')
})

it('shows chat and task models how to display local images in replies without reading them', () => {
  for (const system of [
    chatSystem(state, null, bot, [], [], MODELS, false),
    taskSystem(state, bot, [], [], [], undefined, undefined, false),
  ]) {
    expect(system).toContain('![海报](图片/海报%201.png)')
    expect(system).toContain('![海报](E:/图片/海报.png)')
    expect(system).toContain('无需读取')
  }
})

it('keeps the clock and the tasks out of the chat system prompt, which the API caches from its first word on', () => {
  const system = chatSystem(state, null, bot, [], [], MODELS, false)
  expect(system).not.toContain('现在是')
  expect(system).not.toContain('任务\n\n- [')
})

it('appends the custom prompt verbatim to chat and leaves task and routine instructions unchanged', () => {
  const customPrompt = '  比较方案时先给建议。\n\n再说明理由。  '
  const customized = { ...bot, customPrompt }
  const original = systemSections(state, null, bot, [], [], MODELS, false)
  expect(systemSections(state, null, customized, [], [], MODELS, false)).toEqual([
    ...original,
    { heading: '自定义提示词', text: customPrompt },
  ])
  const now = new Date()
  expect(taskSystem(state, customized, [], [], [], undefined, undefined, false, now)).toEqual(
    taskSystem(state, bot, [], [], [], undefined, undefined, false, now),
  )
})

it('puts the fixed rules first and what changes most often last: the user facts, its memories, the summary', () => {
  const sections = systemSections(state, null, { ...bot, summary: '摘要' }, ['playwright'], CLAUDE, MODELS, false)
  expect(sections.map((section) => section.heading)).toEqual([
    null,
    '工作方式',
    '你的职责',
    '团队里的其他 Bot',
    '你的流程',
    '你的技能',
    '你的小程序',
    '你的例行任务',
    'MCP 服务',
    '编程 Agent',
    '模型',
    '关于用户（所有 Bot 共享）',
    '你的记忆',
    '更早对话的摘要',
  ])
  const rules = sections.find((section) => section.heading === '工作方式')?.text
  expect(rules).not.toContain('主模型')
  expect(rules).not.toContain('playwright')
})

it('lists the other bots under their sidebar sections, empty ones too, and says which one is its own', () => {
  const brain = (id: string, name: string, purpose = '') => ({ ...bot, id, name, duty: dutyOf(purpose) })
  const team: HarnessState = {
    ...state,
    bots: { chief: bot, lead: brain('lead', '开源负责人', '管开源治理'), ops: brain('ops', '运维') },
    roster: ['chief', 'lead', 'ops'],
  }
  const sidebar: SidebarState = {
    bots: [],
    sections: [
      { id: 's1', name: '管理层', collapsed: false },
      { id: 's2', name: '产品部门', collapsed: false },
    ],
    placement: { chief: 's1', lead: 's1' },
    pinned: [],
    hidden: [],
    archived: [],
    unread: {},
    seenAt: {},
    ungroupedCollapsed: false,
    hiddenCollapsed: true,
    dismissed: [],
  }
  expect(chatSystem(team, sidebar, bot, [], [], MODELS, false)).toContain(
    '## 团队里的其他 Bot\n\n管理层（你在这一组）：\n- lead：开源负责人 —— 管开源治理\n\n产品部门：暂无\n\n其他：\n- ops：运维',
  )
})

it('names the flow a routine follows, and stops naming it once the flow is deleted', () => {
  const routine = { id: 'r1', name: '周报', prompt: '写周报', cron: '0 17 * * 5', timezone: 'Asia/Shanghai' }
  const flow = { id: 'f1', name: '周报汇总', when: '周五', steps: ['汇总'], notes: [], updatedAt: 1 }
  const withFlow = { ...bot, routines: [{ ...routine, isEnabled: true, flowId: 'f1' }], flows: [flow] }
  expect(chatSystem(state, null, withFlow, [], [], MODELS, false)).toContain(
    '- [r1] 周报：0 17 * * 5（Asia/Shanghai），按流程 [f1] 周报汇总',
  )
  expect(chatSystem(state, null, { ...withFlow, flows: [] }, [], [], MODELS, false)).toContain(
    '- [r1] 周报：0 17 * * 5（Asia/Shanghai）\n',
  )
})

it('marks a routine and a flow set to a model of their own', () => {
  const routine = { id: 'r1', name: '巡检', prompt: '看仓库', cron: '0 * * * *', timezone: 'Asia/Shanghai' }
  const flow = { id: 'f1', name: '发版说明', when: '发版前', steps: ['列 PR'], notes: [], updatedAt: 1, model: KIMI }
  const onKimi = { ...bot, routines: [{ ...routine, isEnabled: true, model: KIMI }], flows: [flow] }
  const system = chatSystem(state, null, onKimi, [], [], MODELS, false)
  expect(system).toContain('- [r1] 巡检：0 * * * *（Asia/Shanghai），用 kimi-k2\n')
  expect(system).toContain('[f1] 发版说明（什么时候用：发版前；用 kimi-k2 做）')
})

it('tells the bot the main model, the accounts it can switch to, and to switch only when the user asks', () => {
  const system = chatSystem(state, null, bot, [], [], MODELS, false)
  expect(system).toContain('主模型 deepseek-chat')
  expect(system).toContain('[kimi] Kimi')
  expect(system).toContain('用户在聊天里要求换模型时才换')
})

it('tells the main bot it can switch the models of the other bots', () => {
  expect(chatSystem(state, null, bot, [], [], MODELS, false)).toContain('别的 Bot 的模型也由你来换')
})

it('tells any other bot that only the main bot can switch the models of others', () => {
  const system = chatSystem(state, null, { ...bot, id: 'secretary' }, [], [], MODELS, false)
  expect(system).not.toContain('别的 Bot 的模型也由你来换')
})

it('tells the bot which model its chat runs on once the user had it switch', () => {
  const system = chatSystem(state, null, { ...bot, model: KIMI }, [], [], { ...MODELS, chat: KIMI }, false)
  expect(system).toContain('你聊天用 kimi-k2（用户指定的）')
})

it('tells the bot which model its tasks run on once the user had it switch them', () => {
  const system = chatSystem(state, null, { ...bot, taskModel: KIMI }, [], [], { ...MODELS, tasks: KIMI }, false)
  expect(system).toContain('你的后台任务默认用 kimi-k2（用户指定的')
})

it('leaves the task sections out of the note while the bot has no tasks', () => {
  expect(turnNote([], 5)).not.toContain('任务')
})

it('tells the chat which local MCP servers its tasks can operate, and says nothing of MCP without any', () => {
  expect(chatSystem(state, null, bot, ['playwright', 'figma'], [], MODELS, false)).toContain(
    'MCP 操作用户电脑上的这些软件：playwright、figma',
  )
  expect(chatSystem(state, null, bot, [], [], MODELS, false)).not.toContain('MCP')
})

it('tells the chat which coding agents its tasks can hand code work to, and says nothing of them without any', () => {
  expect(chatSystem(state, null, bot, [], CLAUDE, MODELS, false)).toContain('编程 Agent：Claude Code（claude）')
  expect(chatSystem(state, null, bot, [], [], MODELS, false)).not.toContain('编程 Agent')
})

it('tells a task to hand code work to a coding agent, on the model it was asked for, and to report the session it can continue', () => {
  const system = taskSystem(state, bot, [], CLAUDE, [], undefined, undefined, false)
  expect(system).toContain('交给 run_coding_agent（能用的：Claude Code（claude））')
  expect(system).toContain('结论里写上 sessionId')
  expect(system).toContain('run_command 也不让它们干活')
  expect(system).toContain('填在 model、effort 里')
  expect(taskSystem(state, bot, [], [], [], undefined, undefined, false)).not.toContain('run_coding_agent')
})

it('tells a task how to use the cli tools the user added, and nothing of them otherwise', () => {
  const ego = CLI_TOOLS.find((tool) => tool.id === 'ego-lite')?.rule ?? ''
  expect(ego).toContain('ego-browser skill')
  expect(taskSystem(state, bot, [], [], [ego], undefined, undefined, false)).toContain(ego)
  expect(taskSystem(state, bot, [], [], [], undefined, undefined, false)).not.toContain('ego-browser')
})

it('tells the chat its tasks can run commands, and that older memories saying otherwise are stale', () => {
  const system = chatSystem(state, null, bot, [], [], MODELS, false)
  expect(system).toContain('后台任务有：它能用 run_command 在用户电脑上执行 shell 命令')
  expect(system).toContain('记忆或摘要里和它冲突的旧说法')
})

it.each(['chief', 'secretary'])('tells %s which botId to pass for every task', (id) => {
  const system = chatSystem(state, null, { ...bot, id }, [], CLAUDE, MODELS, false)
  expect(system).toContain('每次调用 start_task 都必须填写 botId')
  expect(system).toContain(`自己执行时填「${id}」`)
  expect(system).toContain('派给其他 Bot 时填「团队里的其他 Bot」中对应的 id')
  expect(system).toContain('flowId，botId 填自己的 id')
  expect(system).toContain('miniAppId，botId 填自己的 id')
  expect(system).toContain('botId 填执行任务的 Bot 的 id')
})

it('tells the chat to start a task before saying it has, and never to promise work it started no task for', () => {
  const system = chatSystem(state, null, bot, [], [], MODELS, false)
  expect(system).toContain('先调用 start_task，拿到 taskId 后再用一句话告诉用户你开了任务')
  expect(system).toContain('没调用 start_task 就不要说')
})

it('tells a task it cannot hand work to another bot, and to say in its result who should do what', () => {
  expect(taskSystem(state, bot, [], [], [], undefined, undefined, false)).toContain('你不能再开任务、派活给别的 Bot')
})

it('tells the chat to pass on work a task result says another bot should do', () => {
  expect(chatSystem(state, null, bot, [], [], MODELS, false)).toContain(
    '结论里写了要别的 Bot 接着做的事，用 start_task 派给它',
  )
})

it('says why a recently ended task failed', () => {
  expect(turnNote([task({ status: 'failed', failureReason: '账户余额不足' })], 5)).toContain(
    '- [t1] 调研：失败：账户余额不足（过程从 t1#1 开始）',
  )
})

const revenue: MiniApp = {
  id: 'a1',
  name: '收入汇总',
  icon: 'chart',
  color: 'sky',
  versions: [
    { version: 1, change: '第一版', at: 0 },
    { version: 2, change: '加了月目标线', at: 1 },
  ],
  dataAt: null,
}

it("lists the bot's mini apps in its chat prompt with their version and last change", () => {
  const system = chatSystem(state, null, { ...bot, miniApps: [revenue] }, [], [], MODELS, false)
  expect(system).toContain('- [a1] 收入汇总 v2（最近一版：加了月目标线）')
})

it("tells a task the time after everything else in its prompt, so a bot's tasks share the rest", () => {
  const system = taskSystem(state, bot, [], [], [], undefined, undefined, false, new Date(10 * 60_000))
  expect(system.endsWith('现在是 1970/1/1 08:10:00（Asia/Shanghai）。')).toBe(true)
  expect(system.indexOf('现在是')).toBe(system.lastIndexOf('现在是'))
})

it('tells a task changing a mini app where its current page and data are', () => {
  const system = taskSystem(state, { ...bot, miniApps: [revenue] }, [], [], [], undefined, revenue, false)
  expect(system).toContain('## 这次要改的小程序\n\n- [a1] 收入汇总 v2：页面 apps/a1/v2.html，数据 apps/a1/data.json')
})

it("names in a task's line the coding agent session it ran in and its folder, so the chat can take it up", () => {
  const agent = { id: 'claude', name: 'Claude Code', model: null, sessionId: 's-42', dir: '/repo' }
  const note = turnNote([task({ status: 'done', agent }), task({ id: 't2', agent })], 5, new Date(30_000))
  expect(note).toContain('- [t1] 调研：完成（过程从 t1#1 开始；Claude Code 会话 s-42，目录 /repo）')
  expect(note).toContain('- [t2] 调研（运行中不到 1 分钟；Claude Code 会话 s-42，目录 /repo）')
})

it('tells the chat to take up the latest coding agent session for follow-up work, never while it still runs', () => {
  const system = chatSystem(state, null, bot, [], CLAUDE, MODELS, false)
  expect(system).toContain('默认接着最近那个任务的编程 Agent 会话')
  expect(system).toContain('那个任务还在跑，就不要再开任务接同一个会话')
})

it('tells the chat how to report on its OKR only while OKR mode is on', () => {
  expect(chatSystem(state, null, bot, [], [], MODELS, true)).toContain('report_progress')
  expect(chatSystem(state, null, bot, [], [], MODELS, false)).not.toContain('report_progress')
})

it('shows both chat and task bots how to link a file by its library path', () => {
  const example = '[周报 #1.md](报告/周报%20%231.md)'
  expect(chatSystem(state, null, bot, [], [], MODELS, false)).toContain(example)
  expect(taskSystem(state, bot, [], [], [], undefined, undefined, false)).toContain(example)
})

it('asks for a summary with a link to existing report details unless the user requested the full data', () => {
  const chat = chatSystem(state, null, bot, [], [], MODELS, false)
  expect(chat).toContain('先说结论')
  expect(chat).toContain('用户要求完整明细')
  expect(chat).toContain('单独一段')
  expect(chat).toContain('##')
  expect(taskSystem(state, bot, [], [], [], undefined, undefined, false)).toContain('明细')
})
