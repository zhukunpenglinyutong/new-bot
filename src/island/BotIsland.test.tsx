import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { MAIN_BOT } from '../../shared/bot'
import type { Entry } from '../../shared/bridge'
import type { ContextView, Trace } from '../../shared/debug'
import { type Navigation, NavigationContext } from '../NavigationContext'
import type { Decision } from '../../shared/decisions'
import type { Decisions } from '../useDecisions'
import { BotIsland } from './BotIsland'

afterEach(cleanup)

const context: ContextView = {
  model: 'deepseek-chat',
  windowTokens: 1_000_000,
  sections: [
    { heading: null, text: '你是「CEO」。' },
    { heading: '你的记忆', text: '- [m1] 周报周五交' },
  ],
  transcript: {
    from: 1,
    to: 2,
    messages: [
      { role: 'user', text: '上周的结论呢' },
      { role: 'assistant', text: '在周报里。' },
    ],
    counts: {
      user: 1,
      bot: 1,
      'from-bot': 0,
      routine: 0,
      'task-result': 0,
      'skill-answer': 0,
      'file-edit': 0,
      'duty-answer': 0,
      'ask-ignored': 0,
      tool: 0,
    },
  },
  tools: {
    definitions: [
      { name: 'remember', description: '记住一条长期有用的信息。' },
      { name: 'start_task', description: '开一个后台任务。' },
    ],
    chars: 3000,
  },
  keepRecent: 40,
  compactAbove: 80,
  tokensPerChar: 0.5,
  measured: null,
}

const turn: Trace = {
  id: MAIN_BOT.id,
  title: '聊天',
  startedAt: 1000,
  endedAt: null,
  maxSteps: 12,
  inputs: ['用户：上周的结论呢'],
  compaction: { pending: 2, threshold: 80, folded: 0 },
  steps: [
    {
      startedAt: 1000,
      endedAt: 2800,
      calls: [
        { id: 'c1', name: 'search_history', input: '{"query":"结论"}', output: '[]', outputChars: 2, isError: false },
      ],
      text: '',
      usage: { input: 2100, cached: 1800, output: 30 },
    },
    { startedAt: 2900, endedAt: null, calls: [], text: '', usage: null },
  ],
  finishReason: null,
  error: null,
  usage: null,
}

const remembered: Entry = {
  seq: 2,
  at: Date.now(),
  kind: 'tool',
  name: 'remember',
  input: { text: '周报周五交', scope: 'bot' },
  output: { saved: 'm1' },
}

const NOTHING_WAITS: Decisions = {
  pending: [],
  shown: undefined,
  ignored: undefined,
  show: vi.fn(),
  answer: vi.fn(() => true),
  ignore: vi.fn(),
  undoIgnore: vi.fn(),
}

function islandOf(props: Partial<ComponentProps<typeof BotIsland>> = {}) {
  return (
    <BotIsland
      bot={MAIN_BOT}
      bots={[MAIN_BOT]}
      entries={[remembered]}
      tasks={[]}
      processes={{}}
      flows={[]}
      isBusy={false}
      isDebug
      context={context}
      traces={[]}
      notice={undefined}
      onDismissNotice={vi.fn()}
      onDebugChange={vi.fn()}
      decisions={NOTHING_WAITS}
      {...props}
    />
  )
}

function island(props: Partial<ComponentProps<typeof BotIsland>> = {}, navigation: Partial<Navigation> = {}) {
  const value = {
    openBot: vi.fn(),
    openMessage: vi.fn(),
    openFlow: vi.fn(),
    openFlows: vi.fn(),
    openDuty: vi.fn(),
    openSkill: vi.fn(),
    openSkillFiles: vi.fn(),
    openMiniApp: vi.fn(),
    openTask: vi.fn(),
    ...navigation,
  }
  return render(islandOf(props), {
    wrapper: ({ children }) => <NavigationContext value={value}>{children}</NavigationContext>,
  })
}

it('shows how much context the chat sends, in debug mode only', () => {
  const { rerender } = island()
  expect(screen.getByRole('button', { name: /上下文\s*1\.5k/ })).toBeInTheDocument()
  rerender(
    <BotIsland
      bot={MAIN_BOT}
      bots={[MAIN_BOT]}
      entries={[]}
      tasks={[]}
      processes={{}}
      flows={[]}
      isBusy={false}
      isDebug={false}
      context={context}
      traces={[]}
      notice={undefined}
      onDismissNotice={vi.fn()}
      onDebugChange={vi.fn()}
      decisions={NOTHING_WAITS}
    />,
  )
  expect(screen.queryByText('上下文')).not.toBeInTheDocument()
})

