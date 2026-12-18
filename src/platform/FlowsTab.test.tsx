import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../shared/bot'
import type { Flow } from '../../shared/flow'
import type { AppBridge } from '../../shared/bridge'
import type { SharedFlow, SharedFlowDetail } from '../../shared/platform/sharedFlow'
import { createDemoBridge } from '../demo/demoBridge'
import { FlowsTab } from './FlowsTab'
import { EMPTY_PLATFORM_VIEW, INITIAL_PLATFORM } from './platformState'
import { platformActions } from './usePlatform'

afterEach(cleanup)

const BOT: Bot = { id: 'b1', name: '小秘', shape: 'blob', color: '#1E1E22' }
const AT = '2026-12-17T00:00:00.000Z'
const SHARED: SharedFlow = {
  id: 'sf1',
  authorUserId: 'u-me',
  authorName: '张三',
  name: '周报',
  when: '每周五下午',
  latestVersion: 2,
  latestPublishedAt: AT,
  installCount: 3,
  myVersion: 1,
  status: 'approved',
}
const INSTALLED_AT_V1: SharedFlowDetail = {
  flow: SHARED,
  versions: [
    { flowId: 'sf1', version: 2, steps: ['收集数据', '写摘要'], notes: [], publishedAt: AT },
    { flowId: 'sf1', version: 1, steps: ['收集数据'], notes: [], publishedAt: AT },
  ],
  myInstalls: [{ flowId: 'sf1', version: 1, localBotId: BOT.id, installedAt: AT }],
}
const LOCAL: Flow[] = [
  { id: 'f1', name: '周报', when: '每周五下午', steps: ['收集数据', '写摘要', '发给老板'], notes: [], updatedAt: 0 },
]

function setup(methods: Partial<AppBridge> = {}, me = { userId: 'u-me', name: '张三', role: 'user' as const }) {
  const bridge = {
    ...createDemoBridge(),
    getSharedFlows: vi.fn(async () => [SHARED]),
    getSharedFlow: vi.fn(async () => INSTALLED_AT_V1),
    ...methods,
  }
  const handle = platformActions(bridge, INITIAL_PLATFORM, vi.fn())
  render(
    <FlowsTab
      bridge={bridge}
      platform={{
        ...handle,
        state: {
          ...INITIAL_PLATFORM,
          flows: [SHARED],
          view: { ...EMPTY_PLATFORM_VIEW(), isInstalled: true, me },
        },
      }}
      bots={[BOT]}
      flowsOf={() => LOCAL}
    />,
  )
  return bridge
}

/** 点列表里的那一条，等右侧的详情出来：装给哪个 Bot、发新版本都在详情里。 */
async function openDetail(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /^周报/ }))
  return screen.findByRole('heading', { name: '周报' })
}

describe('FlowsTab', () => {
  it('updates an installed flow to the latest version from its own button, instead of uninstalling it', async () => {
    const user = userEvent.setup()
    const upToDate: SharedFlowDetail = {
      ...INSTALLED_AT_V1,
      flow: { ...SHARED, myVersion: 2 },
      myInstalls: [{ flowId: 'sf1', version: 2, localBotId: BOT.id, installedAt: AT }],
    }
    const bridge = setup({
      installSharedFlow: vi.fn(async () => upToDate),
      uninstallSharedFlow: vi.fn(async () => INSTALLED_AT_V1),
    })
    await openDetail(user)
    await user.click(screen.getByRole('button', { name: '小秘 · 有新版本 v2（当前 v1）→ 更新' }))
    expect(bridge.installSharedFlow).toHaveBeenCalledWith('sf1', 2, BOT.id)
    expect(bridge.uninstallSharedFlow).not.toHaveBeenCalled()
    expect(await screen.findByText('已更新到 v2')).toBeInTheDocument()
  })

  it("publishes the picked local flow as a new version of the user's own flow", async () => {
    const user = userEvent.setup()
    const bridge = setup({ publishFlowVersion: vi.fn(async () => INSTALLED_AT_V1) })
    await openDetail(user)
    await user.click(screen.getByRole('button', { name: '发新版本' }))
    await user.click(screen.getAllByRole('button', { name: '发新版本' })[1])
    expect(bridge.publishFlowVersion).toHaveBeenCalledWith('sf1', BOT.id, 'f1')
    expect(await screen.findByText('已发布 v2')).toBeInTheDocument()
  })

  it('offers no new version of a flow someone else published', async () => {
    const user = userEvent.setup()
    setup({}, { userId: 'u-someone-else', name: '李四', role: 'user' })
    await openDetail(user)
    expect(screen.queryByRole('button', { name: '发新版本' })).not.toBeInTheDocument()
  })
})
