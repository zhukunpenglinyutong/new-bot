import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import type { ChatSearchRequest, ChatSearchResult } from '../../shared/chatSearch'
import { createDemoBridge } from '../demo/demoBridge'
import { DEMO_SIDEBAR } from '../demo/demoData'
import { EMPTY_THREAD } from '../harnessState'
import { NavigationContext } from '../NavigationContext'
import { Sidebar } from './Sidebar'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

function renderSidebar(searchChats: (request: ChatSearchRequest) => Promise<ChatSearchResult>) {
  const openBot = vi.fn()
  const openMessage = vi.fn()
  const navigation = {
    openBot,
    openMessage,
    openDuty: vi.fn(),
    openFlow: vi.fn(),
    openFlows: vi.fn(),
    openSkill: vi.fn(),
    openSkillFiles: vi.fn(),
    openMiniApp: vi.fn(),
    openTask: vi.fn(),
  }
  const sidebar = (deletionCount: number) => (
    <NavigationContext value={navigation}>
      <Sidebar
        activeId="chief"
        collapsed={false}
        width={288}
        isMac
        sidebar={DEMO_SIDEBAR}
        thread={(botId) => (botId === 'chief' ? { ...EMPTY_THREAD, deletionCount } : EMPTY_THREAD)}
        onSidebarChange={() => {}}
        onSelect={openBot}
        onToggle={() => {}}
        onLayout={() => {}}
        onUsage={() => {}}
        onSettings={() => {}}
        onSearchChats={searchChats}
        onOpenPlatform={() => {}}
      />
    </NavigationContext>
  )
  const { rerender } = render(sidebar(0))
  return {
    afterDeletion: () => rerender(sidebar(1)),
    user: userEvent.setup(),
    search: screen.getByRole('searchbox', { name: '搜索 Bot 和聊天记录' }),
    openBot,
    openMessage,
  }
}

function resultsFor(...texts: string[]): ChatSearchResult {
  const botId = 'chief'
  const hits = texts.map((text, index) => ({
    botId,
    seq: index + 1,
    at: Date.now(),
    kind: 'user' as const,
    snippet: [{ text, marked: true }],
  }))
  return { elapsedMs: 1, groups: [{ botId, count: hits.length, latestAt: Date.now(), hits }] }
}

it('keeps snippets while typing but removes them immediately on deletion even if the refresh fails', async () => {
  const searchChats = vi
    .fn<(request: ChatSearchRequest) => Promise<ChatSearchResult>>()
    .mockResolvedValueOnce(resultsFor('账单明细'))
    .mockRejectedValue(new Error('索引不可用'))
  const { user, search, afterDeletion } = renderSidebar(searchChats)
  await user.type(search, '账')
  expect(await screen.findByText('账单明细')).toBeInTheDocument()
  await user.type(search, '单')
  expect(screen.getByText('账单明细')).toBeInTheDocument()

  afterDeletion()
  expect(screen.queryByText('账单明细')).not.toBeInTheDocument()
  expect(await screen.findByRole('alert')).toHaveTextContent('索引不可用')
  expect(screen.queryByText('账单明细')).not.toBeInTheDocument()
  expect(searchChats).toHaveBeenLastCalledWith({ query: '账单' })
})

it('refreshes both the open chat hits and the overview for the same query after deletion', async () => {
  const refresh = Promise.withResolvers<ChatSearchResult>()
  const before = resultsFor('账单汇总', '账单明细')
  const searchChats = vi
    .fn<(request: ChatSearchRequest) => Promise<ChatSearchResult>>()
    .mockResolvedValueOnce(before)
    .mockResolvedValueOnce(before)
    .mockReturnValue(refresh.promise)
  const { user, search, afterDeletion } = renderSidebar(searchChats)
  await user.type(search, '账单')
  await user.click(await screen.findByRole('button', { name: /2 条相关聊天记录/ }))
  expect(await screen.findByText('账单明细')).toBeInTheDocument()

  afterDeletion()
  expect(screen.queryByText('账单明细')).not.toBeInTheDocument()
  expect(screen.queryByText('2 条')).not.toBeInTheDocument()
  refresh.resolve(resultsFor('账单汇总'))
  expect(await screen.findByText('1 条')).toBeInTheDocument()
  expect(screen.getByText('账单汇总')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '返回搜索结果' }))
  expect(await screen.findByText('账单汇总')).toBeInTheDocument()
  expect(search).toHaveValue('账单')
})