it('opens on the context, and down to the text of each section of the system prompt', async () => {
  const user = userEvent.setup()
  island()
  await user.click(screen.getByRole('button', { name: /CEO/ }))
  expect(screen.getByRole('tab', { name: '上下文' })).toHaveAttribute('aria-selected', 'true')
  await user.click(screen.getByRole('button', { name: /^系统提示词/ }))
  await user.click(screen.getByRole('button', { name: /你的记忆/ }))
  expect(screen.getByText('- [m1] 周报周五交')).toBeInTheDocument()
})

it('shows the transcript as the model reads it when asked', async () => {
  const user = userEvent.setup()
  island()
  await user.click(screen.getByRole('button', { name: /CEO/ }))
  await user.click(screen.getByRole('button', { name: /^对话记录/ }))
  expect(screen.queryByText('在周报里。')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '展开原文（2 条）' }))
  expect(screen.getByText('上周的结论呢')).toBeInTheDocument()
  expect(screen.getByText('在周报里。')).toBeInTheDocument()
})

it('explains what a tool does when its name is clicked', async () => {
  const user = userEvent.setup()
  island()
  await user.click(screen.getByRole('button', { name: /CEO/ }))
  await user.click(screen.getByRole('button', { name: /^工具定义/ }))
  await user.click(screen.getByRole('button', { name: 'remember' }))
  expect(screen.getByText('记住一条长期有用的信息。')).toBeInTheDocument()
})

it('counts the steps of a running turn and opens on them', async () => {
  const user = userEvent.setup()
  island({ isBusy: true, traces: [turn] })
  await user.click(screen.getByRole('button', { name: /步 2\/12/ }))
  expect(screen.getByRole('tab', { name: '本轮' })).toHaveAttribute('aria-selected', 'true')
  await user.click(screen.getByRole('button', { name: /步 1 · 调用 search_history/ }))
  expect(screen.getByText('{"query":"结论"}', { selector: 'pre' })).toBeInTheDocument()
  expect(screen.getByText('进行中')).toBeInTheDocument()
})

it('opens on the context again once the turn it was opened on is over', async () => {
  const user = userEvent.setup()
  const { rerender } = island({ isBusy: true, traces: [turn] })
  await user.click(screen.getByRole('button', { name: /步 2\/12/ }))
  await user.keyboard('{Escape}')
  rerender(
    <BotIsland
      bot={MAIN_BOT}
      bots={[MAIN_BOT]}
      entries={[remembered]}
      tasks={[]}
      processes={{}}
      flows={[]}
      isBusy={false}
      isDebug
      context={context}
      traces={[{ ...turn, endedAt: 9000 }]}
      notice={undefined}
      onDismissNotice={vi.fn()}
      onDebugChange={vi.fn()}
      decisions={NOTHING_WAITS}
    />,
  )
  await user.click(await screen.findByRole('button', { name: /CEO/ }))
  expect(screen.getByRole('tab', { name: '上下文' })).toHaveAttribute('aria-selected', 'true')
})

it('lists what the chat changed, with the record it came from', async () => {
  const user = userEvent.setup()
  island()
  await user.click(screen.getByRole('button', { name: /CEO/ }))
  await user.click(screen.getByRole('tab', { name: '变更' }))
  expect(screen.getByText('[m1] 周报周五交')).toBeInTheDocument()
  expect(screen.getByText('remember · chief#2')).toBeInTheDocument()
})

it('jumps from a turn cut off by its step limit to that turn', async () => {
  const user = userEvent.setup()
  const onDismissNotice = vi.fn()
  island({
    traces: [{ ...turn, endedAt: 9000, finishReason: 'tool-calls' }],
    notice: { kind: 'out-of-steps', id: 7, maxSteps: 12 },
    onDismissNotice,
  })
  await user.click(screen.getByRole('button', { name: '看本轮' }))
  expect(onDismissNotice).toHaveBeenCalledWith(7)
  expect(screen.getByRole('tab', { name: '本轮' })).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByText(/步数用完/)).toBeInTheDocument()
})

