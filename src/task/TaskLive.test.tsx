import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import type { Bot } from '../../shared/bot'
import type { TaskView } from '../../shared/bridge'
import type { TaskProcess } from '../../shared/taskProcess'
import { renderDemoApp } from '../demo/renderDemoApp'
import { NavigationContext } from '../NavigationContext'
import { STALL_AFTER_MS } from '../taskPhase'
import { TasksContext } from '../TasksContext'
import { TaskLive } from './TaskLive'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const bot: Bot = { id: 'dev', name: 'Dev', shape: 'cat', color: '#1BA9C8' }
const AGENT = { id: 'claude', name: 'Claude Code', model: 'claude-opus-5-5', sessionId: 's-42', dir: 'repos/app' }

function renderLive(patch: Partial<TaskView> = {}, process?: TaskProcess, earlier: TaskView[] = []) {
  const now = Date.now()
  const task: TaskView = {
    id: 't1',
    title: '修登录',
    status: 'running',
    statusText: '',
    createdAt: now - 60_000,
    startedAt: now - 60_000,
    heardAt: now,
    deadline: now + 29 * 60_000,
    agent: AGENT,
    endedAt: null,
    requestedBy: null,
    isRoutine: false,
    ...patch,
  }
  const stop = vi.fn()
  const amend = vi.fn(async () => {})
  const openTask = vi.fn()
  const onFill = vi.fn()
  const tasks = [task, ...earlier]
  render(
    <NavigationContext
      value={{
        openBot: vi.fn(),
        openMessage: vi.fn(),
        openFlow: vi.fn(),
        openFlows: vi.fn(),
        openDuty: vi.fn(),
        openSkill: vi.fn(),
        openSkillFiles: vi.fn(),
        openMiniApp: vi.fn(),
        openTask,
      }}
    >
      <TasksContext
        value={{
          taskOf: (_botId, taskId) => tasks.find((candidate) => candidate.id === taskId),
          processOf: (_botId, taskId) => (taskId === task.id ? process : undefined),
          taskConclusion: vi.fn(),
          mainModel: 'deepseek-flash',
          runningLimit: 3,
          stop,
          amend,
        }}
      >
        <TaskLive bot={bot} task={task} tasks={tasks} flow={undefined} onFill={onFill} />
      </TasksContext>
    </NavigationContext>,
  )
  return { user: userEvent.setup(), stop, amend, openTask, onFill }
}

it('names who works on the task, on what model and in which folder', () => {
  renderLive()
  expect(screen.getByText('Claude Code · claude-opus-5-5 · repos/app')).toBeInTheDocument()
  expect(screen.getByText('进行中')).toBeInTheDocument()
})

it('stops the task only once the user confirms', async () => {
  const { user, stop } = renderLive()
  await user.click(screen.getByRole('button', { name: '停下' }))
  expect(screen.getByText('停下 Claude Code？已经写的文件会留着。')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '取消' }))
  expect(stop).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: '停下' }))
  await user.click(screen.getByRole('button', { name: '停下' }))
  expect(stop).toHaveBeenCalledWith('dev', 't1')
})

it('sends a revision to the displayed task without changing the chat draft', async () => {
  const { user, amend, onFill } = renderLive()
  await user.click(screen.getByRole('button', { name: '改要求' }))
  expect(screen.getByRole('button', { name: '发送更正' })).toBeDisabled()
  await user.type(screen.getByRole('textbox', { name: '新要求' }), '只检查，不改文件')
  await user.click(screen.getByRole('button', { name: '发送更正' }))
  expect(amend).toHaveBeenCalledWith('dev', 't1', '只检查，不改文件', 0)
  expect(onFill).not.toHaveBeenCalled()
})

it('keeps the correction for retry after a failed send', async () => {
  const { user, amend } = renderLive()
  amend.mockRejectedValueOnce(new Error('任务已结束'))
  await user.click(screen.getByRole('button', { name: '改要求' }))
  await user.type(screen.getByRole('textbox', { name: '新要求' }), '做摘要')
  await user.click(screen.getByRole('button', { name: '发送更正' }))
  expect(screen.getByRole('alert')).toHaveTextContent('任务已结束')
  expect(screen.getByRole('textbox', { name: '新要求' })).toHaveValue('做摘要')
})

