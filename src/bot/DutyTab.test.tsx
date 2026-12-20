import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { MAIN_BOT } from '../../shared/bot'
import { type Duty, dutyOf } from '../../shared/duty'
import { renderDemoApp } from '../demo/renderDemoApp'
import { EMPTY_THREAD } from '../harnessState'
import { NavigationContext } from '../NavigationContext'
import { AbilitiesContext } from './AbilitiesContext'
import { DutyTab } from './DutyTab'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const panel = () => screen.getByRole('complementary', { name: 'Bot 详情' })
const dialog = () => screen.getByRole('dialog')

async function openPanelOf(name: RegExp) {
  const demo = renderDemoApp()
  await demo.user.click(screen.getByRole('button', { name }))
  await demo.user.click(screen.getByRole('button', { name: '展开面板' }))
  await demo.user.click(within(panel()).getByRole('button', { name: /^Bot 核心/ }))
  return demo
}

it('opens Bot 核心 on the duty: why the bot is there, then what it does and when', async () => {
  await openPanelOf(/发版助理/)
  expect(within(panel()).getByRole('button', { name: /^职责/ })).toHaveAttribute('aria-pressed', 'true')
  const duty = within(panel()).getByRole('button', { name: /^让每个版本都清清楚楚/ })
  expect(duty.textContent).toBe(
    '让每个版本都清清楚楚、没有意外地发出去。发版前整理发版说明，先给你看合并前检查 CI、破坏性改动、提交信息发版当天盯着，有回滚的苗头马上说',
  )
})

it('shows how far the OKR has come while OKR mode is on, and the key results to look at', async () => {
  await openPanelOf(/发版助理/)
  const okr = within(panel()).getByRole('button', { name: /整体进度/ })
  expect(within(okr).getByText('3 个目标 · 6 条 KR')).toBeInTheDocument()
  expect(within(okr).getByText('1 条落后')).toBeInTheDocument()
  expect(within(okr).getByText('1 条有风险')).toBeInTheDocument()
})

