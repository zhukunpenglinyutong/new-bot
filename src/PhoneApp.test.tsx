import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import type { HarnessEvent } from '../shared/bridge'
import { strings } from '../shared/strings'
import { createDemoBridge } from './demo/demoBridge'
import { DEMO_SIDEBAR } from './demo/demoData'
import { PhoneApp } from './PhoneApp'
import type { Connection } from './remote/remoteBridge'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

/** The demo's bridge with events the test sends, and a connection the test switches. */
function renderPhone(demo = createDemoBridge()) {
  let listener: (event: HarnessEvent) => void = () => {}
  let connection: Connection = 'online'
  const watchers = new Set<() => void>()
  const bridge = {
    ...demo,
    onEvent: (onEvent: (event: HarnessEvent) => void) => {
      listener = onEvent
      return () => {}
    },
  }
  render(
    <PhoneApp
      bridge={bridge}
      initialSidebar={DEMO_SIDEBAR}
      connection={{
        get: () => connection,
        subscribe(onChange) {
          watchers.add(onChange)
          return () => watchers.delete(onChange)
        },
      }}
    />,
  )
  return {
    emit: (event: HarnessEvent) => act(() => listener(event)),
    setConnection: (next: Connection) =>
      act(() => {
        connection = next
        for (const watcher of watchers) watcher()
      }),
  }
}

const reply = (botId: string, text: string): HarnessEvent => ({
  kind: 'entry',
  botId,
  entry: { kind: 'bot', seq: 10_000, at: Date.now(), text },
})

it('lists the bots in the sections the computer arranged', () => {
  renderPhone()
  expect(screen.getByRole('heading', { name: 'New Bot' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /GitHub 数据日报/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '我的 App' })).toHaveAttribute('aria-expanded', 'true')
})

it('opens archived bots from a section that starts folded when returning to the list', async () => {
  const desktop = createDemoBridge()
  renderPhone(desktop)
  expect(screen.queryByRole('region', { name: '归档' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /小满/ }))
  await desktop.saveSidebar({ ...DEMO_SIDEBAR, archived: ['repo'] })
  await userEvent.click(screen.getByRole('button', { name: '返回' }))
  const archive = await screen.findByRole('button', { name: '归档' })
  expect(archive).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('button', { name: /GitHub 数据日报/ })).not.toBeInTheDocument()
  await userEvent.click(archive)
  await userEvent.click(screen.getByRole('button', { name: /GitHub 数据日报/ }))
  expect(screen.getByRole('textbox', { name: '跟 GitHub 数据日报 说点什么' })).toBeInTheDocument()
})

it('opens a chat on a tap and goes back to the list', async () => {
  renderPhone()
  await userEvent.click(screen.getByRole('button', { name: /GitHub 数据日报/ }))
  expect(screen.getByRole('textbox')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: '返回' }))
  expect(screen.getByRole('heading', { name: 'New Bot' })).toBeInTheDocument()
})

it('keeps what was typed to a bot after going back to the list and opening it again', async () => {
  renderPhone()
  await userEvent.click(screen.getByRole('button', { name: /GitHub 数据日报/ }))
  await userEvent.type(screen.getByRole('textbox'), '明天再发')
  await userEvent.click(screen.getByRole('button', { name: '返回' }))
  await userEvent.click(screen.getByRole('button', { name: /GitHub 数据日报/ }))
  expect(screen.getByRole('textbox')).toHaveTextContent('明天再发')
})

it('opens a mini app from the library and closes the panel on the phone', async () => {
  renderPhone()
  await userEvent.click(screen.getByRole('button', { name: /内容运营/ }))
  await userEvent.click(screen.getByRole('button', { name: '展开面板' }))
  const panel = within(screen.getByRole('complementary', { name: 'Bot 详情' }))
  await userEvent.click(panel.getByRole('button', { name: '资料库' }))
  await userEvent.click(panel.getByRole('button', { name: '小程序' }))
  await userEvent.click(panel.getByRole('button', { name: /收入汇总\s*v2/ }))
  expect(screen.getByRole('region', { name: '收入汇总' })).toBeVisible()
  expect(screen.queryByRole('complementary', { name: 'Bot 详情' })).toBeNull()
})