it('keeps the context in sight while background tasks run, names the one it runs and opens it from beside it', async () => {
  const user = userEvent.setup()
  const openTask = vi.fn()
  const task = {
    id: 't1',
    title: '整理竞品',
    status: 'running' as const,
    statusText: '读网页',
    createdAt: Date.now(),
    endedAt: null,
    requestedBy: null,
    isRoutine: false,
  }
  const writer = { ...MAIN_BOT, id: 'writer', name: '写手' }
  island({ bot: writer, bots: [MAIN_BOT, writer], tasks: [task] }, { openTask })
  expect(screen.getByRole('button', { name: /上下文\s*1\.5k/ })).toBeInTheDocument()
  const line = screen.getByRole('button', { name: /^整理竞品\s*0:0\d$/ })
  expect(line.querySelector('[data-avatar-of]')).toHaveAttribute('data-avatar-of', writer.id)
  await user.click(line)
  expect(openTask).toHaveBeenCalledWith({ botId: writer.id, taskId: 't1' })
})

it('opens a learned flow in the chat of the bot that learned it, whichever chat is open', async () => {
  const openBot = vi.fn()
  const openFlow = vi.fn()
  const notice = {
    kind: 'learned' as const,
    id: 1,
    botId: 'secretary',
    flowId: 'f1',
    name: '周报汇总',
    isNew: true,
    points: 5,
  }
  island({ isDebug: false, notice }, { openBot, openFlow })
  await userEvent.click(screen.getByRole('button', { name: /学会了新流程\s*周报汇总\s*\+5 经验/ }))
  expect(openBot).toHaveBeenCalledWith('secretary')
  expect(openFlow).toHaveBeenCalledWith('secretary', 'f1')
})

const asking = (seq: number): Decision => ({
  seq,
  at: 0,
  ask: { kind: 'question', question: { question: `第 ${seq} 件要不要做？`, answers: ['做', '不做'] } },
})

it('says after the bot how many asks wait, and opens the one picked from their list', async () => {
  const user = userEvent.setup()
  const show = vi.fn()
  island({ isDebug: false, decisions: { ...NOTHING_WAITS, pending: [asking(4), asking(9)], show } })
  await user.click(screen.getByRole('button', { name: '2 件等你决定' }))
  await user.click(screen.getByRole('button', { name: /第 9 件要不要做？\s*等你决策/ }))
  expect(show).toHaveBeenCalledWith(9)
})

it('opens the one ask waiting straight from the island', async () => {
  const user = userEvent.setup()
  const show = vi.fn()
  island({ isDebug: false, decisions: { ...NOTHING_WAITS, pending: [asking(4)], show } })
  await user.click(screen.getByRole('button', { name: '第 4 件要不要做？' }))
  expect(show).toHaveBeenCalledWith(4)
})

it('gives the line to what waits on the user, folds the task beside it and lists both once opened', async () => {
  const user = userEvent.setup()
  const openTask = vi.fn()
  const task = {
    id: 't1',
    title: '整理竞品',
    status: 'running' as const,
    statusText: '读网页',
    createdAt: Date.now(),
    endedAt: null,
    requestedBy: null,
    isRoutine: false,
  }
  island({ isDebug: false, tasks: [task], decisions: { ...NOTHING_WAITS, pending: [asking(4)] } }, { openTask })
  expect(screen.queryByText('CEO')).not.toBeInTheDocument()
  expect(screen.queryByText('整理竞品')).not.toBeInTheDocument()
  const folded = screen.getByRole('button', { name: /^第 4 件要不要做？/ })
  expect(folded.querySelector('[data-avatar-of]')).toHaveAttribute('data-avatar-of', MAIN_BOT.id)
  await user.click(folded)
  expect(screen.getByText('2 件事')).toBeInTheDocument()
  const expanded = screen.getByRole('button', { name: /^整理竞品/ })
  expect(expanded.querySelector('[data-avatar-of]')).toHaveAttribute('data-avatar-of', MAIN_BOT.id)
  await user.click(expanded)
  expect(openTask).toHaveBeenCalledWith({ botId: MAIN_BOT.id, taskId: 't1' })
})

it('pages through the asks waiting with its arrows and the arrow keys', async () => {
  const user = userEvent.setup()
  const show = vi.fn()
  const pending = [asking(4), asking(9)]
  island({ isDebug: false, decisions: { ...NOTHING_WAITS, pending, shown: pending[0], show } })
  expect(screen.getByText('第 4 件要不要做？')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '上一件' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: '下一件' }))
  await user.keyboard('{ArrowRight}')
  expect(show.mock.calls).toEqual([[9], [9]])
})

