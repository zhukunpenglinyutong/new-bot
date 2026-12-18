import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { platformBotIdOf, type BotCard } from '../shared/platform/botCard'
import type { Delegation } from '../shared/platform/delegation'
import type { DirectoryUser } from '../shared/platform/directory'
import { butlerTools, type PlatformApi } from './platformTools'

const Executable = z.object({
  execute: z.custom<(input: unknown) => Promise<unknown>>((value) => typeof value === 'function'),
})
// the model loop always hands the tool an input object, {} for a tool without arguments
const run = async (tool: unknown, input: unknown = {}) => Executable.parse(tool).execute(input)
const reportOf = (result: unknown) => z.object({ report: z.string() }).parse(result).report
const hintOf = (result: unknown) => z.object({ hint: z.string() }).parse(result).hint

const NO_CAPABILITIES = { mcpServers: [], hasWebSearch: false, flowNames: [] }

const card = (overrides: Partial<BotCard>): BotCard => ({
  platformBotId: platformBotIdOf('u2', 'scout'),
  userId: 'u2',
  userName: '李四',
  localBotId: 'scout',
  name: 'chief',
  shape: 'blob',
  color: '#123456',
  bio: '',
  isDefaultReceiving: false,
  capabilities: NO_CAPABILITIES,
  isOnline: false,
  isEnabled: true,
  clientVersion: '1.0.0',
  status: 'active',
  mountedAt: '2026-12-01T00:00:00.000Z',
  ...overrides,
})
const user = (overrides: Partial<DirectoryUser>): DirectoryUser => ({
  userId: 'u2',
  name: '李四',
  isOnline: false,
  role: 'user',
  cards: [],
  ...overrides,
})
const delegation = (overrides: Partial<Delegation>): Delegation => ({
  id: 'd1',
  orgId: 'o1',
  fromUserId: 'u1',
  fromUserName: '张三',
  toUserId: 'u2',
  title: '出周报',
  instruction: '整理本周销量',
  attachments: [],
  status: 'pending',
  createdAt: '2026-12-07T02:00:00.000Z',
  ...overrides,
})

function setup(overrides: Partial<PlatformApi> = {}) {
  const api: PlatformApi = {
    board: vi.fn(async () => ({ sent: [], received: [] })),
    directory: vi.fn(async () => ({ users: [] })),
    userId: vi.fn(() => 'u1'),
    sendDelegation: vi.fn(async () => delegation({})),
    remind: vi.fn(async () => undefined),
    adminGet: vi.fn(async () => undefined),
    adminPost: vi.fn(async () => undefined),
    ...overrides,
  }
  return { api, tools: butlerTools(api) }
}

const LI_SI = user({
  isOnline: true,
  cards: [
    card({ isDefaultReceiving: true, bio: '用户的主要 Bot 与总管' }),
    card({
      platformBotId: platformBotIdOf('u2', 'analyst'),
      localBotId: 'analyst',
      name: '指标日报员',
      capabilities: { mcpServers: [], hasWebSearch: true, flowNames: ['周报月报生成'] },
    }),
  ],
})
/** The user's own entry, as the platform's directory answers it to the butler. */
const ME = user({
  userId: 'u1',
  name: '我自己',
  cards: [card({ userId: 'u1', platformBotId: platformBotIdOf('u1', 'chief') })],
})

