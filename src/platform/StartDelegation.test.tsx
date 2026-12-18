import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../shared/bot'
import type { Delegation } from '../../shared/platform/delegation'
import type { PlatformView } from '../../shared/platform/view'
import { createDemoBridge } from '../demo/demoBridge'
import { EMPTY_PLATFORM_VIEW } from './platformState'
import { StartDelegation, StartReceivedDelegation } from './StartDelegation'

afterEach(cleanup)

const RECOMMENDED = { botId: 'scout', name: '侦察兵' }
const CANDIDATES = [{ botId: 'analyst', name: '指标日报员' }]

function setup() {
  const bridge = createDemoBridge()
  const assignDelegation = vi.spyOn(bridge, 'assignDelegation').mockResolvedValue(undefined)
  return { bridge, assignDelegation }
}

describe('StartDelegation', () => {
  it('starts nothing until the user clicks 开工, then hands over the recommended bot', async () => {
    const user = userEvent.setup()
    const { bridge, assignDelegation } = setup()
    render(<StartDelegation bridge={bridge} delegationId="d1" recommended={RECOMMENDED} candidates={CANDIDATES} />)
    expect(assignDelegation).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '侦察兵' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: '开工' }))
    expect(assignDelegation).toHaveBeenCalledWith('d1', 'scout')
  })

  it('starts the bot the user picks instead of the recommended one', async () => {
    const user = userEvent.setup()
    const { bridge, assignDelegation } = setup()
    render(<StartDelegation bridge={bridge} delegationId="d1" recommended={RECOMMENDED} candidates={CANDIDATES} />)
    await user.click(screen.getByRole('button', { name: '指标日报员' }))
    expect(screen.getByRole('button', { name: '指标日报员' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '侦察兵' })).toHaveAttribute('aria-pressed', 'false')
    await user.click(screen.getByRole('button', { name: '开工' }))
    expect(assignDelegation).toHaveBeenCalledWith('d1', 'analyst')
  })

  it('shows why it could not start', async () => {
    const user = userEvent.setup()
    const { bridge, assignDelegation } = setup()
    assignDelegation.mockRejectedValueOnce(new Error('这件委派已经路由完了：不用再决定'))
    render(<StartDelegation bridge={bridge} delegationId="d1" recommended={RECOMMENDED} candidates={CANDIDATES} />)
    await user.click(screen.getByRole('button', { name: '开工' }))
    expect(await screen.findByText('这件委派已经路由完了：不用再决定')).toBeInTheDocument()
  })
})

describe('StartReceivedDelegation', () => {
  it('recommends the bot the delegation names and offers the rest of the exposure list', () => {
    const { bridge } = setup()
    const bots: Bot[] = [
      { id: 'scout', name: '侦察兵', shape: 'blob', color: '#123456' },
      { id: 'analyst', name: '指标日报员', shape: 'blob', color: '#654321' },
    ]
    const view: PlatformView = {
      ...EMPTY_PLATFORM_VIEW(),
      receivingBotId: 'scout',
      exposure: [
        { localBotId: 'scout', bio: '', isDefaultReceiving: true },
        { localBotId: 'analyst', bio: '', isDefaultReceiving: false },
      ],
    }
    const delegation: Delegation = {
      id: 'd1',
      orgId: 'o1',
      fromUserId: 'u1',
      fromUserName: '张三',
      toUserId: 'u2',
      toBotId: 'u2:analyst',
      title: '出周报',
      instruction: '整理本周销量',
      attachments: [],
      status: 'accepted',
      createdAt: '2026-12-07T02:00:00.000Z',
    }
    render(<StartReceivedDelegation bridge={bridge} delegation={delegation} bots={bots} view={view} />)
    expect(screen.getByRole('button', { name: '指标日报员' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '侦察兵' })).toHaveAttribute('aria-pressed', 'false')
  })
})
