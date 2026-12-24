import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { MAIN_BOT, type Bot } from '../../shared/bot'
import type { Entry } from '../../shared/bridge'
import { DEMO_SIDEBAR } from '../demo/demoData'
import { EMPTY_THREAD, type Thread } from '../harnessState'
import { NavigationContext } from '../NavigationContext'
import { ChatView } from './ChatView'
import { createDrafts } from './drafts'
import { createStreamedReplies } from './streamedReplies'

afterEach(cleanup)
// jsdom loads no Tailwind: the box needs its line height to tell one line from several
document.head.insertAdjacentHTML('beforeend', '<style>[role="textbox"] { line-height: 24px }</style>')

function renderChat(entries: Entry[], queued: string[] = [], focus?: { seq: number; query?: string; nonce: number }) {
  const drafts = createDrafts()
  const streamedReplies = createStreamedReplies()
  const onSend = vi.fn(() => true)
  const onDelete = vi.fn()
  const navigation = {
    openBot: vi.fn(),
    openMessage: vi.fn(),
    openFlow: vi.fn(),
    openFlows: vi.fn(),
    openDuty: vi.fn(),
    openSkill: vi.fn(),
    openSkillFiles: vi.fn(),
    openMiniApp: vi.fn(),
    openTask: vi.fn(),
  }
  const view = (thread: Thread, bot: Bot, currentFocus = focus) => (
    <NavigationContext value={navigation}>
      <ChatView
        bot={bot}
        sidebar={DEMO_SIDEBAR}
        thread={thread}
        focus={currentFocus}
        streamedReplies={streamedReplies}
        sendKey="enter"
        attachmentUrl={(path) => path}
        onOpenFile={() => {}}
        onSend={onSend}
        onStopReply={() => {}}
        onDelete={onDelete}
        thumbUrl={() => ''}
        viewing={undefined}
        drafts={drafts}
        island={() => null}
        isPanelOpen={false}
        onTogglePanel={() => {}}
        onIgnoreAsk={async () => true}
      />
    </NavigationContext>
  )
  const initial = { ...EMPTY_THREAD, entries, queued }
  const { rerender } = render(view(initial, MAIN_BOT))
  return {
    user: userEvent.setup(),
    drafts,
    onSend,
    onDelete,
    update: (entries: Entry[], queued: string[] = [], bot = MAIN_BOT, nextFocus = focus) =>
      rerender(view({ ...initial, entries, queued }, bot, nextFocus)),
  }
}

it('deletes only visible picks in chat order after a selected message disappears and a new one arrives', async () => {
  const entries: Entry[] = [
    { kind: 'user', seq: 1, at: 1, text: '开头' },
    { kind: 'bot', seq: 3, at: 3, text: '中间' },
    { kind: 'user', seq: 5, at: 5, text: '最后' },
  ]
  const { user, update, onDelete } = renderChat(entries)
  const messages = within(screen.getByTestId('messages'))
  await user.click(messages.getAllByRole('button', { name: '更多' })[2])
  await user.click(screen.getByRole('menuitem', { name: '多选' }))
  await user.click(messages.getAllByRole('checkbox')[0])
  update([...entries.slice(1), { kind: 'bot', seq: 7, at: 7, text: '新回复' }])
  const bar = screen.getByRole('toolbar', { name: '多选操作' })
  expect(bar).toHaveTextContent('已选 1 条')
  const rows = messages.getAllByRole('checkbox')
  expect(rows[1]).toBeChecked()
  expect(rows[2]).not.toBeChecked()
  await user.click(rows[0])
  await user.click(within(bar).getByRole('button', { name: '删除' }))
  const dialog = screen.getByRole('dialog', { name: '删除 2 条消息？' })
  await user.click(within(dialog).getByRole('button', { name: '删除' }))
  expect(onDelete).toHaveBeenCalledWith([3, 5])
})

it('recalls user and queued text while skipping replies and attachment-only messages', async () => {
  const { user } = renderChat(
    [
      { kind: 'user', seq: 1, at: 1, text: '第一条' },
      { kind: 'bot', seq: 2, at: 2, text: 'Bot 的回复' },
      { kind: 'user', seq: 3, at: 3, text: '', attachments: ['uploads/note.txt'] },
      { kind: 'from-bot', seq: 4, at: 4, from: 'secretary', text: '其他 Bot 的任务' },
      { kind: 'user', seq: 5, at: 5, text: '最近一条' },
    ],
    ['排队的第一条', '排队的第二条'],
  )
  const input = screen.getByRole('textbox')
  await user.click(input)
  await user.keyboard('{arrowup}')
  expect(input).toHaveTextContent('排队的第二条')
  await user.keyboard('{arrowup}')
  expect(input).toHaveTextContent('排队的第一条')
  await user.keyboard('{arrowup}')
  expect(input).toHaveTextContent('最近一条')
  await user.keyboard('{arrowup}{arrowup}')
  expect(input).toHaveTextContent('第一条')
})

it('marks an interrupted queued message as unsent and lets the user recall its text', async () => {
  const { user, onSend } = renderChat([{ kind: 'unsent', seq: 1, at: 1, text: '改成内部版' }])
  expect(screen.getByText('改成内部版')).toBeInTheDocument()
  expect(screen.getByText(/排队时中断/)).toBeInTheDocument()
  const input = screen.getByRole('textbox')
  await user.click(input)
  await user.keyboard('{arrowup}')
  expect(input).toHaveTextContent('改成内部版')
  expect(onSend).not.toHaveBeenCalled()
})