describe('butlerTools', () => {
  it('my_delegations lists both sides, saying who is on the other end, with the counts by status', async () => {
    const { tools } = setup({
      board: async () => ({
        sent: [
          delegation({
            status: 'running',
            executorBotName: '指标日报员',
            deadlineAt: '2026-12-08T10:00:00.000Z',
          }),
        ],
        received: [delegation({ id: 'd2', fromUserName: '王五', status: 'completed', resultText: '做完了' })],
      }),
      directory: async () => ({ users: [user({}), user({ userId: 'u3', name: '王五' })] }),
    })
    const result = await run(tools.my_delegations)
    const report = reportOf(result)
    expect(report).toContain('我发出的（1）\n- [d1] 出周报（进行中；发给 李四；执行：指标日报员；截止 12-08 18:00）')
    expect(report).toContain('我收到的（1）\n- [d2] 出周报（已交付，等验收；来自 王五；结论：做完了）')
    expect(result).toMatchObject({ counts: { sent: { running: 1 }, received: { completed: 1 } } })
  })

  it('my_delegations narrows to one side and one status when asked', async () => {
    const { tools } = setup({
      board: async () => ({
        sent: [delegation({ id: 'd1', status: 'running' }), delegation({ id: 'd2', status: 'approved' })],
        received: [delegation({ id: 'd3', status: 'pending' })],
      }),
    })
    const report = reportOf(await run(tools.my_delegations, { box: 'sent', status: 'running' }))
    expect(report).toContain('[d1]')
    expect(report).not.toContain('[d2]')
    expect(report).not.toContain('我收到的')
  })

  it('my_delegations says an empty side is empty, and points received ones still waiting at the 开工 button', async () => {
    const { tools } = setup({ board: async () => ({ sent: [], received: [delegation({ status: 'pending' })] }) })
    const result = await run(tools.my_delegations)
    expect(reportOf(result)).toContain('我发出的（0）\n（无）')
    expect(hintOf(result)).toContain('收到的委派还没开工时是在等用户点「开工」')
  })

  it('my_delegations also points at the waiting ones the platform counts as accepted', async () => {
    const waiting = delegation({ status: 'accepted', statusText: '等接收方确认' })
    const { tools } = setup({ board: async () => ({ sent: [], received: [waiting] }) })
    expect(hintOf(await run(tools.my_delegations))).toContain('等用户点「开工」')
    const running = delegation({ status: 'running', executorBotId: 'u1:scout' })
    const { tools: started } = setup({ board: async () => ({ sent: [], received: [running] }) })
    expect(hintOf(await run(started.my_delegations))).not.toContain('等用户点「开工」')
  })

  it('lookup_directory lists who is on the platform, online or not, with their bots and the receiving one marked', async () => {
    const { tools } = setup({
      directory: async () => ({ users: [ME, LI_SI, user({ userId: 'u3', name: '王五', role: 'admin' })] }),
    })
    const result = await run(tools.lookup_directory)
    const report = reportOf(result)
    expect(report).not.toContain('我自己')
    expect(report).toContain(
      '- 李四（在线）userId: u2\n  - Bot「chief」platformBotId: u2:scout（接收 Bot）；简介：用户的主要 Bot 与总管',
    )
    expect(report).toContain('  - Bot「指标日报员」platformBotId: u2:analyst，可联网搜索，流程：周报月报生成')
    expect(report).toContain('- 王五（离线，管理员）userId: u3\n  （没有暴露 Bot）')
    expect(result).toMatchObject({ online: 1 })
  })

  it('lookup_directory leaves the user out even when the keyword matches them, and says so', async () => {
    const { tools } = setup({ directory: async () => ({ users: [ME, LI_SI] }) })
    expect(reportOf(await run(tools.lookup_directory, { keyword: '我' }))).toBe('名录里没有匹配的人')
  })

  it('lookup_directory filters by a person’s name or a bot’s name, and says when nobody matches', async () => {
    const { tools } = setup({ directory: async () => ({ users: [LI_SI, user({ userId: 'u3', name: '王五' })] }) })
    const byBot = reportOf(await run(tools.lookup_directory, { keyword: '日报' }))
    expect(byBot).toContain('李四')
    expect(byBot).not.toContain('王五')
    expect(reportOf(await run(tools.lookup_directory, { keyword: '王' }))).toContain('王五')
    expect(reportOf(await run(tools.lookup_directory, { keyword: '赵六' }))).toBe('名录里没有匹配的人')
  })

  it('send_delegation first asks the user, naming the recipient, the bot and the deadline, and sends nothing', async () => {
    const { tools, api } = setup({ directory: async () => ({ users: [LI_SI] }) })
    const ask = await run(tools.send_delegation, {
      toUserId: 'u2',
      toBotId: 'u2:scout',
      title: '出周报',
      instruction: '整理本周销量',
      deadlineHours: 48,
      confirmed: false,
    })
    expect(api.sendDelegation).not.toHaveBeenCalled()
    expect(ask).toMatchObject({
      confirmation:
        '要发给 李四的「chief」一件委派：\n标题：出周报\n要求：整理本周销量\n截止：48 小时内\n发出后对方会收到并开始处理，发吗？',
    })
  })

  it('send_delegation refuses the user’s own card before asking anything', async () => {
    const { tools, api } = setup({ directory: async () => ({ users: [ME] }) })
    await expect(
      run(tools.send_delegation, {
        toUserId: 'u1',
        title: '出周报',
        instruction: '整理本周销量',
        confirmed: false,
      }),
    ).rejects.toThrow('这是用户自己的名片：委派是发给同事的，不能发给自己')
    expect(api.sendDelegation).not.toHaveBeenCalled()
  })

  it('send_delegation sends once confirmed, turning the hours into a deadline', async () => {
    const { tools, api } = setup()
    const result = await run(tools.send_delegation, {
      toUserId: 'u2',
      toBotId: 'u2:analyst',
      title: '出周报',
      instruction: '整理本周销量',
      deadlineHours: 12,
      confirmed: true,
    })
    const draft = vi.mocked(api.sendDelegation).mock.lastCall?.[0]
    expect(draft).toMatchObject({ toUserId: 'u2', toBotId: 'u2:analyst', title: '出周报', instruction: '整理本周销量' })
    const hoursLeft =
      (Date.parse(z.object({ deadlineAt: z.string() }).parse(draft).deadlineAt) - Date.now()) / 3_600_000
    expect(hoursLeft).toBeGreaterThan(11.99)
    expect(hoursLeft).toBeLessThanOrEqual(12)
    expect(result).toMatchObject({ sent: 'd1', status: 'pending' })
  })

  it('send_delegation leaves the bot and the deadline to the receiver when not given', async () => {
    const { tools, api } = setup()
    await run(tools.send_delegation, {
      toUserId: 'u2',
      title: '出周报',
      instruction: '整理本周销量',
      confirmed: true,
    })
    expect(api.sendDelegation).toHaveBeenCalledWith({
      toUserId: 'u2',
      toBotId: null,
      title: '出周报',
      instruction: '整理本周销量',
      deadlineAt: null,
    })
  })

  it('remind_delegation nudges one delegation', async () => {
    const { tools, api } = setup()
    expect(await run(tools.remind_delegation, { delegationId: 'd1' })).toEqual({ reminded: 'd1' })
    expect(api.remind).toHaveBeenCalledWith('d1')
  })
})
