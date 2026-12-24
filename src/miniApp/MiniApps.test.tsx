import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { strings } from '../../shared/strings'
import { createDemoBridge } from '../demo/demoBridge'
import { renderDemoApp } from '../demo/renderDemoApp'

// the app keeps the open bot and the panel in localStorage; each test starts from the defaults
beforeEach(() => localStorage.clear())
afterEach(cleanup)

async function openContentBot() {
  const rendered = renderDemoApp()
  await rendered.user.click(screen.getByRole('button', { name: /内容运营/ }))
  return rendered
}

async function openRevenueFromChat() {
  const rendered = await openContentBot()
  const [card] = await screen.findAllByRole('button', { name: '打开小程序 收入汇总' })
  if (!card) throw new Error('no card for 收入汇总')
  await rendered.user.click(card)
  return rendered
}

it('orders files and mini apps together by their latest update in the library', async () => {
  const bridge = createDemoBridge()
  const { user } = renderDemoApp({
    ...bridge,
    panel: async (botId) => ({
      ...(await bridge.panel(botId)),
      library: [
        { kind: 'doc', path: 'new.md', writtenAt: Date.now() },
        { kind: 'doc', path: 'old.md', writtenAt: 0 },
      ],
    }),
  })
  await user.click(screen.getByRole('button', { name: /内容运营/ }))
  await user.click(screen.getByRole('button', { name: '展开面板' }))
  const panel = within(screen.getByRole('complementary', { name: 'Bot 详情' }))
  await user.click(panel.getByRole('button', { name: '资料库' }))
  const rows = panel.getAllByRole('button', { name: /\.md|打开小程序/ })
  expect(rows[0]).toHaveAccessibleName(/new\.md/)
  expect(rows[1]).toHaveAccessibleName('打开小程序 收入汇总')
  expect(rows[2]).toHaveAccessibleName('打开小程序 运营日报')
  expect(rows[3]).toHaveAccessibleName(/old\.md/)
})

it('opens a mini app from the library when the old mini apps tab was saved', async () => {
  localStorage.setItem('app:panelTab', JSON.stringify('miniApps'))
  const { user } = await openContentBot()
  await user.click(screen.getByRole('button', { name: '展开面板' }))
  const panel = within(screen.getByRole('complementary', { name: 'Bot 详情' }))
  expect(panel.getByRole('button', { name: '资料库', pressed: true })).toBeVisible()
  await user.click(panel.getByRole('button', { name: '其他文件' }))
  expect(panel.queryByText('收入汇总')).toBeNull()
  await user.click(panel.getByRole('button', { name: '全部' }))
  await user.click(panel.getByRole('button', { name: '打开小程序 收入汇总' }))
  expect(screen.getByRole('region', { name: '收入汇总' })).toBeVisible()
})

async function openMiniApps() {
  const { user, bridge } = await openContentBot()
  const { bot, chat } = strings()
  await user.click(screen.getByRole('button', { name: chat.view.showPanel }))
  const panel = within(screen.getByRole('complementary', { name: bot.panel.details }))
  await user.click(panel.getByRole('button', { name: bot.panel.tabs.library }))
  await user.click(panel.getByRole('button', { name: bot.panel.filters.miniApps }))
  return { user, bridge, panel }
}

it('deletes only the chosen mini app after confirmation without opening it', async () => {
  const { user, bridge, panel } = await openMiniApps()
  const remove = vi.spyOn(bridge, 'deleteMiniApp')
  const { demoApps, miniApp } = strings()
  const name = demoApps.daily.name
  await user.click(panel.getByRole('button', { name: miniApp.tab.deleteApp(name) }))
  const dialog = screen.getByRole('dialog', { name: miniApp.window.deleteTitle(name) })
  expect(screen.queryByRole('region', { name })).toBeNull()
  expect(remove).not.toHaveBeenCalled()
  await user.click(within(dialog).getByRole('button', { name: miniApp.window.delete }))
  expect(remove).toHaveBeenCalledExactlyOnceWith('content', 'daily', { version: 1, dataAt: expect.any(Number) })
  expect(panel.queryByText(name)).toBeNull()
  expect(panel.getByText(demoApps.revenue.name)).toBeVisible()
})