it('starts browsing the new bot history after switching bots and keeps their drafts separate', async () => {
  const { user, update, drafts } = renderChat([{ kind: 'user', seq: 1, at: 1, text: '主 Bot 的历史' }])
  const other = DEMO_SIDEBAR.bots.find((bot) => bot.id !== MAIN_BOT.id)
  if (!other) throw new Error('The demo needs a second bot')
  await user.click(screen.getByRole('textbox'))
  await user.keyboard('{arrowup}')
  update([{ kind: 'user', seq: 1, at: 1, text: '另一个 Bot 的历史' }], [], other)
  const input = screen.getByRole('textbox')
  await user.click(input)
  await user.keyboard('{arrowup}')
  expect(input).toHaveTextContent('另一个 Bot 的历史')
  expect(drafts.of(MAIN_BOT.id).text).toBe('主 Bot 的历史')
  expect(drafts.of(other.id).text).toBe('另一个 Bot 的历史')
})

it('keeps the browsing position stable when a newer message arrives', async () => {
  const entries: Entry[] = [
    { kind: 'user', seq: 1, at: 1, text: '较早的' },
    { kind: 'user', seq: 2, at: 2, text: '原来最新的' },
  ]
  const { user, update } = renderChat(entries)
  const input = screen.getByRole('textbox')
  await user.click(input)
  await user.keyboard('{arrowup}')
  update([...entries, { kind: 'user', seq: 3, at: 3, text: '新来的' }])
  await user.keyboard('{arrowup}')
  expect(input).toHaveTextContent('较早的')
  await user.keyboard('{arrowdown}{arrowdown}{arrowup}')
  expect(input).toHaveTextContent('新来的')
})

it('does not restore the old attachments and quote when a message is recalled and sent', async () => {
  const { user, onSend } = renderChat([
    { kind: 'bot', seq: 1, at: 1, text: '旧问题' },
    {
      kind: 'user',
      seq: 2,
      at: 2,
      text: '以前的回答',
      quote: { seq: 1, text: '旧问题' },
      attachments: ['uploads/old.txt'],
    },
  ])
  await user.click(screen.getByRole('textbox'))
  await user.keyboard('{arrowup}{enter}')
  expect(onSend).toHaveBeenCalledWith('以前的回答', [], null, undefined)
})

it('recalls a message sent several times in a row once', async () => {
  const { user } = renderChat([
    { kind: 'user', seq: 1, at: 1, text: '更早的' },
    { kind: 'user', seq: 2, at: 2, text: '继续' },
    { kind: 'user', seq: 3, at: 3, text: '继续' },
  ])
  const input = screen.getByRole('textbox')
  await user.click(input)
  await user.keyboard('{arrowup}{arrowup}')
  expect(input).toHaveTextContent('更早的')
})

it('does not recall what a mini app sent for the user', async () => {
  const { user } = renderChat([
    { kind: 'user', seq: 1, at: 1, text: '自己写的' },
    {
      kind: 'user',
      seq: 2,
      at: 2,
      text: '记录今天的训练',
      miniApp: { id: 'app', name: '训练记录', version: 1, isSentByApp: true },
    },
  ])
  const input = screen.getByRole('textbox')
  await user.click(input)
  await user.keyboard('{arrowup}')
  expect(input).toHaveTextContent('自己写的')
})

it('highlights an exact phrase with spaces as one span instead of marking stray single characters', () => {
  Element.prototype.scrollIntoView = vi.fn()
  const entries: Entry[] = [
    { kind: 'bot', seq: 1, at: 1, text: '作者 19:40 推送，已在接口处补注释，现 4 提交 17 文件，142 过' },
  ]
  renderChat(entries, [], { seq: 1, query: '释，现 4 提', nonce: 1 })
  const focused = screen.getByText('释，现 4 提').closest('[data-focused]')
  const marks = focused?.querySelectorAll('mark[data-search-match]') ?? []
  expect([...marks].map((mark) => mark.textContent)).toEqual(['释，现 4 提'])
})

it('marks and scrolls the focused message into view once it appears, highlighting matched terms in yellow', () => {
  const scrollIntoView = vi.fn()
  Element.prototype.scrollIntoView = scrollIntoView
  const entries: Entry[] = [
    { kind: 'user', seq: 1, at: 1, text: '第一条消息' },
    { kind: 'bot', seq: 2, at: 2, text: '这里是 **要定位的那条回复** 和 `指示点` 内容' },
  ]
  const { update } = renderChat([], [], { seq: 2, query: '定位 指示点', nonce: 1 })
  expect(scrollIntoView).not.toHaveBeenCalled()

  update(entries, [], MAIN_BOT, { seq: 2, query: '定位 指示点', nonce: 1 })
  const focused = screen.getByText('定位').closest('[data-focused]')
  expect(focused).toBeInTheDocument()
  const marks = focused?.querySelectorAll('mark[data-search-match]') ?? []
  expect([...marks].map((mark) => mark.textContent)).toEqual(['定位', '指示点'])
  expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center' })
  expect(screen.getByText('第一条消息').closest('[data-focused]')).toBeNull()
})

it('starts a free-text reply to one pending question without sending until the user is ready', async () => {
  const { user, onSend } = renderChat([
    { kind: 'tool', name: 'ask_user', seq: 1, at: 1, output: { question: '补日报吗？', answers: ['补', '不补'] } },
    { kind: 'tool', name: 'ask_user', seq: 2, at: 2, output: { question: '换方案吗？', answers: ['换', '不换'] } },
  ])
  await user.click(screen.getByRole('button', { name: '回复「换方案吗？」' }))
  expect(screen.getByRole('textbox', { name: '回复…' })).toHaveFocus()
  expect(onSend).not.toHaveBeenCalled()
  await user.keyboard('等明天开完会再决定{enter}')
  expect(onSend).toHaveBeenCalledWith('等明天开完会再决定', [], 2, expect.any(Function))
})