it('opens the duty in a dialog with what it does, how, and whose the rest is', async () => {
  const { user } = await openPanelOf(/发版助理/)
  await user.click(within(panel()).getByRole('button', { name: /^让每个版本都清清楚楚/ }))
  const responsibilities = within(dialog()).getByRole('list', { name: '它负责的事' })
  expect(within(responsibilities).getAllByRole('listitem')[0].textContent).toBe(
    '发版前整理发版说明，先给你看从这一版合并的 PR 里整理，存进资料库 release/，你点头才贴出去',
  )
  const boundaries = within(dialog()).getByRole('list', { name: '不归它管' })
  expect(
    within(boundaries)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual(['写新功能归开发自己', '回用户的 issue归Bug 反馈整理'])
})

it('opens a key result from the OKR at a glance, with each report since, newest first', async () => {
  const { user } = await openPanelOf(/发版助理/)
  await user.click(within(panel()).getByRole('button', { name: /整体进度/ }))
  await user.click(within(dialog()).getByRole('button', { name: /^KR1每个版本发版前一天交发版说明v0.8 晚了半天/ }))
  expect(within(dialog()).getByRole('heading', { name: 'KR1 每个版本发版前一天交发版说明' })).toBeInTheDocument()
  const progress = within(dialog()).getByRole('list', { name: '进展' })
  expect(
    within(progress)
      .getAllByRole('listitem')
      .map((item) => item.textContent?.replace(/^\d+月\d+日/, '')),
  ).toEqual([
    'v0.8 晚了半天改为有风险v0.8 的 PR 到发版当天上午才合完，说明下午才交上',
    'v0.7 提前 1 天',
    'v0.6 提前 1 天正常',
  ])
})

it('turns the weekly review off from the OKR at a glance', async () => {
  const { user } = await openPanelOf(/发版助理/)
  await user.click(within(panel()).getByRole('button', { name: /整体进度/ }))
  const review = within(dialog()).getByRole('switch', { name: '每周复盘' })
  expect(review).toHaveAttribute('aria-checked', 'true')
  await user.click(review)
  expect(within(dialog()).getByRole('switch', { name: '每周复盘' })).toHaveAttribute('aria-checked', 'false')
  expect(within(dialog()).getByText('关着。有要改的，它在聊天里随时提')).toBeInTheDocument()
})

const planStarter = '请根据我们之前的对话和你做过的事，直接起草一张职责卡给我确认。'

it('sends only one duty request when the user double-clicks before the reply starts', async () => {
  const { user, bridge } = await openPanelOf(/GitHub 数据日报/)
  const response = Promise.withResolvers<void>()
  const send = vi.spyOn(bridge, 'send').mockReturnValue(response.promise)
  await user.dblClick(within(panel()).getByRole('button', { name: /规划职责/ }))
  expect(send).toHaveBeenCalledOnce()
  expect(within(panel()).getByRole('status')).toHaveTextContent('正在起草职责卡')
  response.resolve()
  expect(await within(panel()).findByRole('button', { name: /规划职责/ })).toBeInTheDocument()
})

it('shows the failure beside the planning button until the user tries again', async () => {
  const { user, bridge } = await openPanelOf(/GitHub 数据日报/)
  vi.spyOn(bridge, 'send').mockRejectedValueOnce(new Error('没有连上模型'))
  const plan = () => within(panel()).getByRole('button', { name: /规划职责/ })
  await user.click(plan())
  expect(await within(panel()).findByRole('alert')).toHaveTextContent('没有连上模型')
  await user.click(plan())
  expect(within(panel()).queryByRole('alert')).not.toBeInTheDocument()
})

it('requests a duty card from the panel without sending or replacing the draft', async () => {
  const { user, bridge } = await openPanelOf(/GitHub 数据日报/)
  const send = vi.spyOn(bridge, 'send')
  const messages = within(screen.getByTestId('messages'))
  await user.click(messages.getAllByRole('button', { name: '回复' })[0])
  await user.type(screen.getByRole('textbox', { name: '回复…' }), '我的草稿')
  await user.upload(screen.getByLabelText('选择附件'), new File(['附件'], '内容.txt', { type: 'text/plain' }))
  expect(within(panel()).getByText('还没定职责')).toBeInTheDocument()
  await user.click(within(panel()).getByRole('button', { name: /规划职责/ }))
  expect(send).toHaveBeenCalledExactlyOnceWith('repo', planStarter, [], null, null)
  expect(screen.getByRole('textbox', { name: '回复…' })).toHaveTextContent('我的草稿')
  expect(screen.getByRole('list', { name: '待发送的附件' })).toHaveTextContent('内容.txt')
})

it('leaves the duty request editable when picked from the plus in the message box', async () => {
  const { user } = await openPanelOf(/GitHub 数据日报/)
  const messageBox = () => screen.getByRole('textbox', { name: /说点什么/ }) // filling it mounts a new one
  await user.click(screen.getByRole('button', { name: '添加' }))
  const menu = screen.getByRole('menu')
  expect(
    within(menu)
      .getAllByRole('menuitem')
      .map((item) => item.textContent),
  ).toEqual(['添加附件', '规划职责', '沉淀流程', '上传技能'])
  await user.click(within(menu).getByRole('menuitem', { name: '规划职责' }))
  expect(messageBox().textContent).toBe(planStarter)
  await user.click(screen.getByRole('button', { name: '添加' }))
  await user.click(screen.getByRole('menuitem', { name: '沉淀流程' }))
  expect(messageBox().textContent).toBe('把刚才这套做法存成流程：')
})

it('opens the pending card from the panel and offers to draft again if declined', async () => {
  const { user } = await openPanelOf(/GitHub 数据日报/)
  await user.click(within(panel()).getByRole('button', { name: /规划职责/ }))
  const card = await within(panel()).findByRole('button', { name: /查看职责卡/ }, { timeout: 3000 })
  expect(card).toHaveTextContent('每天把 GitHub 仓库的动静整理成一页')
  expect(within(panel()).queryByText('还没定职责')).not.toBeInTheDocument()
  expect(within(panel()).queryByRole('button', { name: /规划职责/ })).not.toBeInTheDocument()
  await user.click(card)
  await user.click(within(dialog()).getByRole('button', { name: '先不定' }))
  expect(await within(panel()).findByRole('button', { name: /规划职责/ })).toBeInTheDocument()
})

it('lists the duty the bot proposes once agreed, then drafts its OKR on a second card', async () => {
  const { user } = await openPanelOf(/GitHub 数据日报/)
  const messages = screen.getByTestId('messages')
  await user.click(within(panel()).getByRole('button', { name: /规划职责/ }))
  await user.click(await within(panel()).findByRole('button', { name: /查看职责卡/ }, { timeout: 3000 }))
  await user.click(within(dialog()).getByRole('button', { name: '定下来' }))
  expect(await within(messages).findByText('职责定下来了 · 第 1 版')).toBeInTheDocument()
  expect(within(panel()).getByRole('button', { name: /^每天把 GitHub 仓库的动静整理成一页/ })).toBeInTheDocument()

  await user.click(within(panel()).getByRole('button', { name: /^还没定/ }))
  await user.click(screen.getByRole('button', { name: '发送' }))
  await user.click(await within(messages).findByRole('button', { name: /^职责 · 第 2 版/ }, { timeout: 3000 }))
  await user.click(screen.getByRole('button', { name: /看一看/ }))
  await user.click(within(dialog()).getByRole('button', { name: '定下来' }))
  expect(await within(messages).findByText('职责定下来了 · 第 2 版')).toBeInTheDocument()
  expect(within(panel()).getByRole('button', { name: /整体进度/ })).toHaveTextContent('1 个目标 · 3 条 KR')
})

it('leaves the OKR out while OKR mode is off', () => {
  const duty = { ...dutyOf('写稿'), version: 1 }
  renderDuty(duty, false)
  expect(screen.queryByText('OKR')).not.toBeInTheDocument()
})

it('shows each line of an old one-paragraph instruction as its own paragraph', () => {
  renderDuty(dutyOf('第一段\n\n第二段'), true)
  expect(screen.getByText('第一段')).toBeInTheDocument()
  expect(screen.getByText('第二段')).toBeInTheDocument()
})

function renderDuty(duty: Duty, isOkrOn: boolean) {
  const navigation = {
    openBot: vi.fn(),
    openMessage: vi.fn(),
    openDuty: vi.fn(),
    openFlow: vi.fn(),
    openFlows: vi.fn(),
    openSkill: vi.fn(),
    openSkillFiles: vi.fn(),
    openMiniApp: vi.fn(),
    openTask: vi.fn(),
  }
  const thread = { ...EMPTY_THREAD, panel: { ...EMPTY_THREAD.panel, duty } }
  return render(
    <NavigationContext value={navigation}>
      <AbilitiesContext
        value={{ bot: MAIN_BOT, bots: [MAIN_BOT], thread, isOkrOn, onFill: vi.fn(), onPlanDuty: vi.fn() }}
      >
        <DutyTab />
      </AbilitiesContext>
    </NavigationContext>,
  )
}