it('removes a mini app from the phone dock after deletion even before the panel update arrives', async () => {
  const { bot, chat, demo, demoApps, miniApp } = strings()
  const name = demoApps.revenue.name
  const deleteMiniApp = vi.fn(async () => {})
  renderPhone({ ...createDemoBridge(), deleteMiniApp })
  await userEvent.click(screen.getByRole('button', { name: new RegExp(demo.bots.content) }))
  await userEvent.click(await screen.findByRole('button', { name: miniApp.card.open(name) }))
  const app = within(screen.getByRole('region', { name }))
  await userEvent.click(app.getByRole('button', { name: miniApp.window.minimize }))
  const dock = within(screen.getByRole('toolbar', { name: miniApp.dock.title }))
  const docked = dock.getByRole('button', { name: new RegExp(`^${name} v2`) })

  await userEvent.click(screen.getByRole('button', { name: chat.view.showPanel }))
  const panel = within(screen.getByRole('complementary', { name: bot.panel.details }))
  await userEvent.click(panel.getByRole('button', { name: bot.panel.tabs.library }))
  await userEvent.click(panel.getByRole('button', { name: bot.panel.filters.miniApps }))
  await userEvent.click(panel.getByRole('button', { name: miniApp.tab.deleteApp(name) }))
  const dialog = screen.getByRole('dialog', { name: miniApp.window.deleteTitle(name) })
  await userEvent.click(within(dialog).getByRole('button', { name: miniApp.window.delete }))
  expect(deleteMiniApp).toHaveBeenCalledExactlyOnceWith('content', 'revenue', {
    version: 2,
    dataAt: expect.any(Number),
  })
  await waitFor(() => expect(docked).not.toBeInTheDocument())
})

it('puts the edit of a docked mini app into the message box of its bot when asked from the list', async () => {
  renderPhone()
  await userEvent.click(screen.getByRole('button', { name: /内容运营/ }))
  const [card] = await screen.findAllByRole('button', { name: '打开小程序 收入汇总' })
  if (!card) throw new Error('no card for 收入汇总')
  await userEvent.click(card)
  await userEvent.click(
    within(screen.getByRole('region', { name: '收入汇总' })).getByRole('button', { name: '收起到浮窗' }),
  )
  await userEvent.click(screen.getByRole('button', { name: '返回' }))
  await userEvent.click(
    within(screen.getByRole('toolbar', { name: '浮窗' })).getByRole('button', { name: /收入汇总 v2，收起了/ }),
  )
  await userEvent.click(within(screen.getByRole('region', { name: '收入汇总' })).getByRole('button', { name: '更多' }))
  await userEvent.click(screen.getByRole('button', { name: '在聊天里改' }))
  expect(screen.getByRole('textbox')).toHaveTextContent('把「收入汇总」改一下：')
})

it('counts what waits beside the title, and drops the card to answer it below', async () => {
  renderPhone()
  await userEvent.click(screen.getByRole('button', { name: /旅行计划/ }))
  await userEvent.click(screen.getByRole('button', { name: '1 件等你决定' }))
  await userEvent.click(screen.getByRole('button', { name: '先不订' }))
  expect(screen.queryByRole('button', { name: '先不订' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '1 件等你决定' })).not.toBeInTheDocument()
})

it('lets the user reopen automatically closed options on the phone without sending an answer', async () => {
  const bridge = createDemoBridge()
  const send = vi.spyOn(bridge, 'send')
  const restore = vi.spyOn(bridge, 'ignoreAsk')
  const { emit } = renderPhone(bridge)
  await userEvent.click(screen.getByRole('button', { name: /旅行计划/ }))
  await userEvent.click(await screen.findByRole('button', { name: '1 件等你决定' }))
  await emit({
    kind: 'entry',
    botId: 'travel',
    entry: { kind: 'ask-ignored', seq: 4, at: Date.now(), ask: 3, isAutomatic: true },
  })
  expect(screen.queryByRole('button', { name: '1 件等你决定' })).not.toBeInTheDocument()
  await waitFor(() => expect(screen.getByText('已自动收起')).toBeVisible())
  await waitFor(() => expect(screen.queryByRole('button', { name: '先不订' })).not.toBeInTheDocument())
  await userEvent.click(screen.getByRole('button', { name: /恢复选项/ }))
  expect(restore).toHaveBeenCalledExactlyOnceWith('travel', 3, false)
  await waitFor(() => expect(screen.getByRole('button', { name: '先不订' })).toBeVisible())
  expect(send).not.toHaveBeenCalled()
})

it('shows the revised options on the phone and marks the old ones as replaced without recording an answer', async () => {
  const { emit } = renderPhone()
  await userEvent.click(screen.getByRole('button', { name: /旅行计划/ }))
  await userEvent.click(await screen.findByRole('button', { name: '1 件等你决定' }))
  expect(screen.getByRole('button', { name: '先不订' })).toBeInTheDocument()
  await emit({
    kind: 'entry',
    botId: 'travel',
    entry: {
      kind: 'tool',
      name: 'ask_user',
      seq: 4,
      at: Date.now(),
      output: { question: '哪天预订？', answers: ['周五', '周六'], replaces: [3] },
    },
  })
  await waitFor(() => expect(screen.getByText('已换成新选项')).toBeVisible())
  await userEvent.click(screen.getByRole('button', { name: '1 件等你决定' }))
  expect(screen.getByRole('button', { name: '周五' })).toBeInTheDocument()
  await waitFor(() => expect(screen.queryByRole('button', { name: '先不订' })).not.toBeInTheDocument())
})

