import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../shared/bot'
import type { PlatformView } from '../../shared/platform/view'
import { createDemoBridge } from '../demo/demoBridge'
import { AdmissionWizard } from './AdmissionWizard'
import { EMPTY_PLATFORM_VIEW, INITIAL_PLATFORM } from './platformState'
import { platformActions } from './usePlatform'

afterEach(cleanup)

const bots: Bot[] = [
  { id: 'chief', name: '小刘你', shape: 'blob', color: '#c2185b' },
  { id: 'secretary', name: '秘书Bot', shape: 'blob', color: '#2f6fed' },
  { id: 'analyst', name: '指标日报员', shape: 'onigiri', color: '#1baf7a' },
]
const BUTLER: Bot = { id: 'platform-butler', name: '平台管家', shape: 'bell', color: '#4A8CFF' }
const bioOf = (botId: string) => `职责首句 ${botId}`
const INSTALLED: PlatformView = { ...EMPTY_PLATFORM_VIEW(), isInstalled: true }
/** What the plugin saves at install: the butler on the list, marked as receiving. */
const WITH_BUTLER: PlatformView = {
  ...INSTALLED,
  exposure: [{ localBotId: BUTLER.id, bio: '主人的平台管家', isDefaultReceiving: true }],
  receivingBotId: BUTLER.id,
}

function renderWizard(view: PlatformView = INSTALLED, hasModel = true, list: Bot[] = bots) {
  const bridge = createDemoBridge()
  const apply = vi.spyOn(bridge, 'applyPlatform').mockResolvedValue(INSTALLED)
  const refresh = vi.spyOn(bridge, 'getPlatform').mockResolvedValue(view)
  const onClose = vi.fn()
  const handle = platformActions(bridge, { ...INITIAL_PLATFORM, view }, vi.fn())
  render(<AdmissionWizard platform={handle} bots={list} bioOf={bioOf} hasModel={hasModel} onClose={onClose} />)
  return { apply, refresh, onClose }
}

const chip = (name: string) => screen.getByRole('button', { name })
const radio = (name: string) => screen.getByRole('radio', { name: `由 ${name} 接收不点名的委派` })
const bio = (name: string) => screen.getByRole('textbox', { name: `${name} 的简介` })

describe('AdmissionWizard', () => {
  it('starts from the exposure the plugin saved: at install the butler, marked as receiving', () => {
    renderWizard(WITH_BUTLER, true, [...bots, BUTLER])
    expect(radio('平台管家')).toBeChecked()
    expect(bio('平台管家')).toHaveValue('主人的平台管家')
    expect(chip('小刘你')).toBeInTheDocument()
    expect(screen.queryByText('还没有添加 Bot。从下面挑要给同事看的，至少加一个。')).not.toBeInTheDocument()
  })

  it('keeps the butler receiving when more bots are added on top of it', async () => {
    const user = userEvent.setup()
    renderWizard(WITH_BUTLER, true, [...bots, BUTLER])
    await user.click(chip('秘书Bot'))
    expect(radio('平台管家')).toBeChecked()
    expect(radio('秘书Bot')).not.toBeChecked()
  })

  it('starts with no bot exposed: every bot waits as a chip and submit stays off', () => {
    renderWizard()
    expect(screen.getByRole('heading', { name: '连接' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '暴露给平台的 Bot' })).toBeInTheDocument()
    expect(screen.queryAllByRole('radio')).toHaveLength(0)
    expect(screen.getByText('还没有添加 Bot。从下面挑要给同事看的，至少加一个。')).toBeInTheDocument()
    for (const bot of bots) expect(chip(bot.name)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '提交申请' })).toBeDisabled()
  })

  it('adds a bot from its chip: the first one receives delegations that name no bot, with its duty line as bio', async () => {
    const user = userEvent.setup()
    renderWizard()
    await user.click(chip('指标日报员'))
    expect(radio('指标日报员')).toBeChecked()
    expect(bio('指标日报员')).toHaveValue('职责首句 analyst')
    expect(screen.queryByRole('button', { name: '指标日报员' })).not.toBeInTheDocument()
    expect(chip('小刘你')).toBeInTheDocument()
  })

  it('hands the receiving role on when the receiving bot is removed', async () => {
    const user = userEvent.setup()
    renderWizard()
    await user.click(chip('指标日报员'))
    await user.click(chip('小刘你'))
    expect(radio('指标日报员')).toBeChecked()
    expect(radio('小刘你')).not.toBeChecked()
    await user.click(screen.getByRole('button', { name: '把 指标日报员 移出名单' }))
    expect(radio('小刘你')).toBeChecked()
    expect(screen.queryByRole('radio', { name: '由 指标日报员 接收不点名的委派' })).not.toBeInTheDocument()
    expect(chip('指标日报员')).toBeInTheDocument()
  })

  it('submits the trimmed address and name with the added bots, marking the receiving one', async () => {
    const user = userEvent.setup()
    const { apply } = renderWizard()
    await user.type(screen.getByRole('textbox', { name: '平台地址' }), ' http://localhost:8787 ')
    await user.type(screen.getByRole('textbox', { name: '你的名字' }), ' 张三 ')
    await user.click(chip('指标日报员'))
    await user.click(chip('小刘你'))
    await user.clear(bio('指标日报员'))
    await user.type(bio('指标日报员'), '每天出日报')
    await user.click(radio('小刘你'))
    await user.click(screen.getByRole('button', { name: '提交申请' }))
    expect(apply).toHaveBeenCalledWith({
      serverUrl: 'http://localhost:8787',
      platformUsername: '张三',
      bots: [
        { localBotId: 'chief', bio: '职责首句 chief', isDefaultReceiving: true },
        { localBotId: 'analyst', bio: '每天出日报', isDefaultReceiving: false },
      ],
      receivingBotId: 'chief',
    })
  })

  it('shows why the application failed and keeps what was filled in', async () => {
    const user = userEvent.setup()
    const { apply } = renderWizard()
    apply.mockRejectedValueOnce(new Error('地址连不上'))
    await user.type(screen.getByRole('textbox', { name: '平台地址' }), 'http://localhost:8787')
    await user.type(screen.getByRole('textbox', { name: '你的名字' }), '张三')
    await user.click(chip('秘书Bot'))
    await user.click(screen.getByRole('button', { name: '提交申请' }))
    expect(await screen.findByText('申请失败：地址连不上')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '你的名字' })).toHaveValue('张三')
    expect(radio('秘书Bot')).toBeChecked()
  })

  it('while the application waits for an admin, shows only the waiting note and 重新申请 reads the platform again', async () => {
    const user = userEvent.setup()
    const { refresh } = renderWizard({ ...INSTALLED, admission: 'pending' })
    expect(screen.getByText('申请已提交，等待管理员批准…')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: '平台地址' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '重新申请' }))
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('closes from the header', async () => {
    const user = userEvent.setup()
    const { onClose } = renderWizard()
    await user.click(screen.getByRole('button', { name: '关闭' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('tells to connect a model first only while none is chosen', () => {
    renderWizard(INSTALLED, false)
    expect(screen.getByText('先在设置里接好模型再接入平台：委派要由你的 Bot 用你的模型执行。')).toBeInTheDocument()
    cleanup()
    renderWizard()
    expect(screen.queryByText(/先在设置里接好模型/)).not.toBeInTheDocument()
  })
})