it('shows both Bots and Chats sections, drills into multi-hit bots, and opens the picked message', async () => {
  const searchChats = vi.fn(async (request: ChatSearchRequest): Promise<ChatSearchResult> => {
    if (request.botId === 'fitness') {
      return {
        elapsedMs: 1,
        groups: [
          {
            botId: 'fitness',
            count: 2,
            latestAt: Date.now(),
            hits: [
              {
                botId: 'fitness',
                seq: 9,
                at: Date.now(),
                kind: 'bot',
                snippet: [
                  { text: '明天的 ', marked: false },
                  { text: '健身', marked: true },
                  { text: ' 计划', marked: false },
                ],
              },
              {
                botId: 'fitness',
                seq: 3,
                at: Date.now() - 10_000,
                kind: 'user',
                snippet: [
                  { text: '帮我排 ', marked: false },
                  { text: '健身', marked: true },
                ],
              },
            ],
          },
        ],
      }
    }
    return {
      elapsedMs: 2,
      groups: [
        {
          botId: 'fitness',
          count: 2,
          latestAt: Date.now(),
          hits: [
            {
              botId: 'fitness',
              seq: 9,
              at: Date.now(),
              kind: 'bot',
              snippet: [{ text: '健身计划', marked: true }],
            },
          ],
        },
        {
          botId: 'chief',
          count: 1,
          latestAt: Date.now() - 60_000,
          hits: [
            {
              botId: 'chief',
              seq: 4,
              at: Date.now() - 60_000,
              kind: 'user',
              snippet: [
                { text: '记录一次 ', marked: false },
                { text: '健身', marked: true },
              ],
            },
          ],
        },
      ],
    }
  })

  const { user, search, openMessage } = renderSidebar(searchChats)
  await user.type(search, '健身')

  const botsRegion = screen.getByRole('region', { name: 'Bot' })
  expect(within(botsRegion).getByRole('button', { name: /健身教练/ })).toBeInTheDocument()

  const chatsRegion = await screen.findByRole('region', { name: '聊天记录' })
  const multiRow = await within(chatsRegion).findByRole('button', { name: /健身教练.*2 条相关聊天记录/ })
  expect(within(chatsRegion).getByRole('button', { name: /小满.*记录一次 健身/ })).toBeInTheDocument()

  await user.click(multiRow)
  expect(await screen.findByText('2 条')).toBeInTheDocument()
  const hitRow = await screen.findByRole('button', { name: /你.*帮我排 健身/ })
  await user.click(hitRow)
  expect(openMessage).toHaveBeenCalledWith('fitness', 3, '健身')
  expect(search).toHaveValue('健身')

  await user.click(screen.getByRole('button', { name: '返回搜索结果' }))
  const singleRow = await screen.findByRole('button', { name: /小满.*记录一次 健身/ })
  await user.click(singleRow)
  expect(openMessage).toHaveBeenCalledWith('chief', 4, '健身')
})