it('previews files offered for another bot while leaving installation to the computer', async () => {
  const desktop = createDemoBridge()
  const collection = await desktop.uploadSkill('repo', 'folder')
  if (!collection) throw new Error('missing demo offer')
  const offer = { ...collection, skills: collection.skills.slice(0, 1) }
  const phone = renderPhone(desktop)
  await userEvent.click(screen.getByRole('button', { name: /小满/ }))
  phone.emit({
    kind: 'entry',
    botId: 'chief',
    entry: { kind: 'tool', name: 'install_skill', input: {}, output: offer, seq: 10_000, at: Date.now() },
  })
  await userEvent.click(screen.getByRole('button', { name: '1 件等你决定' }))
  await userEvent.click(screen.getByRole('button', { name: /看一看/ }))
  const card = within(screen.getByRole('dialog'))
  expect(card.getByText('在电脑上确认')).toBeInTheDocument()
  expect(card.queryByRole('button', { name: /^装上/ })).not.toBeInTheDocument()
  await act(() => userEvent.click(card.getByRole('button', { name: '查看文件' })))
  const files = within(screen.getByRole('dialog', { name: 'xlsx 的文件' }))
  expect(files.getByText('还没装 · 装给GitHub 数据日报')).toBeInTheDocument()
  expect(await files.findByRole('button', { name: /recalc\.py/ })).toBeInTheDocument()
})

it('shows the panel as a sheet, with the name and the look not to be changed', async () => {
  localStorage.setItem('app:panelTab', JSON.stringify('custom'))
  const demo = createDemoBridge()
  const read = vi.spyOn(demo, 'getCustomPrompt')
  renderPhone(demo)
  await userEvent.click(screen.getByRole('button', { name: /GitHub 数据日报/ }))
  await userEvent.click(screen.getByRole('button', { name: '展开面板' }))
  const sheet = screen.getByRole('dialog', { name: 'GitHub 数据日报 的面板' })
  expect(within(sheet).queryByRole('textbox', { name: 'Bot 名称' })).not.toBeInTheDocument()
  expect(within(sheet).queryByRole('button', { name: '换头像' })).not.toBeInTheDocument()
  expect(within(sheet).queryByRole('button', { name: '自定义' })).not.toBeInTheDocument()
  expect(within(sheet).getByRole('button', { name: '近况' })).toHaveAttribute('aria-pressed', 'true')
  const models = within(sheet).getByRole('list', { name: '模型' })
  expect(within(models).queryByRole('button')).not.toBeInTheDocument()
  expect(read).not.toHaveBeenCalled()
})

it('requests a duty card from the sheet and returns to the chat with the draft intact', async () => {
  const demo = createDemoBridge()
  const send = vi.spyOn(demo, 'send')
  renderPhone(demo)
  await userEvent.click(screen.getByRole('button', { name: /GitHub 数据日报/ }))
  await userEvent.type(screen.getByRole('textbox'), '明天再发')
  await userEvent.click(screen.getByRole('button', { name: '展开面板' }))
  const sheet = screen.getByRole('dialog', { name: 'GitHub 数据日报 的面板' })
  await userEvent.click(within(sheet).getByRole('button', { name: /^Bot 核心/ }))
  await userEvent.click(within(sheet).getByRole('button', { name: /规划职责/ }))
  await waitFor(() => expect(sheet).not.toBeInTheDocument())
  expect(send).toHaveBeenCalledExactlyOnceWith('repo', expect.stringContaining('职责卡'), [], null, null)
  expect(screen.getByRole('textbox')).toHaveTextContent('明天再发')
})

it('counts a reply that came while the list was shown, and drops a card about it', () => {
  const phone = renderPhone()
  phone.emit(reply('repo', '新的日报好了'))
  expect(screen.getByLabelText('未读').closest('button')).toHaveTextContent('GitHub 数据日报')
  expect(screen.getByRole('button', { name: 'GitHub 数据日报 发来新消息：新的日报好了' })).toBeInTheDocument()
})

it('opens the bot from the card about its reply', async () => {
  const phone = renderPhone()
  phone.emit(reply('repo', '新的日报好了'))
  await userEvent.click(screen.getByRole('button', { name: 'GitHub 数据日报 发来新消息：新的日报好了' }))
  expect(screen.getByRole('button', { name: '返回' })).toBeInTheDocument()
})

it('says when the computer cannot be reached', () => {
  const phone = renderPhone()
  phone.setConnection('offline')
  expect(screen.getByRole('status')).toHaveTextContent('连不上电脑')
})

it('stops at a page that says so once the computer removed this device', () => {
  const phone = renderPhone()
  phone.setConnection('removed')
  expect(screen.getByRole('heading', { name: '这台设备已被移除' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'New Bot' })).not.toBeInTheDocument()
})

it('opens a phone chat even when the browser does not implement Map.groupBy', async () => {
  const original = Object.getOwnPropertyDescriptor(Map, 'groupBy')
  try {
    Reflect.deleteProperty(Map, 'groupBy')
    renderPhone()
    await userEvent.click(screen.getByRole('button', { name: /GitHub 数据日报/ }))
    expect(await screen.findByRole('textbox')).toBeInTheDocument()
  } finally {
    if (original) Object.defineProperty(Map, 'groupBy', original)
  }
})