it('recovers an undelivered change as an editable draft after interruption', async () => {
  const { user, onFill } = renderLive({
    status: 'interrupted',
    agent: undefined,
    endedAt: Date.now(),
    amendments: [{ text: '只检查', isDelivered: false }],
  })
  expect(screen.getByText('只检查')).toBeInTheDocument()
  expect(screen.getByText('未送达')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '改要求' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '填入聊天' }))
  expect(onFill).toHaveBeenCalledWith(expect.stringMatching(/t1#1[\s\S]*只检查/))
})

it('says a silent task may be stuck, and waits two more minutes when asked', async () => {
  const { user } = renderLive({ heardAt: Date.now() - STALL_AFTER_MS - 5000 })
  expect(screen.getByRole('alert')).toHaveTextContent(/2 分 \d+ 秒没有任何输出/)
  await user.click(screen.getByRole('button', { name: '再等 2 分钟' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getAllByText('进行中')).not.toHaveLength(0)
})

it('shows what the coding agent did as its terminal would, read only', async () => {
  const process: TaskProcess = {
    taskId: 't1',
    dropped: 0,
    steps: [
      { kind: 'tool', at: Date.now(), tool: 'run_coding_agent', target: 'claude', endedAt: null, error: null },
      { kind: 'action', at: Date.now(), text: 'Edit src/login.ts' },
    ],
  }
  const { user } = renderLive({}, process)
  expect(screen.getByRole('list', { name: '步骤' })).toHaveTextContent('启动 Claude Code')
  await user.click(screen.getByRole('button', { name: '终端' }))
  expect(screen.getByText('只看，不能输入')).toBeInTheDocument()
  const terminal = screen.getByRole('log', { name: '终端' })
  expect(terminal).toHaveTextContent('$ cd repos/app $ claude ● 会话 s-42 · claude-opus-5-5 ⏺ Edit src/login.ts')
})

it('shows no thinking going on in the terminal of a task that was cut off while its coding agent thought', async () => {
  const at = Date.now() - 60_000
  const process: TaskProcess = {
    taskId: 't1',
    dropped: 0,
    steps: [
      { kind: 'tool', at, tool: 'run_coding_agent', target: 'claude', endedAt: null, error: null },
      { kind: 'thinking', at, endedAt: null, tokens: 1200, isAgent: true },
    ],
  }
  const { user } = renderLive({ status: 'interrupted', endedAt: at }, process)
  await user.click(screen.getByRole('button', { name: '终端' }))
  expect(screen.getByRole('log', { name: '终端' })).not.toHaveTextContent('思考中…')
})

it('says the user stopped it, not that its coding agent handed back a result, and in which session', () => {
  const at = Date.now()
  const process: TaskProcess = {
    taskId: 't1',
    dropped: 0,
    steps: [
      { kind: 'tool', at, tool: 'run_coding_agent', target: 'claude', endedAt: at, error: 'Claude Code 被中止。' },
    ],
  }
  renderLive({ status: 'stopped', endedAt: at, agent: { ...AGENT, sessionId: '3f9c1e2a-7b4d' } }, process)
  const steps = screen.getByRole('list', { name: '步骤' })
  expect(steps).toHaveTextContent('你停下了它Claude Code 和它启动的进程都已结束')
  expect(steps).not.toHaveTextContent('交回了结果')
  expect(steps).not.toHaveTextContent('被中止')
  expect(screen.getByText('会话 3f9c1e2a')).toBeInTheDocument()
})

it('puts a message to go on with a task that is over in the chat box, for the user to finish', async () => {
  const { user, onFill } = renderLive({ status: 'done', endedAt: Date.now() })
  await user.click(screen.getByRole('button', { name: '接着做' }))
  expect(onFill).toHaveBeenCalledWith('接着任务「修登录」做：')
})

it('offers no way to go on with a task the bot did itself', () => {
  renderLive({ status: 'done', endedAt: Date.now(), agent: undefined })
  expect(screen.queryByRole('button', { name: '接着做' })).not.toBeInTheDocument()
})

const EARLIER: TaskView = {
  id: 't0',
  title: '修首页',
  status: 'done',
  statusText: '',
  createdAt: Date.now() - 3_600_000,
  endedAt: Date.now() - 3_000_000,
  agent: AGENT,
  requestedBy: null,
  isRoutine: false,
}

it('shows the executing bot in the task details and the running task navigation', () => {
  renderLive({ agent: undefined, requestedBy: 'chief' }, undefined, [
    { ...EARLIER, agent: undefined, status: 'running', endedAt: null },
  ])
  const live = screen.getByRole('region', { name: '修登录' })
  expect(live.querySelectorAll('[data-avatar-of="dev"]')).toHaveLength(3)
  expect(within(live).getByRole('navigation').querySelectorAll('[data-avatar-of="dev"]')).toHaveLength(2)
})

it('shows the tasks it went on from in the same session above its steps, and opens one', async () => {
  const { user, openTask } = renderLive({ continues: 't0' }, undefined, [EARLIER])
  const earlier = screen.getByRole('region', { name: '之前在这个会话里' })
  expect(earlier).toHaveTextContent(/\d{2}:\d{2} 接着做/)
  await user.click(within(earlier).getByRole('button', { name: '查看任务 修首页' }))
  expect(openTask).toHaveBeenCalledWith({ botId: 'dev', taskId: 't0' })
})

it('says its coding agent went on in the session rather than started anew', () => {
  const process: TaskProcess = {
    taskId: 't1',
    dropped: 0,
    steps: [{ kind: 'tool', at: Date.now(), tool: 'run_coding_agent', target: 'claude', endedAt: null, error: null }],
  }
  renderLive({ continues: 't0' }, process, [EARLIER])
  expect(screen.getByRole('list', { name: '步骤' })).toHaveTextContent('接着 Claude Code 的会话')
})

it('prints in its terminal where it went on, after the tasks before it in the session', async () => {
  const { user } = renderLive({ continues: 't0' }, undefined, [EARLIER])
  await user.click(screen.getByRole('button', { name: '终端' }))
  expect(screen.getByRole('log', { name: '终端' })).toHaveTextContent(/── \d{2}:\d{2} 接着做：修登录 ──/)
})

it('prints that its coding agent ended after what it did, not under the line that started it', async () => {
  const at = Date.now()
  const process: TaskProcess = {
    taskId: 't1',
    dropped: 0,
    steps: [
      { kind: 'tool', at, tool: 'run_coding_agent', target: 'claude', endedAt: at + 9000, error: null },
      { kind: 'action', at: at + 4000, text: 'Edit src/login.ts' },
    ],
  }
  const { user } = renderLive({ status: 'done', endedAt: at + 10_000 }, process)
  await user.click(screen.getByRole('button', { name: '终端' }))
  expect(screen.getByRole('log', { name: '终端' })).toHaveTextContent(/⏺ Edit src\/login\.ts ✓ 结束$/)
})

it('shows no terminal for a task the bot does itself', () => {
  renderLive({ agent: undefined })
  expect(screen.getByText('New Bot · deepseek-flash')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '终端' })).not.toBeInTheDocument()
})

it('opens a task live from its card under the turn that started it', async () => {
  const { user } = renderDemoApp()
  await user.click(screen.getByRole('button', { name: /发版助理/ }))
  await user.click(screen.getByRole('button', { name: '查看任务 PR #491 能不能合' }))
  const panel = screen.getByRole('complementary', { name: 'Bot 详情' })
  const live = within(panel).getByRole('region', { name: 'PR #491 能不能合' })
  expect(within(live).getByText(/Claude Code · claude-opus-5-5/)).toBeInTheDocument()
  expect(await within(live).findByText(/diff 改了合并冲突的处理/)).toBeInTheDocument()
})