it('closes a deletion confirmation when a new version arrives in the list', async () => {
  const { user, bridge, panel } = await openMiniApps()
  const remove = vi.spyOn(bridge, 'deleteMiniApp')
  const { demoApps, miniApp } = strings()
  const name = demoApps.revenue.name
  await user.click(panel.getByRole('button', { name: miniApp.tab.deleteApp(name) }))
  const dialog = screen.getByRole('dialog', { name: miniApp.window.deleteTitle(name) })
  await act(() => bridge.restoreMiniApp('content', 'revenue', 1))
  await waitFor(() => expect(dialog).not.toBeInTheDocument())
  expect(remove).not.toHaveBeenCalled()
  expect(panel.getByRole('button', { name: /收入汇总\s*v3/ })).toBeVisible()
})

it('closes a deletion confirmation in the window when the data changes', async () => {
  const { user, bridge } = await openRevenueFromChat()
  const remove = vi.spyOn(bridge, 'deleteMiniApp')
  const { demoApps, miniApp } = strings()
  const app = within(screen.getByRole('region', { name: demoApps.revenue.name }))
  await user.click(app.getByRole('button', { name: miniApp.window.more }))
  await user.click(app.getByRole('button', { name: miniApp.sheet.delete }))
  const dialog = screen.getByRole('dialog', { name: miniApp.window.deleteTitle(demoApps.revenue.name) })
  await act(() => bridge.saveMiniAppData('content', 'revenue', { total: 1 }))
  await waitFor(() => expect(dialog).not.toBeInTheDocument())
  expect(remove).not.toHaveBeenCalled()
})

it('shows the deletion error and keeps the mini app open if deletion fails', async () => {
  const { user, bridge, panel } = await openMiniApps()
  vi.spyOn(bridge, 'deleteMiniApp').mockRejectedValue(new Error('offline'))
  const { demoApps, miniApp } = strings()
  const name = demoApps.revenue.name
  await user.click(panel.getByText(name))
  await user.click(panel.getByRole('button', { name: miniApp.tab.deleteApp(name) }))
  const dialog = screen.getByRole('dialog', { name: miniApp.window.deleteTitle(name) })
  await user.click(within(dialog).getByRole('button', { name: miniApp.window.delete }))
  expect(await panel.findByRole('alert')).toHaveTextContent(miniApp.window.deleteFailed('offline'))
  expect(screen.getByRole('region', { name })).toBeVisible()
})

it("lists the bot's mini apps with their versions under the library filter", async () => {
  const { user } = await openContentBot()
  await user.click(screen.getByRole('button', { name: '展开面板' }))
  const panel = screen.getByRole('complementary', { name: 'Bot 详情' })
  expect(within(panel).queryByRole('button', { name: '小程序' })).toBeNull()
  await user.click(within(panel).getByRole('button', { name: '资料库' }))
  await user.click(within(panel).getByRole('button', { name: '小程序' }))
  const list = await within(panel).findByRole('list', { name: '小程序' })
  expect(within(list).getByRole('button', { name: /收入汇总\s*v2/ })).toBeInTheDocument()
  expect(within(list).getByRole('button', { name: /运营日报\s*v1/ })).toBeInTheDocument()
})

it('opens a mini app from its card in the chat, in a window with the capsule buttons', async () => {
  await openRevenueFromChat()
  const window = screen.getByRole('region', { name: '收入汇总' })
  for (const name of ['更多', '收起到浮窗', '关闭']) expect(within(window).getByRole('button', { name })).toBeVisible()
  expect(screen.getByText(/你在看/)).toBeInTheDocument()
})