it('discards stale responses that resolve after a newer query', async () => {
  const first = Promise.withResolvers<ChatSearchResult>()
  const second = Promise.withResolvers<ChatSearchResult>()
  const searchChats = vi
    .fn<(request: ChatSearchRequest) => Promise<ChatSearchResult>>()
    .mockImplementationOnce(() => first.promise)
    .mockImplementationOnce(() => second.promise)

  const { user, search } = renderSidebar(searchChats)
  await user.type(search, '旧词')
  await vi.waitFor(() => expect(searchChats).toHaveBeenCalledTimes(1))

  await user.clear(search)
  await user.type(search, '新词')
  await vi.waitFor(() => expect(searchChats).toHaveBeenCalledTimes(2))

  second.resolve({
    elapsedMs: 1,
    groups: [
      {
        botId: 'chief',
        count: 1,
        latestAt: Date.now(),
        hits: [{ botId: 'chief', seq: 2, at: Date.now(), kind: 'bot', snippet: [{ text: '来自新词', marked: true }] }],
      },
    ],
  })
  expect(await screen.findByText('来自新词')).toBeInTheDocument()

  first.resolve({
    elapsedMs: 1,
    groups: [
      {
        botId: 'fitness',
        count: 1,
        latestAt: Date.now(),
        hits: [
          { botId: 'fitness', seq: 1, at: Date.now(), kind: 'bot', snippet: [{ text: '来自旧词', marked: true }] },
        ],
      },
    ],
  })
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(screen.getByText('来自新词')).toBeInTheDocument()
  expect(screen.queryByText('来自旧词')).not.toBeInTheDocument()
})

it('navigates results with arrow keys and Enter without leaving the search box, and ignores composing keys', async () => {
  const bridge = createDemoBridge()
  const { user, search, openBot, openMessage } = renderSidebar(bridge.searchChats)
  await user.type(search, 'GitHub')
  await screen.findByRole('region', { name: '聊天记录' })

  fireEvent.keyDown(search, { key: 'Enter', isComposing: true })
  expect(openBot).not.toHaveBeenCalled()
  expect(openMessage).not.toHaveBeenCalled()

  await user.keyboard('{Enter}')
  expect(openBot).toHaveBeenCalledWith('repo')
  expect(search).toHaveFocus()
})

it('shows an inline error message when chat search fails', async () => {
  const searchChats = vi.fn(async (): Promise<ChatSearchResult> => {
    throw new Error('索引不可用')
  })
  const { user, search } = renderSidebar(searchChats)
  await user.type(search, '测试')
  expect(await screen.findByRole('alert')).toHaveTextContent('聊天记录没搜成：索引不可用')
})

it('records recent searches when a result is opened, lets the user pick, remove, or clear them, and supports Cmd+F on macOS', async () => {
  const bridge = createDemoBridge()
  const { user, search, openBot } = renderSidebar(bridge.searchChats)

  fireEvent.keyDown(window, { code: 'KeyF', key: 'f', metaKey: true })
  expect(search).toHaveFocus()
  const emptyRecent = screen.getByRole('region', { name: '最近在搜' })
  expect(within(emptyRecent).getByText('输入关键词，搜 Bot 名字或全部聊天记录')).toBeInTheDocument()

  await user.type(search, '健身')
  await user.click(screen.getByRole('button', { name: /健身教练/ }))
  expect(openBot).toHaveBeenCalledWith('fitness')

  await user.clear(search)
  await user.type(search, 'GitHub')
  await user.keyboard('{Enter}')
  expect(openBot).toHaveBeenCalledWith('repo')

  await user.clear(search)
  const recent = screen.getByRole('region', { name: '最近在搜' })
  expect(within(recent).getByRole('button', { name: 'GitHub' })).toBeInTheDocument()
  expect(within(recent).getByRole('button', { name: '健身' })).toBeInTheDocument()

  await user.click(within(recent).getByRole('button', { name: '移除「健身」' }))
  expect(within(recent).queryByRole('button', { name: '健身' })).not.toBeInTheDocument()

  await user.click(within(recent).getByRole('button', { name: 'GitHub' }))
  expect(search).toHaveValue('GitHub')

  await user.keyboard('{Escape}')
  expect(search).toHaveValue('')
  expect(search).toHaveFocus()
  await user.click(within(screen.getByRole('region', { name: '最近在搜' })).getByRole('button', { name: '清空' }))
  expect(screen.getByText('输入关键词，搜 Bot 名字或全部聊天记录')).toBeInTheDocument()
})