it('opens on a new ask of its own chat, and lets one of another chat go unseen', async () => {
  const onDismissNotice = vi.fn()
  const decisions = { ...NOTHING_WAITS, pending: [asking(4)] }
  const { rerender } = island({ isDebug: false, decisions, notice: { kind: 'ask', id: 7, botId: MAIN_BOT.id, seq: 4 } })
  expect(screen.getByRole('button', { name: '忽略' })).toBeInTheDocument()
  rerender(
    <BotIsland
      bot={MAIN_BOT}
      bots={[MAIN_BOT]}
      entries={[]}
      tasks={[]}
      processes={{}}
      flows={[]}
      isBusy={false}
      isDebug={false}
      context={context}
      traces={[]}
      notice={{ kind: 'ask', id: 8, botId: 'writer', seq: 4 }}
      onDismissNotice={onDismissNotice}
      onDebugChange={vi.fn()}
      decisions={decisions}
    />,
  )
  await waitFor(() => expect(screen.queryByRole('button', { name: '忽略' })).not.toBeInTheDocument())
  await waitFor(() => expect(onDismissNotice).toHaveBeenCalledWith(8))
})

it('distinguishes a task that is stopping from a queued one', () => {
  const tasks = [runningTask('t1', '整理竞品'), { ...runningTask('t2', '写周报'), isStopRequested: true as const }]
  island({ tasks })
  expect(screen.getByRole('button', { name: '1 个在跑 · 1 个正在停下' })).toBeInTheDocument()
})

it('counts the tasks it runs, the ones queued and the silent ones, and lists them on the island', async () => {
  const user = userEvent.setup()
  const openTask = vi.fn()
  const now = Date.now()
  const task = {
    title: '整理竞品',
    statusText: '',
    createdAt: now,
    heardAt: now,
    endedAt: null,
    requestedBy: null,
    isRoutine: false,
  }
  const tasks = [
    { ...task, id: 't1', status: 'running' as const },
    { ...task, id: 't2', title: '写周报', status: 'running' as const, heardAt: now - 3 * 60_000 },
    { ...task, id: 't3', status: 'waiting' as const },
  ]
  island({ tasks }, { openTask })
  const summary = screen.getByRole('button', { name: '2 个在跑 · 1 个排队 · 1 个没动静' })
  expect(summary.querySelectorAll('[data-avatar-of]')).toHaveLength(3)
  await user.click(summary)
  expect(openTask).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: /^整理竞品\s*排队中$/ })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /^写周报\s*0:0\d$/ }))
  expect(openTask).toHaveBeenCalledWith({ botId: MAIN_BOT.id, taskId: 't2' })
})

const runningTask = (id: string, title: string) => ({
  id,
  title,
  status: 'running' as const,
  statusText: '',
  createdAt: Date.now(),
  endedAt: null,
  requestedBy: null,
  isRoutine: false,
})

it('closes the list once nothing is left on hand, and keeps it closed for the next task', async () => {
  const user = userEvent.setup()
  const tasks = [runningTask('t1', '整理竞品'), runningTask('t2', '写周报')]
  const { rerender } = island({ isDebug: false, tasks })
  await user.click(screen.getByRole('button', { name: /2 个在跑/ }))
  expect(screen.getByText('2 件事')).toBeInTheDocument()
  rerender(islandOf({ isDebug: false, tasks: [] }))
  rerender(islandOf({ isDebug: false, tasks: [runningTask('t3', '查数据'), ...tasks] }))
  expect(screen.queryByText('3 件事')).not.toBeInTheDocument()
})

it('leaves the list behind when the chat turns to another bot', async () => {
  const user = userEvent.setup()
  const writer = { ...MAIN_BOT, id: 'writer', name: '写手' }
  const tasks = [runningTask('t1', '整理竞品'), runningTask('t2', '写周报')]
  const { rerender } = island({ isDebug: false, tasks })
  await user.click(screen.getByRole('button', { name: /2 个在跑/ }))
  rerender(islandOf({ isDebug: false, bot: writer, bots: [MAIN_BOT, writer], tasks }))
  await waitFor(() => expect(screen.queryByText('2 件事')).not.toBeInTheDocument())
  rerender(islandOf({ isDebug: false, tasks }))
  expect(await screen.findByRole('button', { name: /2 个在跑/ })).toBeInTheDocument()
  expect(screen.queryByText('2 件事')).not.toBeInTheDocument()
})

it('says how many tasks are folded beside an ask, not only a bare count', () => {
  const tasks = [runningTask('t1', '整理竞品'), runningTask('t2', '写周报')]
  island({ isDebug: false, tasks, decisions: { ...NOTHING_WAITS, pending: [asking(4)] } })
  expect(screen.getByRole('button', { name: '第 4 件要不要做？2 个在跑' })).toBeInTheDocument()
})