it('minimizes a mini app to the dock and brings it back from there', async () => {
  const { user } = await openRevenueFromChat()
  await user.click(within(screen.getByRole('region', { name: '收入汇总' })).getByRole('button', { name: '收起到浮窗' }))
  expect(screen.queryByRole('region', { name: '收入汇总' })).not.toBeInTheDocument()

  const dock = screen.getByRole('toolbar', { name: '浮窗' })
  await user.click(within(dock).getByRole('button', { name: /收入汇总 v2，收起了，5 分钟后挂起/ }))
  expect(screen.getByRole('region', { name: '收入汇总' })).toBeInTheDocument()
  expect(within(dock).queryByRole('button', { name: /收入汇总/ })).not.toBeInTheDocument()
})

it('closes a mini app without putting it in the dock', async () => {
  const { user } = await openRevenueFromChat()
  await user.click(within(screen.getByRole('region', { name: '收入汇总' })).getByRole('button', { name: '关闭' }))
  expect(screen.queryByRole('region', { name: '收入汇总' })).not.toBeInTheDocument()
  expect(within(screen.getByRole('toolbar', { name: '浮窗' })).queryAllByRole('button', { name: /收入汇总/ })).toEqual(
    [],
  )
  expect(screen.queryByText(/你在看/)).not.toBeInTheDocument()
})

it('tells the bot which mini app was open when the user wrote', async () => {
  const { user, bridge } = await openRevenueFromChat()
  await user.type(screen.getByRole('textbox', { name: /说点什么/ }), '加一条目标线{enter}')
  await waitFor(async () =>
    expect((await bridge.history('content')).findLast((entry) => entry.kind === 'user')).toMatchObject({
      text: '加一条目标线',
      miniApp: { id: 'revenue', isSentByApp: false },
    }),
  )
})

async function openReport(isRoutine?: boolean) {
  const bridge = createDemoBridge()
  const at = Date.now()
  const user = renderDemoApp({
    ...bridge,
    history: async (botId) =>
      botId === 'content'
        ? [
            {
              seq: 1,
              at,
              kind: 'task-result',
              status: 'done',
              title: '周报',
              isRoutine,
              model: 'task-model',
              taskId: 't1',
              text: 'raw',
            },
            {
              seq: 2,
              at,
              kind: 'bot',
              text: '收入增长。\n\n| 项目 | 金额 |\n| --- | --- |\n| A | 1 |\n| B | 2 |\n| C | 3 |\n| D | 4 |\n| E | 5 |\n\n[收入汇总](app:revenue)',
            },
          ]
        : bridge.history(botId),
  }).user
  await user.click(screen.getByRole('button', { name: /内容运营/ }))
  await screen.findByText('收入增长。')
  return user
}

it('reveals the task model when the result is expanded', async () => {
  const user = await openReport(true)
  const status = screen.getByRole('button', { name: '周报 · 已完成', expanded: false })
  expect(screen.queryByText(/task-model/)).toBeNull()
  await user.click(status)
  await waitFor(() => expect(screen.getByText('任务模型 · task-model')).toBeVisible())
})

it('keeps a routine report compact and reveals the complete table on demand', async () => {
  const user = await openReport(true)
  expect(screen.queryByRole('table')).toBeNull()
  const toggle = screen.getByRole('button', { name: /表格.*5 行/, expanded: false })
  await user.click(toggle)
  await waitFor(() => expect(screen.getByRole('cell', { name: 'E' })).toBeVisible())
  await user.click(toggle)
  expect(screen.queryByRole('table')).toBeNull()
})

it('lets a report from before the task source was recorded open its mini app without a second preview', async () => {
  const user = await openReport()
  expect(screen.queryByRole('button', { name: '打开小程序 收入汇总' })).toBeNull()
  await user.click(screen.getByRole('button', { name: '收入汇总' }))
  expect(await screen.findByRole('region', { name: '收入汇总' })).toBeVisible()
})

it('keeps a directly requested task’s full table and app preview visible', async () => {
  await openReport(false)
  await waitFor(() => expect(screen.getByRole('table')).toBeVisible())
  expect(screen.getByRole('button', { name: '打开小程序 收入汇总' })).toBeVisible()
})
