import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAIN_BOT, secretary } from '../shared/bot'
import { type HarnessEvent, type McpConfigView, type AppBridge, type TaskView } from '../shared/bridge'
import { BYTES_PER_MB, DEFAULT_LIMITS, type Limits, MESSAGE_MAX_CHARS } from '../shared/limits'
import type { ModelServicesView } from '../shared/modelServices'
import { strings } from '../shared/strings'
import { TIMEZONE } from '../shared/timezone'
import type { UsageView } from '../shared/usage'
import { App } from './App'
import { DEMO_SIDEBAR } from './demo/demoData'
import { renderDemoApp } from './demo/renderDemoApp'
import { RELEASES } from './settings/releases'
import { dutyOf } from '../shared/duty'

describe('App on the demo bridge', () => {
  it('shows the chief thread by default', async () => {
    renderDemoApp()
    expect(screen.getByRole('textbox', { name: '跟 小满 说点什么' })).toBeInTheDocument()
    expect(await screen.findByText('可以')).toBeInTheDocument()
  })

  it('switches bot from the sidebar', async () => {
    const { user } = renderDemoApp()
    await user.click(screen.getByRole('button', { name: /健身教练/ }))
    expect(screen.getByRole('textbox', { name: '跟 健身教练 说点什么' })).toBeInTheDocument()
    expect(await screen.findByText('最新进展怎么样？')).toBeInTheDocument()
    expect(screen.queryByText('可以')).not.toBeInTheDocument()
  })

  it('renders sent text literally and then auto-replies', async () => {
    const { user } = renderDemoApp()
    const input = screen.getByRole('textbox', { name: '跟 小满 说点什么' })
    await user.type(input, '<img src=x onerror=alert(1)>{enter}')
    const list = screen.getByTestId('messages')
    expect(within(list).getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument()
    expect(list.querySelector('img')).toBeNull()
    expect(input).toBeEmptyDOMElement()
    expect(await screen.findByText(/收到，已记录/, undefined, { timeout: 3000 })).toBeInTheDocument()
  })

  it('ignores blank messages', async () => {
    const { user } = renderDemoApp()
    await screen.findByText('可以') // the history has loaded
    const before = screen.getByTestId('messages').children.length
    await user.type(screen.getByRole('textbox', { name: /说点什么/ }), '   {enter}')
    expect(screen.getByTestId('messages').children.length).toBe(before)
  })

  it('restores selection, sidebar and panel after a reload', async () => {
    const { user, unmount } = renderDemoApp()
    await user.click(screen.getByRole('button', { name: '展开面板' }))
    await user.click(screen.getByRole('button', { name: '收起侧边栏' }))
    await user.click(screen.getByRole('button', { name: '健身教练' }))
    unmount()

    renderDemoApp()
    expect(screen.getByRole('textbox', { name: '跟 健身教练 说点什么' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '展开侧边栏' })).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'Bot 详情' })).toBeInTheDocument()
  })

  it('keeps the old selection and saves it under the new key after upgrading', () => {
    localStorage.setItem('nengyongbot:botId', '"fitness"')
    renderDemoApp()
    expect(screen.getByRole('textbox', { name: '跟 健身教练 说点什么' })).toBeInTheDocument()
    expect(localStorage.getItem('app:botId')).toBe('"fitness"')
  })

  it('prefers a newer selection to one left over from the old version', () => {
    localStorage.setItem('nengyongbot:botId', '"chief"')
    localStorage.setItem('app:botId', '"fitness"')
    renderDemoApp()
    expect(screen.getByRole('textbox', { name: '跟 健身教练 说点什么' })).toBeInTheDocument()
  })

  it('falls back to defaults when stored state is corrupted or stale', () => {
    localStorage.setItem('app:botId', '"deleted-bot"')
    localStorage.setItem('app:sidebarWidth', '99999')
    localStorage.setItem('app:sidebarCollapsed', '{not json')
    renderDemoApp()
    expect(screen.getByRole('textbox', { name: '跟 小满 说点什么' })).toBeInTheDocument()
    expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', '392')
  })

  it('narrows a wide panel so the chat keeps its room when the sidebar expands or the window shrinks', async () => {
    localStorage.setItem('app:panelOpen', 'true')
    localStorage.setItem('app:panelWidth', '900')
    localStorage.setItem('app:sidebarCollapsed', 'true')
    const { user } = renderDemoApp()
    const panelWidth = () => screen.getByRole('separator', { name: '调整详情面板宽度' }).getAttribute('aria-valuenow')
    expect(panelWidth()).toBe(String(window.innerWidth - 92 - 440))

    await user.click(screen.getByRole('button', { name: '展开侧边栏' }))
    expect(panelWidth()).toBe(String(Math.max(336, window.innerWidth - 60 - 288 - 440)))

    const { innerWidth } = window
    window.innerWidth = 1600
    act(() => window.dispatchEvent(new Event('resize')))
    expect(panelWidth()).toBe('812')
    window.innerWidth = innerWidth
  })

  it('avatar reacts: thinking while the reply is pending, happy when it lands, then idle', async () => {
    const { user } = renderDemoApp()
    const avatarStates = () =>
      [...document.querySelectorAll('[data-activity]')]
        .filter((el) => el.closest('button')?.textContent?.includes('小满'))
        .map((el) => el.getAttribute('data-activity'))
    expect(new Set(avatarStates())).toEqual(new Set(['idle']))

    await user.type(screen.getByRole('textbox', { name: /说点什么/ }), '在吗{enter}')
    expect(new Set(avatarStates())).toEqual(new Set(['thinking']))
    // other bots are unaffected
    expect(screen.getByRole('button', { name: /健身教练/ }).querySelector('[data-activity]')).toHaveAttribute(
      'data-activity',
      'idle',
    )

    await waitFor(() => expect(new Set(avatarStates())).toEqual(new Set(['happy'])), { timeout: 3000 })
    await waitFor(() => expect(new Set(avatarStates())).toEqual(new Set(['idle'])), { timeout: 3000 })
  })

  it('shows an attached image in the thread after sending it', async () => {
    const { user } = renderDemoApp()
    await user.upload(
      screen.getByLabelText('选择附件'),
      new File([new Uint8Array([1])], '截图.png', { type: 'image/png' }),
    )
    await user.type(screen.getByRole('textbox', { name: /说点什么/ }), '看看这张{enter}')
    const list = screen.getByTestId('messages')
    expect(await within(list).findByRole('img', { name: '截图.png' })).toBeInTheDocument()
    expect(within(list).getByText('看看这张')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: '待发送的附件' })).not.toBeInTheDocument()
  })

  it('has no account footer', () => {
    renderDemoApp()
    expect(screen.queryByText('连接应用')).not.toBeInTheDocument()
  })
})

const EMPTY_USAGE: UsageView = { today: 20_000, hour: 12, since: null, records: [], prices: [], botNames: {} }
const EMPTY_MCP: McpConfigView = { problem: null, servers: [] }

const listeners = new Set<(e: HarnessEvent) => void>()
const emit = (...events: HarnessEvent[]) =>
  act(() => {
    for (const event of events) listeners.forEach((listener) => listener(event))
  })

const CONNECTED: ModelServicesView = {
  accounts: [
    { id: 'deepseek', service: 'deepseek', name: 'DeepSeek', baseURL: 'https://api.deepseek.com', keyHint: '••••7890' },
  ],
  chat: { accountId: 'deepseek', model: 'deepseek-flash' },
  searchProvider: 'deepseek',
  tavily: null,
}
const NOTHING_CONNECTED: ModelServicesView = { accounts: [], chat: null, searchProvider: null, tavily: null }
const NO_MODELS = { main: null, chat: null, tasks: null }

function fakeBridge(hasModel = true): AppBridge {
  return {
    isMac: false,
    getLanguage: vi.fn(async () => 'zh' as const),
    setLanguage: vi.fn(async () => {}),
    getOkrMode: vi.fn(async () => false),
    setOkrMode: vi.fn(async () => {}),
    send: vi.fn(async () => {}),
    attachmentUrl: (path) => `attachment:${path}`,
    miniAppUrl: (botId, miniAppId, version) => `mini-app:${botId}/${miniAppId}/${version}`,
    askFromMiniApp: vi.fn(async () => {}),
    saveMiniAppData: vi.fn(async () => {}),
    restoreMiniApp: vi.fn(async () => {}),
    deleteMiniApp: vi.fn(async () => {}),
    miniAppHtml: vi.fn(async () => ''),
    history: vi.fn(async () => []),
    taskConclusion: vi.fn(async () => ''),
    searchChats: vi.fn(async () => ({ groups: [], elapsedMs: 0 })),
    deleteMessages: vi.fn(async (botId: string, seqs: number[]) => {
      for (const listener of listeners)
        listener({ kind: 'deleted', botId, seqs, count: 0, preview: { reply: '', lastAt: null } })
    }),
    previews: vi.fn(async () => ({ repo: { reply: '明天 **10 点** 开会，见 [CEO](bot:chief)', lastAt: Date.now() } })),
    panel: vi.fn(async () => ({
      duty: dutyOf(''),
      routines: [],
      flows: [],
      skills: [],
      miniApps: [],
      library: [],
      tasks: [],
      models: NO_MODELS,
    })),
    tasksAndRoutines: vi.fn(async () => ({})),
    decisionCounts: vi.fn(async () => ({})),
    context: vi.fn(async () => null),
    setDebug: vi.fn(async () => {}),
    setRoutineEnabled: vi.fn(async () => {}),
    openLibraryItem: vi.fn(async () => {}),
    revealLibraryItem: vi.fn(async () => {}),
    readLibraryFile: vi.fn(async (path: string) => ({ path, text: '', modifiedAt: 0 })),
    saveLibraryFile: vi.fn(async () => ({ kind: 'changed' as const })),
    libraryVersions: vi.fn(async () => []),
    stopReply: vi.fn(async () => {}),
    stopTask: vi.fn(async () => {}),
    amendTask: vi.fn(async () => {}),
    taskProcess: vi.fn(async () => null),
    answerSkillOffer: vi.fn(async () => {}),
    answerDutyOffer: vi.fn(async () => {}),
    setDutyReview: vi.fn(async () => {}),
    ignoreAsk: vi.fn(async () => {}),
    uploadSkill: vi.fn(async () => null),
    answerSkillUpload: vi.fn(async () => {}),
    removeSkills: vi.fn(async () => {}),
    skillFiles: vi.fn(async () => []),
    skillFile: vi.fn(async () => null),
    revealSkill: vi.fn(async () => {}),
    getSidebar: vi.fn(async () => null),
    needsOnboarding: vi.fn(async () => false),
    saveSidebar: vi.fn(async () => []),
    deleteBot: vi.fn(async () => {}),
    openRepository: vi.fn(async () => {}),
    getDataDir: vi.fn(async () => '/Users/me/.new-bot/data'),
    openDataDir: vi.fn(async () => {}),
    moveDataDir: vi.fn(async () => {}),
    exportData: vi.fn(async () => '/Users/me/Desktop/NewBot 备份 2026-11-18 2305'),
    importData: vi.fn(async () => {}),
    getBackup: vi.fn(async () => ({
      localDir: '/Users/me/.new-bot/backups',
      local: { lastAt: null, failure: null },
      targets: [],
      hasPassword: false,
      progress: null,
    })),
    runBackup: vi.fn(async () => {}),
    openBackupDir: vi.fn(async () => {}),
    moveBackupDir: vi.fn(async () => null),
    saveBackupTarget: vi.fn(async () => ({ kind: 'needs-password' as const, isNew: true })),
    removeBackupTarget: vi.fn(),
    pauseBackupTarget: vi.fn(),
    changeBackupPassword: vi.fn(async () => {}),
    backupSnapshots: vi.fn(async () => []),
    restoreBackup: vi.fn(async () => {}),
    getCustomPrompt: vi.fn(async () => ''),
    setCustomPrompt: vi.fn(async () => {}),
    setBotModel: vi.fn(async () => {}),
    getModelServices: vi.fn(async () => (hasModel ? CONNECTED : NOTHING_CONNECTED)),
    listModels: vi.fn(async () => ['deepseek-flash', 'deepseek-pro']),
    previewAccount: vi.fn(async () => ['deepseek-flash']),
    testAccount: vi.fn(async () => null),
    saveAccount: vi.fn(async () => CONNECTED),
    removeAccount: vi.fn(async () => NOTHING_CONNECTED),
    setChatModel: vi.fn(async () => CONNECTED),
    setSearchProvider: vi.fn(async () => CONNECTED),
    saveTavily: vi.fn(async () => CONNECTED),
    removeTavily: vi.fn(async () => CONNECTED),
    getCodingAgents: vi.fn(async () => []),
    setCodingAgentAdded: vi.fn(async () => []),
    getCliTools: vi.fn(async () => []),
    setCliToolAdded: vi.fn(async () => []),
    getMcpConfig: vi.fn(async () => EMPTY_MCP),
    addMcpServers: vi.fn(async () => EMPTY_MCP),
    removeMcpServer: vi.fn(async () => EMPTY_MCP),
    reconnectMcpServer: vi.fn(async () => EMPTY_MCP),
    loginMcpServer: vi.fn(async () => EMPTY_MCP),
    cancelMcpLogin: vi.fn(async () => {}),
    getLimits: vi.fn(async () => DEFAULT_LIMITS),
    setLimits: vi.fn(async (limits: Limits) => limits),
    usage: vi.fn(async () => EMPTY_USAGE),
    setModelPrice: vi.fn(async () => EMPTY_USAGE),
    onboard: vi.fn(async () => []),
    getDevices: vi.fn(async () => ({ isLanOn: false, address: null, error: null, devices: [] })),
    setLanAccess: vi.fn(async () => ({ isLanOn: true, address: 'http://192.168.1.23:4317', error: null, devices: [] })),
    removeDevice: vi.fn(async () => ({ isLanOn: true, address: 'http://192.168.1.23:4317', error: null, devices: [] })),
    answerPairing: vi.fn(async () => {}),
    checkForUpdate: vi.fn(async () => ({ version: '1.0.0-beta.1', date: '2026-11-23T00:00:00.000Z', isNewer: false })),
    installUpdate: vi.fn(async () => {}),
    onEvent: (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
  }
}

const stamp = (seq: number, at = Date.now()) => ({ seq, at })
// the app counts every bot as seen when it starts: a failure must come later to be news
const afterAMoment = () => new Promise((resolve) => setTimeout(resolve, 5))
const failedTask = (): TaskView => ({
  id: 'digest',
  title: '整理反馈',
  status: 'failed',
  statusText: '',
  createdAt: Date.now() - 60_000,
  endedAt: Date.now(),
  requestedBy: null,
  isRoutine: true,
  failureReason: '连不上 GitHub',
})

let bridge: AppBridge
const renderApp = () => render(<App bridge={bridge} initialSidebar={DEMO_SIDEBAR} />)

beforeEach(() => {
  bridge = fakeBridge()
})
afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.useRealTimers()
})

describe('App on a scripted bridge', () => {
  it('previews a Windows image outside the library only after the user picks it, without sending it', async () => {
    const user = userEvent.setup()
    const pick = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValue({ name: '原图.png', data: new Uint8Array([1]) })
    bridge.pickChatImage = pick
    renderApp()
    const text = '![本地图片](E:\\project\\-AI-\\生图专用\\generated-images\\20261222-220234.png)'
    await emit({ kind: 'entry', botId: 'chief', entry: { ...stamp(1), kind: 'bot', text } })
    const image = screen.getByRole('img', { name: '本地图片' })
    const path = 'E:/project/-AI-/生图专用/generated-images/20261222-220234.png'
    expect(image).toHaveAttribute('src', `attachment:${path}`)
    fireEvent.error(image)
    expect(pick).not.toHaveBeenCalled()
    const choose = () => screen.getByRole('button', { name: '选择本地图片' })
    await user.click(choose())
    expect(pick).toHaveBeenCalledWith(path)
    expect(screen.queryByRole('img', { name: '本地图片' })).toBeNull()
    await user.click(choose())
    expect(await screen.findByRole('img', { name: '原图.png' })).toHaveAttribute('src', 'blob:test')
    await user.click(screen.getByRole('button', { name: '查看 原图.png' }))
    const preview = screen.getByRole('dialog', { name: '原图.png' })
    expect(within(preview).getByRole('img')).toHaveAttribute('src', 'blob:test')
    expect(bridge.send).not.toHaveBeenCalled()
  })

  it('offers another choice when the selected file cannot be decoded as an image', async () => {
    const user = userEvent.setup()
    bridge.pickChatImage = async () => ({ name: '损坏.png', data: new Uint8Array([1]) })
    renderApp()
    await emit({ kind: 'entry', botId: 'chief', entry: { ...stamp(1), kind: 'bot', text: '![照片](/tmp/图.png)' } })
    fireEvent.error(screen.getByRole('img', { name: '照片' }))
    await user.click(screen.getByRole('button', { name: '选择本地图片' }))
    fireEvent.error(await screen.findByRole('img', { name: '损坏.png' }))
    expect(screen.getByRole('alert')).toHaveTextContent('无法显示「损坏.png」')
    expect(screen.getByRole('button', { name: '选择本地图片' })).toBeEnabled()
  })

  it('sends through the bridge and renders streamed and committed replies as markdown', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.type(screen.getByRole('textbox', { name: '跟 小满 说点什么' }), '你好{enter}')
    expect(bridge.send).toHaveBeenCalledWith('chief', '你好', [], null, null)

    await emit({ kind: 'entry', botId: 'chief', entry: { ...stamp(1), kind: 'user', text: '你好' } })
    await emit({ kind: 'streaming', botId: 'chief', text: '正在' })
    const list = screen.getByTestId('messages')
    expect(within(list).getByText('正在')).toBeInTheDocument()
    await emit({ kind: 'streaming', botId: 'chief', text: '正在写' })
    expect(within(list).getByText('正在写')).toBeInTheDocument()

    await emit({ kind: 'streaming', botId: 'chief', text: '' })
    await emit({
      kind: 'entry',
      botId: 'chief',
      entry: { ...stamp(2), kind: 'bot', text: '**已完成**，交给 [秘书](bot:secretary)' },
    })
    expect(within(list).queryByText('正在写')).not.toBeInTheDocument()
    expect(within(list).getByText('已完成').tagName).toBe('STRONG')
    expect(within(list).getByText('秘书Bot')).toBeInTheDocument() // mention resolved to the bot's current name

    await emit({
      kind: 'entry',
      botId: 'chief',
      entry: { ...stamp(3), kind: 'bot', text: '我先建 [健身教练](bot) 再说' },
    })
    expect(within(list).getByText('健身教练').closest('a')).toBeNull() // id-less mention resolved by name, not a link
  })

  it('ends a streamed reply whose start and end arrive before the window renders', async () => {
    renderApp()
    await act(() =>
      listeners.forEach((listener) => {
        listener({ kind: 'streaming', botId: 'chief', text: '正在' })
        listener({ kind: 'streaming', botId: 'chief', text: '' })
      }),
    )
    expect(within(screen.getByTestId('messages')).queryByText('正在')).not.toBeInTheDocument()
  })

  it('opens the mentioned bot when its mention in a reply is clicked', async () => {
    const user = userEvent.setup()
    renderApp()
    await emit({
      kind: 'entry',
      botId: 'chief',
      entry: { ...stamp(1), kind: 'bot', text: '交给 [秘书](bot:secretary)' },
    })
    await user.click(within(screen.getByTestId('messages')).getByRole('button', { name: '秘书Bot' }))
    expect(screen.getByRole('textbox', { name: '跟 秘书Bot 说点什么' })).toBeInTheDocument()
  })

  it('goes back to the chat a mention was clicked in', async () => {
    const user = userEvent.setup()
    renderApp()
    await emit({
      kind: 'entry',
      botId: 'chief',
      entry: { ...stamp(1), kind: 'bot', text: '交给 [秘书](bot:secretary)' },
    })
    await user.click(within(screen.getByTestId('messages')).getByRole('button', { name: '秘书Bot' }))
    await user.click(screen.getByRole('button', { name: '返回 小满' }))
    expect(screen.getByRole('textbox', { name: '跟 小满 说点什么' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^返回/ })).not.toBeInTheDocument()
  })

  it('offers no way back once another bot was opened in between', async () => {
    const user = userEvent.setup()
    renderApp()
    await emit({
      kind: 'entry',
      botId: 'chief',
      entry: { ...stamp(1), kind: 'bot', text: '交给 [秘书](bot:secretary)' },
    })
    await user.click(within(screen.getByTestId('messages')).getByRole('button', { name: '秘书Bot' }))
    const pinned = screen.getByRole('group', { name: '置顶区' })
    await user.click(within(pinned).getByRole('button', { name: /小满/ }))
    await user.click(within(pinned).getByRole('button', { name: /秘书Bot/ }))
    expect(screen.getByRole('textbox', { name: '跟 秘书Bot 说点什么' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^返回/ })).not.toBeInTheDocument()
  })

  it('adds a bot the harness created to the sidebar and saves the sidebar', async () => {
    renderApp()
    const created = { id: 'bxyz1', name: '周报助手', shape: 'bell', color: '#F0468C' } as const
    await emit({ kind: 'bot-created', bot: created })
    expect(screen.getByRole('button', { name: /周报助手/ })).toBeInTheDocument()
    expect(vi.mocked(bridge.saveSidebar).mock.calls.at(-1)?.[0].bots).toContainEqual(created)
  })

  it('renames a bot in the sidebar when the harness renames it, and saves the sidebar', async () => {
    renderApp()
    await emit({ kind: 'bot-renamed', botId: 'secretary', name: '灵感记录' })
    expect(screen.getAllByRole('button', { name: /灵感记录/ })).not.toHaveLength(0)
    const saved = vi.mocked(bridge.saveSidebar).mock.calls.at(-1)?.[0].bots
    expect(saved?.find((bot) => bot.id === 'secretary')?.name).toBe('灵感记录')
  })

  it('moves a bot into a new section when the harness moves it, and saves the sidebar', async () => {
    renderApp()
    await emit({ kind: 'bot-moved', botId: 'secretary', section: { id: 'sOps', name: '运营团队' } })
    expect(screen.getByText('运营团队')).toBeInTheDocument()
    const saved = vi.mocked(bridge.saveSidebar).mock.calls.at(-1)?.[0]
    expect([saved?.sections.at(-1)?.name, saved?.placement.secretary]).toEqual(['运营团队', 'sOps'])
  })

  it('does not flag a task that failed while its chat was open once the user moves on', async () => {
    const user = userEvent.setup()
    renderApp()
    await afterAMoment()
    await emit({ kind: 'tasks', botId: 'chief', tasks: [failedTask()] })
    const pinned = screen.getByRole('group', { name: '置顶区' })
    await user.click(within(pinned).getByRole('button', { name: /秘书Bot/ }))
    expect(
      within(within(pinned).getByRole('button', { name: /小满/ })).queryByRole('img', { name: '没跑成' }),
    ).toBeNull()
  })

  it('lists a reply in progress on the card of a bot whose task failed', async () => {
    const user = userEvent.setup()
    renderApp()
    await afterAMoment()
    await emit({ kind: 'tasks', botId: 'secretary', tasks: [failedTask()] })
    await emit({ kind: 'busy', botId: 'secretary', busy: true, runId: 'r1' })
    await user.hover(within(screen.getByRole('group', { name: '置顶区' })).getByRole('button', { name: /秘书Bot/ }))
    expect(within(await screen.findByRole('tooltip')).getByText('回复中')).toBeInTheDocument()
  })

  it('marks a bot unread when it replies while another bot is open', async () => {
    renderApp()
    await emit({ kind: 'entry', botId: 'secretary', entry: { ...stamp(1), kind: 'bot', text: '提醒已设好' } })
    const pinned = screen.getByRole('group', { name: '置顶区' })
    expect(within(within(pinned).getByRole('button', { name: /秘书Bot/ })).getByLabelText('未读')).toBeInTheDocument()
  })

  it('counts the unread replies of a bot once there is more than one', async () => {
    renderApp()
    await emit({ kind: 'entry', botId: 'secretary', entry: { ...stamp(1), kind: 'bot', text: '提醒已设好' } })
    await emit({ kind: 'entry', botId: 'secretary', entry: { ...stamp(2), kind: 'bot', text: '明早九点叫你' } })
    const pinned = screen.getByRole('group', { name: '置顶区' })
    expect(
      within(within(pinned).getByRole('button', { name: /秘书Bot/ })).getByLabelText('2 条未读'),
    ).toHaveTextContent('2')
  })

  it('opens the bot whose system notification was clicked and clears its unread mark', async () => {
    renderApp()
    await emit({ kind: 'entry', botId: 'secretary', entry: { ...stamp(1), kind: 'bot', text: '提醒已设好' } })
    await emit({ kind: 'open-bot', botId: 'secretary' })
    expect(screen.getByRole('textbox', { name: '跟 秘书Bot 说点什么' })).toBeInTheDocument()
    expect(screen.queryByLabelText('未读')).not.toBeInTheDocument()
  })

  it('keeps an unfinished prompt with its bot across notification clicks until discarded', async () => {
    const user = userEvent.setup()
    renderApp()
    const editPrompt = async (name: string) =>
      user.click(await screen.findByRole('button', { name: `编辑${name}的自定义提示词` }))
    const field = () => screen.getByRole('textbox', { name: '自定义提示词' })
    await user.click(screen.getByRole('button', { name: '展开面板' }))
    await user.click(screen.getByRole('button', { name: '自定义' }))
    await editPrompt('小满')
    await user.type(field(), '先列出结论')
    await emit({ kind: 'open-bot', botId: 'secretary' })
    await editPrompt('秘书Bot')
    expect(field()).toHaveValue('')
    await emit({ kind: 'open-bot', botId: 'chief' })
    await editPrompt('小满')
    expect(field()).toHaveValue('先列出结论')
    await user.click(screen.getByRole('button', { name: '取消' }))
    await user.click(screen.getByRole('button', { name: '放弃修改' }))
    await editPrompt('小满')
    expect(field()).toHaveValue('')
    expect(bridge.setCustomPrompt).not.toHaveBeenCalled()
  })

  it('counts a reply from the open bot as unread while the window is in the background, until it comes back', async () => {
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    renderApp()
    await emit({ kind: 'entry', botId: 'chief', entry: { ...stamp(1), kind: 'bot', text: '报告写好了' } })
    const pinned = screen.getByRole('group', { name: '置顶区' })
    expect(within(within(pinned).getByRole('button', { name: /小满/ })).getByLabelText('未读')).toBeInTheDocument()
    hasFocus.mockRestore()
    act(() => window.dispatchEvent(new FocusEvent('focus')))
    expect(screen.queryByLabelText('未读')).not.toBeInTheDocument()
  })

  it('opens recovery on startup and on a missing key without blocking other settings', async () => {
    vi.mocked(bridge.getModelServices).mockResolvedValue({ ...NOTHING_CONNECTED, credentialIssue: 'unreadable' })
    const { settings, models } = strings()
    const user = userEvent.setup()
    renderApp()
    const recovery = await screen.findByRole('dialog', { name: models.page.title })
    expect(within(recovery).getByText(models.credentials.unreadable)).toBeInTheDocument()
    expect(screen.queryByLabelText(models.account.apiKey)).toBeNull()
    await user.click(within(recovery).getByRole('button', { name: settings.dialog.pages.general }))
    expect(screen.getByRole('heading', { name: settings.general.title })).toBeInTheDocument()
    await user.click(within(recovery).getByRole('button', { name: settings.dialog.close }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await emit({ kind: 'error', code: 'no-key', botId: 'chief', message: '401' })
    expect(await screen.findByText(models.credentials.unreadable)).toBeInTheDocument()
    expect(screen.queryByLabelText(models.account.apiKey)).toBeNull()
    expect(bridge.getModelServices).toHaveBeenCalledOnce()
  })

  it('reports the disk issue even when the environment supplies a working model', async () => {
    vi.mocked(bridge.getModelServices).mockResolvedValue({ ...CONNECTED, credentialIssue: 'unreadable' })
    const { credentials, page } = strings().models
    renderApp()
    expect(await screen.findByText(credentials.unreadable)).toBeInTheDocument()
    expect(screen.getByText(credentials.fallback)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'deepseek-flash' })).toBeNull()
    expect(screen.queryByText(page.addAccount)).toBeNull()
    expect(screen.queryByText('••••7890')).toBeNull()
  })

  it('asks to connect DeepSeek when no model is set and passes the key to the main process', async () => {
    bridge = fakeBridge(false)
    const user = userEvent.setup()
    renderApp()
    await user.type(await screen.findByLabelText('API Key'), 'sk-test1234567890')
    await user.click(screen.getByRole('button', { name: '连接' }))
    expect(bridge.saveAccount).toHaveBeenCalledWith(
      { id: null, service: 'deepseek', name: '', baseURL: 'https://api.deepseek.com', apiKey: 'sk-test1234567890' },
      'chat',
    )
    expect(await screen.findByText('已换成 deepseek-flash')).toBeInTheDocument()
    expect(screen.queryByLabelText('API Key')).not.toBeInTheDocument()
  })

  it('shows the main model and the saved accounts when the settings open with a model set', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.click(screen.getByRole('button', { name: '设置' }))
    expect(await screen.findByRole('button', { name: /deepseek-flash/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /DeepSeek.*在用：主模型、网络搜索/ })).toBeInTheDocument()
    expect(screen.queryByLabelText('API Key')).not.toBeInTheDocument()
  })

  it.each([
    ['a chat authentication error', { kind: 'error', code: 'no-key', botId: 'chief', message: '401' }],
    ['the app menu', { kind: 'open-settings' }],
    ['a backup notification', { kind: 'open-settings', page: 'data' }],
  ] as const)('keeps an MCP draft open when %s requests settings', async (_source, event) => {
    const user = userEvent.setup()
    renderApp()
    await user.click(screen.getByRole('button', { name: '设置' }))
    await user.click(await screen.findByRole('button', { name: '连接器' }))
    await user.click(await screen.findByRole('button', { name: '添加 MCP' }))
    const label = 'MCP 服务给的 JSON'
    fireEvent.change(screen.getByLabelText(label), { target: { value: '{"mcpServers":' } })
    await emit(event)
    expect(screen.getByLabelText(label)).toHaveValue('{"mcpServers":')
  })

  it('opens the data page from a backup notification when settings are closed', async () => {
    renderApp()
    await emit({ kind: 'open-settings', page: 'data' })
    expect(await screen.findByRole('heading', { name: '数据' })).toBeInTheDocument()
  })

  it('opens the data page from a backup notification while browsing general settings', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.click(screen.getByRole('button', { name: '设置' }))
    await user.click(await screen.findByRole('button', { name: '通用' }))
    await emit({ kind: 'open-settings', page: 'data' })
    expect(screen.getByRole('heading', { name: '数据' })).toBeInTheDocument()
  })

  it('keeps a new model key in the form when a backup notification is clicked', async () => {
    bridge = fakeBridge(false)
    const user = userEvent.setup()
    renderApp()
    await user.type(await screen.findByLabelText('API Key'), 'unfinished')
    await emit({ kind: 'open-settings', page: 'data' })
    expect(screen.getByLabelText('API Key')).toHaveValue('unfinished')
  })

  it('switches the theme from the general page and remembers it', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.click(screen.getByRole('button', { name: '设置' }))
    await user.click(screen.getByRole('button', { name: '通用' }))
    expect(screen.getByLabelText('主题')).toHaveValue('light')
    await user.selectOptions(screen.getByLabelText('主题'), '深色')
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    cleanup()
    document.documentElement.removeAttribute('data-theme')
    renderApp()
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
  })

  it('applies the font size immediately and restores it on reload', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.click(screen.getByRole('button', { name: '设置' }))
    await user.click(screen.getByRole('button', { name: '通用' }))
    const size = screen.getByRole('combobox', { name: '字体大小' })
    expect(size).toHaveDisplayValue('默认')
    await user.selectOptions(size, '特大')
    expect(document.documentElement).toHaveAttribute('data-font-size', 'extra-large')
    cleanup()
    document.documentElement.removeAttribute('data-font-size')
    renderApp()
    expect(document.documentElement).toHaveAttribute('data-font-size', 'extra-large')
  })

  it('continues following the system after a reload until a fixed theme is chosen', async ({ onTestFinished }) => {
    const darkScheme = Object.assign(new EventTarget(), {
      media: '(prefers-color-scheme: dark)',
      matches: true,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
    })
    const matchMedia = window.matchMedia
    const media = vi
      .spyOn(window, 'matchMedia')
      .mockImplementation((query) => (query === darkScheme.media ? darkScheme : matchMedia(query)))
    onTestFinished(() => media.mockRestore())
    const changeSystemTheme = (matches: boolean) => {
      darkScheme.matches = matches
      act(() => darkScheme.dispatchEvent(Object.assign(new Event('change'), { matches, media: darkScheme.media })))
    }

    const user = userEvent.setup()
    renderApp()
    await user.click(screen.getByRole('button', { name: '设置' }))
    await user.click(screen.getByRole('button', { name: '通用' }))
    await user.selectOptions(screen.getByLabelText('主题'), '跟随系统')
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    changeSystemTheme(false)
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')

    cleanup()
    changeSystemTheme(true)
    renderApp()
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    await user.click(screen.getByRole('button', { name: '设置' }))
    await user.click(screen.getByRole('button', { name: '通用' }))
    expect(screen.getByLabelText('主题')).toHaveDisplayValue('跟随系统')
    await user.selectOptions(screen.getByLabelText('主题'), '深色')
    changeSystemTheme(false)
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
  })

  it('offers the fine-grained limits in the settings only while debug mode is on', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.click(screen.getByRole('button', { name: '设置' }))
    await user.click(screen.getByRole('button', { name: '通用' }))
    await user.click(screen.getByRole('switch', { name: '调试模式', checked: true }))
    expect(screen.queryByRole('button', { name: '精细化配置' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('switch', { name: '调试模式', checked: false }))
    await user.click(screen.getByRole('button', { name: '精细化配置' }))
    const steps = screen.getByRole('spinbutton', { name: '每轮步数' })
    await user.clear(steps)
    await user.type(steps, '50{Enter}')
    expect(bridge.setLimits).toHaveBeenCalledWith({ ...DEFAULT_LIMITS, chatSteps: 50 })
  })

  it('shows the data dir on the data page and where an export went', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.click(screen.getByRole('button', { name: '设置' }))
    // the page suspends until the data dir is read; outside act, the test environment never lets it resume
    await act(() => user.click(screen.getByRole('button', { name: '数据' })))
    expect(await screen.findByText('/Users/me/.new-bot/data')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '导出…' }))
    expect(await screen.findByText('已导出到 /Users/me/Desktop/NewBot 备份 2026-11-18 2305')).toBeInTheDocument()
  })

  it('links to the official website from the community page with just the short label', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.click(screen.getByRole('button', { name: '设置' }))
    await user.click(screen.getByRole('button', { name: '社区与反馈' }))
    const website = screen.getByRole('link', { name: 'NewBot 官网' })
    expect(website).toHaveTextContent(/^官网$/)
    expect(website).toHaveAttribute('href', 'https://newbot.app/')
    expect(website).toHaveAttribute('target', '_blank')
    expect(website).toHaveAttribute('rel', 'noreferrer')
  })

  it('enlarges the WeChat QR code and returns to the community page when closed', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.click(screen.getByRole('button', { name: '设置' }))
    await user.click(screen.getByRole('button', { name: '社区与反馈' }))
    const code = screen.getByRole('img', { name: '微信公众号二维码' })
    await user.click(screen.getByRole('button', { name: '放大二维码' }))
    const preview = await screen.findByRole('dialog', { name: '用微信扫一扫' })
    const enlarged = within(preview).getByRole('img', { name: '微信公众号二维码' })
    expect(enlarged).toHaveAttribute('src', code.getAttribute('src'))
    await user.click(within(preview).getByRole('button', { name: '关闭' }))
    expect(preview).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: '社区与反馈' })).toBeInTheDocument()
  })

  it('opens GitHub Issues in a new window from the community page', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.click(screen.getByRole('button', { name: '设置' }))
    await user.click(screen.getByRole('button', { name: '社区与反馈' }))
    const feedback = screen.getByRole('link', { name: '前往反馈' })
    expect(feedback).toHaveAttribute('href', 'https://github.com/zhukunpenglinyutong/new-bot/issues')
    expect(feedback).toHaveAttribute('target', '_blank')
  })

  it('opens the release notes from the version at the bottom of the settings', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.click(screen.getByRole('button', { name: '设置' }))
    await user.click(screen.getByRole('button', { name: /^NewBot \d+\.\d+\.\d+(-[\w.]+)? · 更新记录$/ }))
    expect(screen.getByRole('heading', { name: '更新记录' })).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: /^放大：/ })[0])
    expect(screen.getByRole('button', { name: '缩小' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '缩小' }))
    expect(screen.queryByRole('button', { name: '缩小' })).not.toBeInTheDocument()
  })

  it('shows why opening the data dir failed, without the IPC prefix', async () => {
    const openDataDir = vi.fn(async () =>
      Promise.reject(new Error("Error invoking remote method 'app:openDataDir': Error: 打不开数据目录")),
    )
    bridge = { ...fakeBridge(), openDataDir }
    const user = userEvent.setup()
    renderApp()
    await user.click(screen.getByRole('button', { name: '设置' }))
    await user.click(screen.getByRole('button', { name: '数据' }))
    await user.click(screen.getByRole('button', { name: '打开' }))
    expect(openDataDir).toHaveBeenCalled()
    expect(await screen.findByText('打不开数据目录')).toBeInTheDocument()
  })

  it('shows a progress row with what the bot is doing while it works', async () => {
    renderApp()
    await emit({ kind: 'busy', botId: 'chief', busy: true, runId: 'r1' })
    expect(screen.getByTestId('progress')).toBeInTheDocument()
    await emit({ kind: 'activity', botId: 'chief', activity: { kind: 'tool', tool: 'start_task' } })
    expect(screen.getByRole('status')).toHaveTextContent('正在安排任务')
    await emit({
      kind: 'activity',
      botId: 'chief',
      activity: { kind: 'tool', tool: 'remember' },
    })
    expect(screen.getByRole('status')).toHaveTextContent('记到小本本上')
    await emit({ kind: 'busy', botId: 'chief', busy: false, runId: 'r1' })
    expect(screen.queryByTestId('progress')).not.toBeInTheDocument()
  })

  it('stops the reply of the open bot that is running, from the message box, which offers it only then', async () => {
    const user = userEvent.setup()
    renderApp()
    expect(screen.queryByRole('button', { name: '停止回复' })).not.toBeInTheDocument()
    await emit({ kind: 'busy', botId: 'chief', busy: true, runId: 'r1' })
    await user.click(screen.getByRole('button', { name: '停止回复' }))
    expect(bridge.stopReply).toHaveBeenCalledWith('chief', 'r1')
  })

  it('shows what the background tasks are doing under the chat while the bot is not replying', async () => {
    const task = { endedAt: null, requestedBy: null, isRoutine: false, createdAt: Date.now() }
    const tasks: TaskView[] = [
      { ...task, id: 't1', title: '调研', status: 'running', statusText: '读仓库' },
      { ...task, id: 't2', title: '写周报', status: 'waiting', statusText: '' },
    ]
    bridge = {
      ...fakeBridge(),
      panel: vi.fn(async () => ({
        duty: dutyOf(''),
        routines: [],
        flows: [],
        skills: [],
        miniApps: [],
        library: [],
        tasks,
        models: NO_MODELS,
      })),
    }
    renderApp()
    const list = await screen.findByRole('list', { name: '后台任务' })
    expect(screen.getByText('2 个后台任务进行中')).toBeInTheDocument()
    expect(within(list).getByText('读仓库')).toBeInTheDocument()
    expect(within(list).getByText('排队中')).toBeInTheDocument()

    await emit({ kind: 'busy', botId: 'chief', busy: true, runId: 'r1' })
    expect(screen.queryByRole('list', { name: '后台任务' })).not.toBeInTheDocument()
    await emit({ kind: 'busy', botId: 'chief', busy: false, runId: 'r1' })
    expect(screen.getByRole('list', { name: '后台任务' })).toBeInTheDocument()
  })

  it('groups the recent tasks by the day they ended, also one a restart interrupted days after it started', async () => {
    const day = 86_400_000
    const now = Date.now()
    const task = { requestedBy: null, isRoutine: false, statusText: '' }
    const tasks: TaskView[] = [
      { ...task, id: 't3', title: '今天的任务', status: 'done', createdAt: now - 2000, endedAt: now - 1000 },
      { ...task, id: 't2', title: '前天的任务', status: 'done', createdAt: now - 2 * day, endedAt: now - 2 * day },
      { ...task, id: 't1', title: '被重启打断', status: 'interrupted', createdAt: now - 3 * day, endedAt: now },
    ]
    bridge = {
      ...fakeBridge(),
      panel: vi.fn(async () => ({
        duty: dutyOf(''),
        routines: [],
        flows: [],
        skills: [],
        miniApps: [],
        library: [],
        tasks,
        models: NO_MODELS,
      })),
    }
    const user = userEvent.setup()
    renderApp()
    await user.click(screen.getByRole('button', { name: '展开面板' }))
    const recent = await screen.findByRole('list', { name: '最近任务' })
    const days = within(recent).getAllByRole('heading')
    expect(days.map((heading) => heading.textContent)).toEqual(['今天', expect.not.stringMatching('今天')])
  })

  it('shows a message sent while the bot is busy as queued until its turn reads it', async () => {
    renderApp()
    const list = screen.getByTestId('messages')
    await emit({ kind: 'queued', botId: 'chief', texts: ['顺便问下明天几点开会'] })
    expect(within(list).getByText('顺便问下明天几点开会')).toBeInTheDocument()
    expect(within(list).getByText(/正忙，这一轮做完后一起看/)).toBeInTheDocument()
    await emit({ kind: 'queued', botId: 'chief', texts: [] })
    await emit({ kind: 'entry', botId: 'chief', entry: { ...stamp(1), kind: 'user', text: '顺便问下明天几点开会' } })
    expect(within(list).getAllByText('顺便问下明天几点开会')).toHaveLength(1)
    expect(within(list).queryByText(/正忙，这一轮做完后一起看/)).not.toBeInTheDocument()
  })

  it('shows a failed history load in the conversation instead of hiding it in the console', async () => {
    bridge = { ...fakeBridge(), history: vi.fn(async () => Promise.reject(new Error('磁盘读不了'))) }
    renderApp()
    expect(await screen.findByText('出错了：读取对话记录失败：磁盘读不了')).toBeInTheDocument()
  })

  it('reads the model services again when the first read failed and the user opens the settings', async () => {
    const getModelServices = vi.fn(async () => CONNECTED).mockRejectedValueOnce(new Error('主进程没响应'))
    bridge = { ...fakeBridge(), getModelServices }
    const user = userEvent.setup()
    renderApp()
    expect(await screen.findByText('出错了：读取模型服务失败：主进程没响应')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '设置' }))
    expect(await screen.findByRole('heading', { name: '模型服务' })).toBeInTheDocument()
  })

  it('shows the tasks the harness reports in the panel, and stops one through the bridge', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.click(screen.getByRole('button', { name: '展开面板' }))
    await emit({
      kind: 'tasks',
      botId: 'chief',
      tasks: [
        {
          id: 't1',
          title: '调研',
          status: 'running',
          statusText: '读仓库',
          createdAt: Date.now(),
          endedAt: null,
          requestedBy: null,
          isRoutine: false,
        },
      ],
    })
    const panel = screen.getByRole('complementary', { name: 'Bot 详情' })
    await user.click(within(panel).getByRole('button', { name: '查看任务 调研' }))
    expect(bridge.taskProcess).toHaveBeenCalledWith('chief', 't1')
    await user.click(within(panel).getByRole('button', { name: '停下' }))
    await user.click(within(panel).getByRole('button', { name: '停下' }))
    expect(bridge.stopTask).toHaveBeenCalledWith('chief', 't1')
  })

  it('shows when a stop is already sent while only the chat reply is still queued', async () => {
    renderApp()
    const taskNotice = '已向「周报」发出停止请求，聊天回复仍在排队。'
    await emit({ kind: 'queued', botId: 'chief', texts: ['停下周报'], taskNotice })
    expect(screen.getByText(taskNotice)).toBeInTheDocument()
    await emit({ kind: 'queued', botId: 'chief', texts: [] })
    expect(screen.queryByText(taskNotice)).not.toBeInTheDocument()
  })

  const showTaskCard = (seq: number, task: TaskView) =>
    emit({
      kind: 'entry',
      botId: 'chief',
      entry: {
        ...stamp(seq),
        kind: 'tool',
        name: 'start_task',
        input: { botId: 'secretary', title: task.title },
        output: { taskId: task.id },
      },
    })

  it('shows the executor from a delegated chat card through the live view and recent tasks', async () => {
    const user = userEvent.setup()
    const task: TaskView = { ...failedTask(), status: 'running', endedAt: null, requestedBy: 'chief', isRoutine: false }
    const base = fakeBridge()
    bridge = {
      ...base,
      panel: vi.fn(async (botId: string) => ({
        ...(await base.panel(botId)),
        tasks: botId === 'secretary' ? [task] : [],
      })),
    }
    renderApp()
    await emit({ kind: 'tasks', botId: 'secretary', tasks: [task] })
    await showTaskCard(1, task)
    const card = within(screen.getByTestId('messages')).getByRole('button', { name: '查看任务 整理反馈' })
    expect(card.querySelector('[data-avatar-of]')).toHaveAttribute('data-avatar-of', 'secretary')
    await user.click(card)
    const live = await screen.findByRole('region', { name: task.title })
    expect(live.querySelector('[data-avatar-of]')).toHaveAttribute('data-avatar-of', 'secretary')
    await user.click(screen.getByRole('button', { name: '近况' }))
    const running = await screen.findByRole('list', { name: '进行中' })
    expect(running.querySelector('[data-avatar-of]')).toHaveAttribute('data-avatar-of', 'secretary')
    await emit({ kind: 'tasks', botId: 'secretary', tasks: [{ ...task, status: 'done', endedAt: Date.now() }] })
    const recent = await screen.findByRole('list', { name: '最近任务' })
    const row = within(recent).getByRole('button', { name: '查看任务 整理反馈' })
    expect(row.querySelector('[data-avatar-of]')).toHaveAttribute('data-avatar-of', 'secretary')
    expect(row).toHaveTextContent('来自 小满')
    expect(within(row).getByRole('img', { name: '完成' })).toBeInTheDocument()
  })

  it.each(['running', 'waiting'] as const)('stops a %s task from its card during a reply', async (status) => {
    const user = userEvent.setup()
    renderApp()
    const task = { ...failedTask(), status, endedAt: null, requestedBy: 'chief', isRoutine: false }
    await emit({ kind: 'busy', botId: 'chief', busy: true, runId: 'r1' })
    await emit({ kind: 'tasks', botId: 'secretary', tasks: [task] })
    await showTaskCard(1, task)
    const list = within(screen.getByTestId('messages'))
    const stop = () => list.getByRole('button', { name: '停下任务 整理反馈' })
    await user.click(stop())
    await user.click(list.getByRole('button', { name: '取消' }))
    expect(list.queryByRole('button', { name: '确认停下' })).not.toBeInTheDocument()
    await user.click(stop())
    expect(bridge.stopTask).not.toHaveBeenCalled()
    await user.click(list.getByRole('button', { name: '确认停下' }))
    expect(bridge.stopTask).toHaveBeenCalledExactlyOnceWith('secretary', task.id)
    expect(bridge.send).not.toHaveBeenCalled()
    expect(bridge.stopReply).not.toHaveBeenCalled()
    await emit({ kind: 'tasks', botId: 'secretary', tasks: [{ ...task, status: 'stopped', endedAt: Date.now() }] })
    expect(list.queryByRole('button', { name: /停下/ })).not.toBeInTheDocument()
  })

  it('never moves a stop confirmation to another task when earlier messages disappear', async () => {
    const user = userEvent.setup()
    renderApp()
    const first = { ...failedTask(), status: 'running', endedAt: null, requestedBy: 'chief', isRoutine: false } as const
    const second = { ...first, id: 'report', title: '周报' }
    await emit({ kind: 'tasks', botId: 'secretary', tasks: [first, second] })
    await emit({ kind: 'entry', botId: 'chief', entry: { ...stamp(1), kind: 'user', text: '开始吧' } })
    await showTaskCard(2, first)
    await showTaskCard(3, second)
    const list = within(screen.getByTestId('messages'))
    await user.click(list.getByRole('button', { name: '停下任务 整理反馈' }))
    expect(list.getByRole('button', { name: '确认停下' })).toBeInTheDocument()
    await emit({ kind: 'deleted', botId: 'chief', seqs: [1], count: 0, preview: { reply: '', lastAt: null } })
    expect(list.getByRole('button', { name: '停下任务 周报', expanded: false })).toBeInTheDocument()
  })

  it('lets the user confirm a change or stop in the chat that found the delegated task', async () => {
    const user = userEvent.setup()
    renderApp()
    const task = {
      ...failedTask(),
      id: 't1',
      title: '周报',
      status: 'running',
      endedAt: null,
      requestedBy: 'chief',
    } as const
    const output = { confirm: true, taskId: task.id, title: task.title, botId: 'secretary' }
    await emit({ kind: 'tasks', botId: 'secretary', tasks: [task] })
    await emit({
      kind: 'entry',
      botId: 'chief',
      entry: { ...stamp(1), kind: 'tool', name: 'amend_task', output: { ...output, text: '改成英文', revision: 0 } },
    })
    const list = within(screen.getByTestId('messages'))
    expect(list.getByText('改成英文')).toBeInTheDocument()
    expect(list.getByText(/发起.*秘书.*执行/)).toBeInTheDocument()
    expect(bridge.amendTask).not.toHaveBeenCalled()
    await user.click(list.getByRole('button', { name: '确认更正' }))
    expect(bridge.amendTask).toHaveBeenCalledWith('secretary', task.id, '改成英文', 0)
    await emit({
      kind: 'tasks',
      botId: 'secretary',
      tasks: [{ ...task, amendments: [{ text: '改成英文', isDelivered: true }] }],
    })
    expect(list.queryByRole('button', { name: '确认更正' })).not.toBeInTheDocument()
    expect(list.getByText('已送达任务')).toBeInTheDocument()
    await emit({ kind: 'entry', botId: 'chief', entry: { ...stamp(2), kind: 'tool', name: 'stop_task', output } })
    expect(bridge.stopTask).not.toHaveBeenCalled()
    await user.click(list.getByRole('button', { name: '确认停下' }))
    expect(bridge.stopTask).toHaveBeenCalledWith('secretary', task.id)
  })

  it('keeps the draft when another change arrives and when the task ends during editing', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.click(screen.getByRole('button', { name: '展开面板' }))
    const task = { ...failedTask(), id: 't1', title: '周报', status: 'running', endedAt: null } as const
    await emit({ kind: 'tasks', botId: 'chief', tasks: [task] })
    const panel = within(screen.getByRole('complementary', { name: 'Bot 详情' }))
    await user.click(panel.getByRole('button', { name: '查看任务 周报' }))
    await user.click(panel.getByRole('button', { name: '改要求' }))
    await user.type(panel.getByRole('textbox', { name: '新要求' }), '附上表格')
    const updated = { ...task, amendments: [{ text: '只要摘要', isDelivered: true }] }
    await emit({ kind: 'tasks', botId: 'chief', tasks: [updated] })
    expect(panel.queryByRole('button', { name: '发送更正' })).not.toBeInTheDocument()
    await user.click(panel.getByRole('button', { name: '已核对' }))
    expect(panel.getByRole('button', { name: '发送更正' })).toBeEnabled()
    await emit({ kind: 'tasks', botId: 'chief', tasks: [{ ...updated, status: 'done', endedAt: Date.now() }] })
    expect(panel.getByRole('textbox', { name: '新要求' })).toHaveValue('附上表格')
    expect(panel.queryByRole('button', { name: '发送更正' })).not.toBeInTheDocument()
    expect(bridge.amendTask).not.toHaveBeenCalled()
  })

  it('reads what an earlier task did once the open one says it continues that task', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.click(screen.getByRole('button', { name: '展开面板' }))
    const base = { statusText: '', createdAt: Date.now(), requestedBy: null, isRoutine: false }
    const earlier = { ...base, id: 't0', title: '修登录', status: 'done', endedAt: Date.now() } as const
    const current = { ...base, id: 't1', title: '接着修', status: 'running', endedAt: null } as const
    await emit({ kind: 'tasks', botId: 'chief', tasks: [current, earlier] })
    const panel = screen.getByRole('complementary', { name: 'Bot 详情' })
    await user.click(within(panel).getByRole('button', { name: '查看任务 接着修' }))
    expect(bridge.taskProcess).not.toHaveBeenCalledWith('chief', 't0')
    await emit({ kind: 'tasks', botId: 'chief', tasks: [{ ...current, continues: 't0' }, earlier] })
    await emit({ kind: 'tasks', botId: 'chief', tasks: [{ ...current, continues: 't0' }, earlier] })
    expect(vi.mocked(bridge.taskProcess).mock.calls.filter(([, id]) => id === 't0')).toHaveLength(1)
  })

  it('shows why a task could not be stopped', async () => {
    const user = userEvent.setup()
    bridge.stopTask = vi.fn(async () => {
      throw new Error("Error invoking remote method 'app:stopTask': Error: 没有进行中的任务 t1")
    })
    renderApp()
    await user.click(screen.getByRole('button', { name: '展开面板' }))
    await emit({
      kind: 'tasks',
      botId: 'chief',
      tasks: [
        {
          id: 't1',
          title: '调研',
          status: 'waiting',
          statusText: '',
          createdAt: Date.now(),
          endedAt: null,
          requestedBy: null,
          isRoutine: false,
        },
      ],
    })
    await user.click(screen.getByRole('button', { name: '查看任务 调研' }))
    await user.click(screen.getByRole('button', { name: '停下' }))
    await user.click(screen.getByRole('button', { name: '停下' }))
    expect(await screen.findByText('出错了：停止任务失败：没有进行中的任务 t1')).toBeInTheDocument()
  })

  it('shows harness errors in the thread', async () => {
    renderApp()
    await emit({ kind: 'error', botId: 'chief', message: '账户余额不足' })
    expect(screen.getByText('出错了：账户余额不足')).toBeInTheDocument()
  })
})

describe('updates', () => {
  const NEWER = { version: '9.0.0', date: '2026-12-01T00:00:00.000Z', isNewer: true }
  // the check runs a moment after launch
  const launch = async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    renderApp()
    await act(() => vi.advanceTimersByTimeAsync(3000))
    return user
  }
  const openReleaseNotes = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: '设置' }))
    await user.click(screen.getByRole('button', { name: /^NewBot \d+\.\d+\.\d+(-[\w.]+)? · / }))
  }

  it('offers a newer version found after launch, and downloads it only when asked', async () => {
    bridge = {
      ...fakeBridge(),
      checkForUpdate: vi.fn(async () => NEWER),
      installUpdate: vi.fn(() => new Promise<void>(() => {})),
    }
    const user = await launch()
    expect(screen.getByRole('heading', { name: '发现新版本 9.0.0' })).toBeInTheDocument()
    expect(bridge.installUpdate).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: '立即更新' }))
    await emit({
      kind: 'update-progress',
      percent: 42.7,
      transferredBytes: 42 * BYTES_PER_MB,
      totalBytes: 100 * BYTES_PER_MB,
    })
    expect(bridge.installUpdate).toHaveBeenCalled()
    expect(screen.getByRole('heading', { name: '正在下载 9.0.0… 42%' })).toBeInTheDocument()
    expect(screen.getByText('42 MB / 100 MB')).toBeInTheDocument()
  })

  it('says it is restarting once the download is done, and why when it fails', async () => {
    const installUpdate = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("Error invoking remote method 'app:installUpdate': Error: 新版本没下载完"))
      .mockResolvedValueOnce(undefined)
    bridge = { ...fakeBridge(), checkForUpdate: vi.fn(async () => NEWER), installUpdate }
    const user = await launch()
    await user.click(screen.getByRole('button', { name: '立即更新' }))
    expect(await screen.findByRole('heading', { name: '更新失败' })).toBeInTheDocument()
    expect(screen.getByText('新版本没下载完')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '重试' }))
    expect(await screen.findByRole('heading', { name: '下载完成，正在重启…' })).toBeInTheDocument()
  })

  it('says why installing failed after the download, instead of restarting forever', async () => {
    bridge = { ...fakeBridge(), checkForUpdate: vi.fn(async () => NEWER) }
    const user = await launch()
    await user.click(screen.getByRole('button', { name: '立即更新' }))
    expect(await screen.findByRole('heading', { name: '下载完成，正在重启…' })).toBeInTheDocument()
    await emit({ kind: 'update-error', message: '新版本装不上，到 GitHub Releases 下载安装' })
    expect(screen.getByRole('heading', { name: '更新失败' })).toBeInTheDocument()
    expect(screen.getByText('新版本装不上，到 GitHub Releases 下载安装')).toBeInTheDocument()
  })

  it('waits for the onboarding to end before offering an update', async () => {
    bridge = { ...fakeBridge(), checkForUpdate: vi.fn(async () => NEWER) }
    vi.useFakeTimers({ shouldAdvanceTime: true })
    render(<App bridge={bridge} needsOnboarding />)
    await act(() => vi.advanceTimersByTimeAsync(3000))
    expect(bridge.checkForUpdate).toHaveBeenCalled()
    expect(screen.queryByRole('heading', { name: '发现新版本 9.0.0' })).not.toBeInTheDocument()
  })

  it('stays quiet when the check after launch finds nothing new or fails', async () => {
    bridge = { ...fakeBridge(), checkForUpdate: vi.fn(async () => Promise.reject(new Error('offline'))) }
    await launch()
    expect(bridge.checkForUpdate).toHaveBeenCalled()
    expect(screen.queryByRole('heading', { name: /发现新版本|检查失败/ })).not.toBeInTheDocument()
  })

  it('keeps a postponed update on the 更新记录 page', async () => {
    bridge = { ...fakeBridge(), checkForUpdate: vi.fn(async () => NEWER) }
    const user = await launch()
    await user.click(screen.getByRole('button', { name: '稍后' }))
    await waitFor(() => expect(screen.queryByRole('heading', { name: '发现新版本 9.0.0' })).not.toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: '设置' }))
    await user.click(screen.getByRole('button', { name: /^NewBot .* · 有新版本$/ }))
    expect(screen.getByRole('status')).toHaveTextContent('发现新版本 9.0.0（12月1日发布）')
    expect(screen.getByRole('button', { name: '立即更新' })).toBeInTheDocument()
  })

  it('answers a check the user asked for on the 更新记录 page', async () => {
    const user = userEvent.setup()
    renderApp()
    await openReleaseNotes(user)
    await user.click(screen.getByRole('button', { name: '检查更新' }))
    expect(await screen.findByText('已是最新版本')).toBeInTheDocument()
  })

  it('opens the current version on 更新记录 and folds the earlier ones', async () => {
    const user = userEvent.setup()
    renderApp()
    await openReleaseNotes(user)
    const [current, earlier] = RELEASES
    const toggleOf = (version: string) =>
      within(screen.getByRole('article', { name: version })).getAllByRole('button')[0]
    expect(toggleOf(current.version)).toHaveAttribute('aria-expanded', 'true')
    expect(toggleOf(earlier.version)).toHaveAttribute('aria-expanded', 'false')

    await user.click(screen.getByRole('button', { name: '全部展开' }))
    expect(toggleOf(earlier.version)).toHaveAttribute('aria-expanded', 'true')
    await user.click(toggleOf(earlier.version))
    expect(toggleOf(earlier.version)).toHaveAttribute('aria-expanded', 'false')
  })

  it('says why a check the user asked for failed', async () => {
    bridge = {
      ...fakeBridge(),
      checkForUpdate: vi.fn(async () =>
        Promise.reject(new Error("Error invoking remote method 'app:checkForUpdate': Error: 连不上 GitHub")),
      ),
    }
    const user = userEvent.setup()
    renderApp()
    await openReleaseNotes(user)
    await user.click(screen.getByRole('button', { name: '检查更新' }))
    expect(await screen.findByText('检查失败：连不上 GitHub')).toBeInTheDocument()
  })

  it('warns that updating stops the bots at work', async () => {
    bridge = { ...fakeBridge(), checkForUpdate: vi.fn(async () => NEWER) }
    await launch()
    await emit({ kind: 'busy', botId: 'chief', busy: true, runId: 'r1' })
    expect(screen.getByText('小满正在干活，更新要重启应用，会打断它。')).toBeInTheDocument()
  })

  it('says once what the new version brought, on its first run', async () => {
    localStorage.setItem('app:lastVersion', JSON.stringify('0.9.0'))
    const user = userEvent.setup()
    const { unmount } = renderApp()
    expect(screen.getByRole('heading', { name: `已更新到 ${RELEASES[0].version}` })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '看看更新记录' }))
    expect(await screen.findByRole('heading', { name: '更新记录' })).toBeInTheDocument()

    unmount()
    renderApp()
    expect(screen.queryByRole('heading', { name: /^已更新到/ })).not.toBeInTheDocument()
  })
})

describe('fresh app', () => {
  it('starts with only the main bot, named CEO, which has no delete action', async () => {
    render(<App bridge={bridge} />)
    expect(screen.getByRole('textbox', { name: '跟 CEO 说点什么' })).toBeInTheDocument()
    const pinned = screen.getByRole('group', { name: '置顶区' })
    expect(
      within(pinned)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['CEO0/7'])
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
    expect(vi.mocked(bridge.saveSidebar).mock.calls.at(-1)?.[0].bots).toEqual([MAIN_BOT])

    fireEvent.contextMenu(within(pinned).getByRole('button', { name: /CEO/ }))
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).not.toContain('离职…')
  })
})

describe('the message box', () => {
  const box = () => screen.getByRole('textbox', { name: '跟 小满 说点什么' })
  const image = () => new File([new Uint8Array([1, 2])], 'a.png', { type: 'image/png' })

  it('keeps a draft for each bot: its text, @mentions and attachments wait while another bot is open', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.upload(screen.getByLabelText('选择附件'), image())
    await user.type(box(), '问问 @健身{enter}')
    await user.keyboard('明天')

    await user.click(screen.getByRole('button', { name: /健身教练/ }))
    const other = screen.getByRole('textbox', { name: '跟 健身教练 说点什么' })
    expect(other).toBeEmptyDOMElement()
    expect(screen.queryByRole('list', { name: '待发送的附件' })).not.toBeInTheDocument()
    await user.type(other, '早')

    await user.click(within(screen.getByRole('group', { name: '置顶区' })).getByRole('button', { name: /小满/ }))
    expect(within(box()).getByText('健身教练')).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: '待发送的附件' })).getByRole('img', { name: 'a.png' })).toBeVisible()
    await user.type(box(), '{enter}')
    expect(bridge.send).toHaveBeenCalledWith(
      'chief',
      '问问 @健身教练 明天',
      [expect.objectContaining({ name: 'a.png' })],
      null,
      null,
    )

    await user.click(screen.getByRole('button', { name: /健身教练/ }))
    expect(screen.getByRole('textbox', { name: '跟 健身教练 说点什么' })).toHaveTextContent('早')
  })

  it('starts a new line on Shift+Enter and sends both lines on Enter', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.type(box(), '第一行{Shift>}{Enter}{/Shift}第二行')
    expect(box().textContent).toBe('第一行\n第二行')
    expect(bridge.send).not.toHaveBeenCalled()
    await user.type(box(), '{enter}')
    expect(bridge.send).toHaveBeenCalledWith('chief', '第一行\n第二行', [], null, null)
  })

  it('starts a new line on Enter and sends on ⌘↵ once that is chosen in the settings', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.click(screen.getByRole('button', { name: '设置' }))
    await user.click(screen.getByRole('button', { name: '通用' }))
    await user.click(screen.getByRole('switch', { name: 'Enter 键换行' }))
    await user.click(screen.getByRole('button', { name: '关闭' }))
    await user.type(box(), '第一行{Enter}第二行')
    expect(box().textContent).toBe('第一行\n第二行')
    expect(bridge.send).not.toHaveBeenCalled()
    await user.type(box(), '{Meta>}{Enter}{/Meta}')
    expect(bridge.send).toHaveBeenCalledWith('chief', '第一行\n第二行', [], null, null)
  })

  it('does not send on the Enter that confirms an input-method candidate', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.type(box(), 'nihao')
    fireEvent.keyDown(box(), { key: 'Enter', isComposing: true })
    expect(bridge.send).not.toHaveBeenCalled()
    expect(box().textContent).toBe('nihao')
  })

  it('sends a picked file with the message, and a message of files alone', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.upload(screen.getByLabelText('选择附件'), image())
    expect(within(screen.getByRole('list', { name: '待发送的附件' })).getByRole('img', { name: 'a.png' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: '发送' }))
    await waitFor(() =>
      expect(bridge.send).toHaveBeenCalledWith(
        'chief',
        '',
        [{ name: 'a.png', data: new Uint8Array([1, 2]) }],
        null,
        null,
      ),
    )
    expect(screen.queryByRole('list', { name: '待发送的附件' })).not.toBeInTheDocument()
  })

  it('keeps messages in order while reading an attachment without delaying another bot or waiting for a reply', async () => {
    const user = userEvent.setup()
    const file = image()
    const read = Promise.withResolvers<ArrayBuffer>()
    vi.spyOn(file, 'arrayBuffer').mockReturnValue(read.promise)
    vi.mocked(bridge.send).mockReturnValue(new Promise<void>(() => {}))
    renderApp()
    await user.upload(screen.getByLabelText('选择附件'), file)
    await user.type(box(), '看这张图{enter}')
    await user.type(box(), '有什么建议{enter}')
    await user.click(screen.getByRole('button', { name: /健身教练/ }))
    await user.type(screen.getByRole('textbox', { name: '跟 健身教练 说点什么' }), '早{enter}')
    expect(bridge.send).toHaveBeenCalledTimes(1)
    expect(bridge.send).toHaveBeenCalledWith('fitness', '早', [], null, null)

    await act(async () => read.resolve(new ArrayBuffer(2)))
    expect(bridge.send).toHaveBeenNthCalledWith(
      2,
      'chief',
      '看这张图',
      [expect.objectContaining({ name: 'a.png' })],
      null,
      null,
    )
    expect(bridge.send).toHaveBeenNthCalledWith(3, 'chief', '有什么建议', [], null, null)
  })

  it('sends a waiting reply without its deleted quote but keeps the quote on a pending answer', async () => {
    const user = userEvent.setup()
    const file = image()
    const read = Promise.withResolvers<ArrayBuffer>()
    vi.spyOn(file, 'arrayBuffer').mockReturnValue(read.promise)
    renderApp()
    await emit({ kind: 'entry', botId: 'chief', entry: { ...stamp(1), kind: 'bot', text: '待删除' } })
    await user.upload(screen.getByLabelText('选择附件'), file)
    await user.type(box(), '看图{enter}')
    await user.click(within(screen.getByTestId('messages')).getByRole('button', { name: '回复' }))
    await user.type(screen.getByRole('textbox', { name: '回复…' }), '说说看{enter}')
    await emit({
      kind: 'entry',
      botId: 'chief',
      entry: {
        ...stamp(2),
        kind: 'tool',
        name: 'ask_user',
        input: {},
        output: { question: '需要预订吗？', answers: ['现在订', '先不订'] },
      },
    })
    await user.click(await screen.findByRole('button', { name: '先不订' }))
    await user.click(screen.getByRole('button', { name: /健身教练/ }))
    await emit({ kind: 'deleted', botId: 'chief', seqs: [1], count: 1, preview: { reply: '', lastAt: null } })
    expect(bridge.send).not.toHaveBeenCalled()
    await act(async () => read.resolve(new ArrayBuffer(2)))
    expect(bridge.send).toHaveBeenNthCalledWith(2, 'chief', '说说看', [], null, null)
    expect(bridge.send).toHaveBeenNthCalledWith(3, 'chief', '先不订', [], 2, null)
  })

  it('takes files dropped anywhere on the chat and shows a hint while they are dragged over it', async () => {
    renderApp()
    const chat = screen.getByRole('main')
    fireEvent.dragOver(chat, { dataTransfer: { types: ['Files'], files: [] } })
    expect(screen.getByText('松开即可添加为附件')).toBeInTheDocument()
    fireEvent.drop(chat, { dataTransfer: { types: ['Files'], files: [image()] } })
    await waitFor(() => expect(screen.queryByText('松开即可添加为附件')).not.toBeInTheDocument())
    expect(within(screen.getByRole('list', { name: '待发送的附件' })).getByRole('img', { name: 'a.png' })).toBeVisible()
  })

  it('attaches a pasted screenshot', async () => {
    renderApp()
    fireEvent.paste(box(), { clipboardData: { types: ['Files'], files: [image()] } })
    expect(within(screen.getByRole('list', { name: '待发送的附件' })).getByRole('img', { name: 'a.png' })).toBeVisible()
  })

  it('removes a file before sending', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.upload(screen.getByLabelText('选择附件'), image())
    await user.click(screen.getByRole('button', { name: '移除 a.png' }))
    expect(screen.queryByRole('list', { name: '待发送的附件' })).not.toBeInTheDocument()
  })

  it('refuses a file over the size limit, says why and keeps what was typed', async () => {
    const user = userEvent.setup()
    renderApp()
    const huge = new File([new Uint8Array([1])], '录像.mov')
    Object.defineProperty(huge, 'size', { value: 30_000_000 })
    await user.upload(screen.getByLabelText('选择附件'), huge)
    await user.type(box(), '看这个{enter}')
    expect(bridge.send).not.toHaveBeenCalled()
    expect(screen.getByText(/「录像.mov」超过 20 MB/)).toBeInTheDocument()
    expect(box().textContent).toBe('看这个')
  })

  it('refuses a message over the length limit, says why and keeps what was typed', async () => {
    const user = userEvent.setup()
    renderApp()
    const long = '字'.repeat(MESSAGE_MAX_CHARS + 1)
    box().textContent = long
    fireEvent.input(box())
    await user.type(box(), '{enter}')
    expect(bridge.send).not.toHaveBeenCalled()
    expect(screen.getByText(/消息太长了/)).toBeInTheDocument()
    expect(box().textContent).toBe(long)
  })

  it('shows the images and files a sent message carries', async () => {
    renderApp()
    await emit({
      kind: 'entry',
      botId: 'chief',
      entry: { ...stamp(1), kind: 'user', text: '', attachments: ['uploads/x/a.png', 'uploads/y/表.csv'] },
    })
    const list = screen.getByTestId('messages')
    expect(within(list).getByRole('img', { name: 'a.png' })).toHaveAttribute('src', 'attachment:uploads/x/a.png')
    expect(within(list).getByText('表.csv')).toBeInTheDocument()
  })

  it('opens a sent image large on click and closes it on the backdrop', async () => {
    const user = userEvent.setup()
    renderApp()
    await emit({
      kind: 'entry',
      botId: 'chief',
      entry: { ...stamp(1), kind: 'user', text: '', attachments: ['uploads/x/a.png'] },
    })
    await user.click(screen.getByRole('button', { name: '查看 a.png' }))
    const preview = screen.getByRole('dialog', { name: 'a.png' })
    expect(within(preview).getByRole('img', { name: 'a.png' })).toHaveAttribute('src', 'attachment:uploads/x/a.png')
    await user.click(preview)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('does not start picking messages when a held press lands on the opened image', async () => {
    const user = userEvent.setup()
    renderApp()
    await emit({
      kind: 'entry',
      botId: 'chief',
      entry: { ...stamp(1), kind: 'user', text: '', attachments: ['uploads/x/a.png'] },
    })
    await user.click(screen.getByRole('button', { name: '查看 a.png' }))
    fireEvent.pointerDown(within(screen.getByRole('dialog')).getByRole('img', { name: 'a.png' }), { button: 0 })
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(screen.queryByRole('toolbar', { name: '多选操作' })).not.toBeInTheDocument()
  })

  it('stacks several sent images into one card that says how many, with the files under it', async () => {
    renderApp()
    await emit({
      kind: 'entry',
      botId: 'chief',
      entry: {
        ...stamp(1),
        kind: 'user',
        text: '',
        attachments: ['uploads/x/a.png', 'uploads/y/b.jpg', 'uploads/z/c.webp', 'uploads/w/表.csv'],
      },
    })
    const list = within(screen.getByTestId('messages'))
    expect(list.getByRole('button', { name: '查看 3 张图片' })).toHaveTextContent('3 张')
    expect(list.getByText('表.csv')).toBeInTheDocument()
  })

  it('pages through stacked images with the arrows, the arrow keys and the thumbnails', async () => {
    const user = userEvent.setup()
    renderApp()
    await emit({
      kind: 'entry',
      botId: 'chief',
      entry: {
        ...stamp(1),
        kind: 'user',
        text: '',
        attachments: ['uploads/x/a.png', 'uploads/y/b.jpg', 'uploads/z/c.webp'],
      },
    })
    await user.click(screen.getByRole('button', { name: '查看 3 张图片' }))
    const preview = () => within(screen.getByRole('dialog'))
    expect(screen.getByRole('dialog')).toHaveAccessibleName('a.png')
    expect(preview().getByText('1 / 3')).toBeInTheDocument()
    expect(preview().getByRole('button', { name: '上一张' })).toHaveAttribute('aria-disabled', 'true')

    await user.click(preview().getByRole('button', { name: '下一张' }))
    expect(screen.getByRole('dialog')).toHaveAccessibleName('b.jpg')
    await user.keyboard('{ArrowRight}')
    expect(preview().getByRole('img', { name: 'c.webp' })).toHaveAttribute('src', 'attachment:uploads/z/c.webp')
    expect(preview().getByRole('button', { name: '下一张' })).toHaveAttribute('aria-disabled', 'true')

    await user.click(preview().getByRole('button', { name: '第 1 张' }))
    expect(screen.getByRole('dialog')).toHaveAccessibleName('a.png')
    await user.click(preview().getByRole('button', { name: '关闭' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('replying to a message', () => {
  const messages = () => within(screen.getByTestId('messages'))

  it('shows what is quoted in the message box and sends the quote with the reply', async () => {
    const user = userEvent.setup()
    renderApp()
    await emit({ kind: 'entry', botId: 'chief', entry: { ...stamp(1), kind: 'bot', text: '**三件事**要办' } })
    await user.click(messages().getByRole('button', { name: '回复' }))

    const box = screen.getByRole('textbox', { name: '回复…' })
    expect(box).toHaveFocus()
    expect(screen.getByRole('main').querySelector('form')).toHaveTextContent('三件事要办')
    await user.type(box, '第一件呢{enter}')
    expect(bridge.send).toHaveBeenCalledWith('chief', '第一件呢', [], 1, null)
    expect(screen.getByRole('textbox', { name: '跟 小满 说点什么' })).toBeInTheDocument()
  })

  it('keeps a closed question recoverable when reopening fails', async () => {
    const user = userEvent.setup()
    renderApp()
    await emit({
      kind: 'entry',
      botId: 'chief',
      entry: {
        ...stamp(1),
        kind: 'tool',
        name: 'ask_user',
        output: { question: '怎么建？', answers: ['手动', '插件'] },
      },
    })
    await emit({
      kind: 'entry',
      botId: 'chief',
      entry: { ...stamp(2), kind: 'ask-ignored', ask: 1, isAutomatic: true },
    })
    vi.mocked(bridge.ignoreAsk).mockRejectedValueOnce(new Error('连接中断'))
    await user.click(messages().getByRole('button', { name: /恢复选项/ }))
    expect(await messages().findByText(/连接中断/)).toBeInTheDocument()
    expect(messages().getByRole('button', { name: /恢复选项/ })).toBeInTheDocument()
    expect(bridge.send).not.toHaveBeenCalled()
  })

  const ask = (seq: number, question: string, replaces: number[]) =>
    emit({
      kind: 'entry',
      botId: 'chief',
      entry: {
        ...stamp(seq),
        kind: 'tool',
        name: 'ask_user',
        output: { question, answers: ['好', '不行'], replaces },
      },
    })

  it('keeps a draft for a replaced question until the user chooses where to send it', async () => {
    const user = userEvent.setup()
    renderApp()
    await ask(1, '明天发吗？', [])
    await user.click(messages().getByRole('button', { name: '回复「明天发吗？」' }))
    const input = screen.getByRole('textbox', { name: '回复…' })
    await user.type(input, '等我看过再发')
    await ask(2, '周五发吗？', [1])
    await user.type(input, '{enter}')
    expect(bridge.send).not.toHaveBeenCalled()
    expect(input).toHaveTextContent('等我看过再发')
    expect(screen.getByText(/请取消回复或选择新问题/)).toBeInTheDocument()
    await user.click(messages().getByRole('button', { name: '回复「周五发吗？」' }))
    await user.type(input, '{enter}')
    expect(bridge.send).toHaveBeenCalledWith('chief', '等我看过再发', [], 2, null)
  })

  const delayedReply = async () => {
    const user = userEvent.setup()
    const file = new File(['正文'], '清单.txt', { type: 'text/plain' })
    const read = Promise.withResolvers<ArrayBuffer>()
    vi.spyOn(file, 'arrayBuffer').mockReturnValue(read.promise)
    vi.mocked(bridge.send).mockRejectedValueOnce(new Error('问题已关闭'))
    renderApp()
    await ask(1, '明天发吗？', [])
    await user.click(messages().getByRole('button', { name: '回复「明天发吗？」' }))
    await user.upload(screen.getByLabelText('选择附件'), file)
    await user.type(screen.getByRole('textbox', { name: '回复…' }), '等我看过再发{enter}')
    expect(bridge.send).not.toHaveBeenCalled()
    return { user, finish: () => act(async () => read.resolve(new ArrayBuffer(2))) }
  }

  it('restores a refused reply and its file when the question changed during upload', async () => {
    const { user, finish } = await delayedReply()
    await ask(2, '周五发吗？', [1])
    await finish()
    expect(screen.getByRole('textbox', { name: '回复…' })).toHaveTextContent('等我看过再发')
    expect(screen.getByRole('button', { name: '移除 清单.txt' })).toBeInTheDocument()
    expect(bridge.send).toHaveBeenCalledTimes(1)
    await user.click(messages().getByRole('button', { name: '回复「周五发吗？」' }))
    await user.keyboard('{enter}')
    expect(bridge.send).toHaveBeenLastCalledWith(
      'chief',
      '等我看过再发',
      [expect.objectContaining({ name: '清单.txt' })],
      2,
      null,
    )
  })

  it('lets the user recover a refused reply without losing the next draft', async () => {
    const { user, finish } = await delayedReply()
    const box = () => screen.getByRole('textbox', { name: '跟 小满 说点什么' })
    await user.type(box(), '新的话题')
    await finish()
    expect(box()).toHaveTextContent('新的话题')
    await user.click(screen.getByRole('button', { name: /切换草稿/ }))
    expect(screen.getByRole('textbox', { name: '回复…' })).toHaveTextContent('等我看过再发')
    expect(screen.getByRole('button', { name: '移除 清单.txt' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /切换草稿/ }))
    expect(box()).toHaveTextContent('新的话题')
    expect(bridge.send).toHaveBeenCalledTimes(1)
  })

  it('drops the quote when it is cancelled, and keeps it to the chat it was picked in', async () => {
    const user = userEvent.setup()
    renderApp()
    await emit({ kind: 'entry', botId: 'chief', entry: { ...stamp(1), kind: 'bot', text: '好' } })
    await user.click(messages().getByRole('button', { name: '回复' }))
    await user.click(screen.getByRole('button', { name: '取消回复' }))
    expect(screen.getByRole('textbox', { name: '跟 小满 说点什么' })).toBeInTheDocument()

    await user.click(messages().getByRole('button', { name: '回复' }))
    await user.click(screen.getByRole('button', { name: /健身教练/ }))
    await user.type(screen.getByRole('textbox', { name: '跟 健身教练 说点什么' }), '你好{enter}')
    expect(bridge.send).toHaveBeenCalledWith('fitness', '你好', [], null, null)
    await user.click(within(screen.getByRole('group', { name: '置顶区' })).getByRole('button', { name: /小满/ }))
    expect(screen.getByRole('textbox', { name: '回复…' })).toBeInTheDocument()
  })

  it('drops only the quote from a draft when its message is deleted while another chat is open', async () => {
    const user = userEvent.setup()
    renderApp()
    await emit({ kind: 'entry', botId: 'chief', entry: { ...stamp(1), kind: 'bot', text: '待删除' } })
    await user.click(messages().getByRole('button', { name: '回复' }))
    await user.type(screen.getByRole('textbox', { name: '回复…' }), '看看附件')
    await user.upload(screen.getByLabelText('选择附件'), new File(['附件'], '内容.txt', { type: 'text/plain' }))
    await user.click(screen.getByRole('button', { name: /健身教练/ }))
    await emit({ kind: 'entry', botId: 'fitness', entry: { ...stamp(1), kind: 'bot', text: '保留' } })
    await user.click(messages().getByRole('button', { name: '回复' }))
    await emit({ kind: 'deleted', botId: 'chief', seqs: [1], count: 0, preview: { reply: '', lastAt: null } })
    expect(screen.getByRole('textbox', { name: '回复…' })).toBeInTheDocument()

    await user.click(within(screen.getByRole('group', { name: '置顶区' })).getByRole('button', { name: /小满/ }))
    expect(screen.queryByRole('button', { name: '取消回复' })).not.toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: '跟 小满 说点什么' }), '{enter}')
    expect(bridge.send).toHaveBeenCalledWith(
      'chief',
      '看看附件',
      [expect.objectContaining({ name: '内容.txt' })],
      null,
      null,
    )
  })

  it('shows above a sent message what it replies to', async () => {
    renderApp()
    await emit({
      kind: 'entry',
      botId: 'chief',
      entry: { ...stamp(2), kind: 'user', text: '第一件呢', quote: { seq: 1, text: '**三件事**要办' } },
    })
    expect(messages().getByText('三件事要办')).toBeInTheDocument()
  })

  it('copies a reply, and the id of the API call that wrote it, from its menu', async () => {
    const user = userEvent.setup()
    renderApp()
    await emit({
      kind: 'entry',
      botId: 'chief',
      entry: { ...stamp(1), kind: 'bot', text: '**好**', requestId: 'chatcmpl-42' },
    })
    await user.click(messages().getByRole('button', { name: '更多' }))
    await user.click(screen.getByRole('menuitem', { name: '复制' }))
    expect(await screen.findByRole('menuitem', { name: '已复制' })).toBeInTheDocument()
    expect(await navigator.clipboard.readText()).toBe('**好**')

    await user.click(messages().getByRole('button', { name: '更多' }))
    await user.click(screen.getByRole('menuitem', { name: '复制请求 ID' }))
    expect(await navigator.clipboard.readText()).toBe('chatcmpl-42')
  })

  it('says in its menu which model wrote a reply and when', async () => {
    const user = userEvent.setup()
    renderApp()
    const at = new Date('2026-11-21T15:05:00Z').getTime()
    await emit({
      kind: 'entry',
      botId: 'chief',
      entry: { seq: 1, at, kind: 'bot', text: '好', model: 'qwen/qwen3.8-27b' },
    })
    await user.click(messages().getByRole('button', { name: '更多' }))
    const menu = screen.getByRole('menu', { name: '消息菜单' })
    expect(within(menu).getByText('qwen/qwen3.8-27b')).toBeInTheDocument()
    expect(within(menu).getByText(/23:05/)).toBeInTheDocument()
  })

  it('says under a reply and in its menu that the main model stood in for one that could not be reached', async () => {
    const user = userEvent.setup()
    renderApp()
    await emit({
      kind: 'entry',
      botId: 'chief',
      entry: { ...stamp(1), kind: 'bot', text: '好', model: 'deepseek-flash', fallbackFrom: 'qwen/qwen3.8-27b' },
    })
    expect(messages().getByText(/连不上，这条用了主模型/)).toBeInTheDocument()
    await user.click(messages().getByRole('button', { name: '更多' }))
    const menu = screen.getByRole('menu', { name: '消息菜单' })
    expect(within(menu).getByText('qwen/qwen3.8-27b 连不上')).toBeInTheDocument()
    expect(within(menu).getByText('这条用了 deepseek-flash')).toBeInTheDocument()
  })

  it('offers no request id for a message the model did not write', async () => {
    const user = userEvent.setup()
    renderApp()
    await emit({ kind: 'entry', botId: 'chief', entry: { ...stamp(1), kind: 'user', text: '你好' } })
    await user.click(messages().getByRole('button', { name: '更多' }))
    expect(screen.getByRole('menuitem', { name: '复制' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: '复制请求 ID' })).not.toBeInTheDocument()
  })
})

describe('deleting, picking and sharing messages', () => {
  const messages = () => within(screen.getByTestId('messages'))
  const chat = async () => {
    renderApp()
    await emit({ kind: 'entry', botId: 'chief', entry: { ...stamp(1), kind: 'user', text: '你好' } })
    await emit({ kind: 'entry', botId: 'chief', entry: { ...stamp(2), kind: 'bot', text: '**好的**' } })
    await emit({ kind: 'entry', botId: 'chief', entry: { ...stamp(3), kind: 'user', text: '再见' } })
  }
  const startPicking = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(messages().getAllByRole('button', { name: '更多' })[0])
    await user.click(screen.getByRole('menuitem', { name: '多选' }))
    return screen.getByRole('toolbar', { name: '多选操作' })
  }

  it('keeps messages deleted on another device out of a history read already in progress', async () => {
    const history = Promise.withResolvers<Awaited<ReturnType<typeof bridge.history>>>()
    vi.mocked(bridge.history).mockReturnValueOnce(history.promise)
    renderApp()
    await emit({ kind: 'deleted', botId: 'chief', seqs: [2], count: 0, preview: { reply: '', lastAt: 1 } })
    await act(async () =>
      history.resolve([
        { ...stamp(1), kind: 'user', text: '保留这条' },
        { ...stamp(2), kind: 'bot', text: '已在手机上删除' },
      ]),
    )
    expect(messages().getByText('保留这条')).toBeInTheDocument()
    expect(messages().queryByText('已在手机上删除')).not.toBeInTheDocument()
  })

  it('deletes one message from its menu once confirmed, and keeps it when cancelled', async () => {
    const user = userEvent.setup()
    await chat()
    await user.click(messages().getAllByRole('button', { name: '更多' })[1])
    await user.click(screen.getByRole('menuitem', { name: '删除' }))
    await user.click(
      within(screen.getByRole('dialog', { name: '删除这条消息？' })).getByRole('button', { name: '取消' }),
    )
    expect(bridge.deleteMessages).not.toHaveBeenCalled()

    await user.click(messages().getAllByRole('button', { name: '更多' })[1])
    await user.click(screen.getByRole('menuitem', { name: '删除' }))
    await user.click(
      within(screen.getByRole('dialog', { name: '删除这条消息？' })).getByRole('button', { name: '删除' }),
    )
    expect(bridge.deleteMessages).toHaveBeenCalledWith('chief', [2])
    await waitFor(() => expect(messages().queryByText('好的')).not.toBeInTheDocument())
    expect(messages().getByText('你好')).toBeInTheDocument()
  })

  it('starts picking on a long press, picks more with a click and deletes them together', async () => {
    const user = userEvent.setup()
    await chat()
    fireEvent.pointerDown(messages().getByText('你好'), { button: 0 })
    const bar = await screen.findByRole('toolbar', { name: '多选操作' }, { timeout: 1500 })
    expect(bar).toHaveTextContent('已选 1 条')
    expect(screen.queryByRole('textbox', { name: '跟 小满 说点什么' })).not.toBeInTheDocument()

    await user.click(messages().getAllByRole('checkbox', { name: '选中这条消息' })[2])
    expect(bar).toHaveTextContent('已选 2 条')
    await user.click(within(bar).getByRole('button', { name: '删除' }))
    await user.click(
      within(screen.getByRole('dialog', { name: '删除 2 条消息？' })).getByRole('button', { name: '删除' }),
    )
    expect(bridge.deleteMessages).toHaveBeenCalledWith('chief', [1, 3])
    expect(screen.queryByRole('toolbar', { name: '多选操作' })).not.toBeInTheDocument()
    expect(await screen.findByRole('textbox', { name: '跟 小满 说点什么' })).toBeInTheDocument()
  })

  it('does not start picking on a short click', async () => {
    const user = userEvent.setup()
    await chat()
    await user.click(messages().getByText('你好'))
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(screen.queryByRole('toolbar', { name: '多选操作' })).not.toBeInTheDocument()
  })

  it('picks every message with ⌘A, none on a second press of 全选, and leaves on Esc', async () => {
    const user = userEvent.setup()
    await chat()
    const bar = await startPicking(user)
    await user.keyboard('{Meta>}a{/Meta}')
    expect(bar).toHaveTextContent('已选 3 条')
    await user.click(within(bar).getByRole('button', { name: '取消全选' }))
    expect(bar).toHaveTextContent('已选 0 条')
    expect(within(bar).getByRole('button', { name: '删除' })).toBeDisabled()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('toolbar', { name: '多选操作' })).not.toBeInTheDocument()
  })

  it('copies the picked messages as text, a paragraph each with who said it', async () => {
    const user = userEvent.setup()
    await chat()
    const bar = await startPicking(user)
    await user.click(messages().getAllByRole('checkbox', { name: '选中这条消息' })[1])
    await user.click(within(bar).getByRole('button', { name: '复制' }))
    expect(await within(bar).findByRole('button', { name: '已复制' })).toBeInTheDocument()
    expect(await navigator.clipboard.readText()).toBe('我：你好\n\n小满：**好的**')
  })

  it('lays the picked messages out on a share card, in the look chosen', async () => {
    const user = userEvent.setup()
    await chat()
    const bar = await startPicking(user)
    await user.click(within(bar).getByRole('button', { name: '分享图片' }))
    const dialog = screen.getByRole('dialog', { name: '分享图片' })
    expect(dialog).toHaveTextContent('和我的对话')
    expect(dialog).toHaveTextContent('你好')
    expect(dialog).not.toHaveTextContent('再见')
    await user.click(within(dialog).getByRole('button', { name: '深色' }))
    expect(within(dialog).getByRole('button', { name: '深色' })).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('the island at the top of the chat', () => {
  const said = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ ...stamp(index + 1), kind: 'user' as const, text: '在吗' }))
  const island = () => screen.findByRole('button', { name: /小满\s*Lv\.\s*2/ })

  const debugOff = () => localStorage.setItem('app:preferences', JSON.stringify({ isDebug: false }))

  it("shows the open bot's level, and its details on a click until Esc", async () => {
    debugOff()
    bridge = { ...fakeBridge(), history: vi.fn(async () => said(25)) }
    const user = userEvent.setup()
    renderApp()
    await user.click(await island())
    expect(screen.getByText('经验 0 / 10')).toBeInTheDocument()
    expect(screen.getByText('次对话').nextSibling).toHaveTextContent('5')
    await user.keyboard('{Escape}')
    expect(screen.queryByText('经验 0 / 10')).not.toBeInTheDocument()
  })

  it('explains the levels from the badge on the opened island, and goes back', async () => {
    debugOff()
    bridge = { ...fakeBridge(), history: vi.fn(async () => said(25)) }
    const user = userEvent.setup()
    renderApp()
    await user.click(await island())
    await user.click(screen.getByRole('button', { name: 'Lv.2 等级说明' }))
    expect(screen.getByText('怎么涨经验')).toBeInTheDocument()
    expect(screen.getByText(/Lv\.2 → 3 要 10，还差 10/)).toBeInTheDocument()
    expect(screen.queryByText('经验 0 / 10')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '返回' }))
    expect(screen.getByText('经验 0 / 10')).toBeInTheDocument()
  })

  it('turns debug mode on from the opened island and says so', async () => {
    debugOff()
    bridge = { ...fakeBridge(), history: vi.fn(async () => said(25)) }
    const user = userEvent.setup()
    renderApp()
    await user.click(await island())
    await user.click(screen.getByRole('button', { name: '调试模式', pressed: false }))
    expect(screen.getByText('调试模式已开启')).toBeInTheDocument()
    expect(bridge.setDebug).toHaveBeenLastCalledWith(true)
  })

  it('turns debug mode off from the opened island and says so', async () => {
    bridge = { ...fakeBridge(), history: vi.fn(async () => said(25)) }
    const user = userEvent.setup()
    renderApp()
    await user.click(await island())
    await user.click(screen.getByRole('button', { name: '调试模式', pressed: true }))
    expect(screen.getByText('调试模式已关闭')).toBeInTheDocument()
    expect(bridge.setDebug).toHaveBeenLastCalledWith(false)
  })

  it('announces a reply from another bot and opens that bot', async () => {
    const user = userEvent.setup()
    renderApp()
    await emit({ kind: 'entry', botId: 'secretary', entry: { ...stamp(1), kind: 'bot', text: '**提醒**已设好' } })
    expect(screen.getByText('提醒已设好')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '打开' }))
    expect(screen.getByRole('textbox', { name: '跟 秘书Bot 说点什么' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '打开' })).not.toBeInTheDocument()
  })

  it('keeps a task acknowledgement in its chat without popping up the island when both entries arrive together', async () => {
    const user = userEvent.setup()
    renderApp()
    const botId = 'secretary'
    const text = '任务已经开了，稍后给你结果。'
    await emit(
      {
        kind: 'entry',
        botId,
        entry: { ...stamp(1), kind: 'tool', name: 'start_task', input: { title: '调研' }, output: { taskId: 't1' } },
      },
      { kind: 'entry', botId, entry: { ...stamp(2), kind: 'bot', text } },
    )
    expect(screen.queryByRole('button', { name: '稍后' })).not.toBeInTheDocument()
    const pinned = screen.getByRole('group', { name: '置顶区' })
    await user.click(within(pinned).getByRole('button', { name: /秘书Bot/ }))
    expect(within(screen.getByTestId('messages')).getByText(text)).toBeInTheDocument()
  })

  function routinePair(seq: number, kind: 'unchanged' | 'review' = 'unchanged') {
    const taskId = 'task-' + seq
    return [
      {
        ...stamp(seq),
        kind: 'task-result' as const,
        taskId,
        title: '五仓库巡检',
        status: 'done' as const,
        isRoutine: true,
        text: '巡检结论' + seq,
      },
      {
        ...stamp(seq + 1),
        kind: 'bot' as const,
        text: '巡检回复' + seq,
        routineReport: { taskId, routineId: 'r1', kind },
      },
    ]
  }

  it('opens and closes all quiet reports in place and keeps their task conclusions accessible', async () => {
    bridge = { ...fakeBridge(), history: vi.fn(async () => [...routinePair(1), ...routinePair(3)]) }
    const user = userEvent.setup()
    renderApp()
    const group = await screen.findByRole('button', { name: /连续 2 轮无变化/, expanded: false })
    expect(screen.queryByText('巡检回复1')).not.toBeInTheDocument()
    await user.click(group)
    expect(screen.getByText('巡检回复3')).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: '五仓库巡检 · 已完成' })[0])
    expect(screen.getByText('巡检结论1')).toBeInTheDocument()
    await user.click(group)
    expect(screen.queryByText('巡检回复3')).not.toBeInTheDocument()
    expect(bridge.send).not.toHaveBeenCalled()
  })

  it('merges another live report while the group is open and keeps its original replies selectable', async () => {
    bridge = { ...fakeBridge(), history: vi.fn(async () => [...routinePair(1), ...routinePair(3)]) }
    const user = userEvent.setup()
    renderApp()
    await user.click(await screen.findByRole('button', { name: /连续 2 轮无变化/ }))
    for (const entry of routinePair(5)) await emit({ kind: 'entry', botId: 'chief', entry })
    expect(screen.getByRole('button', { name: /连续 3 轮无变化/, expanded: true })).toBeInTheDocument()
    const messages = within(screen.getByTestId('messages'))
    await user.click(messages.getAllByRole('button', { name: '更多' })[1])
    await user.click(screen.getByRole('menuitem', { name: '多选' }))
    expect(messages.getAllByRole('checkbox')).toHaveLength(3)
    expect(messages.getAllByRole('checkbox')[1]).toBeChecked()
  })

  it('reopens a collapsed group on each jump to the same search hit', async () => {
    const hit = {
      botId: 'chief',
      seq: 4,
      kind: 'bot' as const,
      at: Date.now(),
      snippet: [{ text: '巡检回复3', marked: true }],
    }
    bridge = {
      ...fakeBridge(),
      history: vi.fn(async () => [...routinePair(1), ...routinePair(3)]),
      searchChats: vi.fn(async () => ({
        groups: [{ botId: 'chief', count: 1, latestAt: hit.at, hits: [hit] }],
        elapsedMs: 1,
      })),
    }
    const user = userEvent.setup()
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    renderApp()
    for (const count of [1, 2]) {
      const group = await screen.findByRole('button', { name: /连续 2 轮无变化/, expanded: false })
      const search = screen.getByRole('searchbox', { name: '搜索 Bot 和聊天记录' })
      await user.clear(search)
      await user.type(search, '巡检回复3')
      await user.click(await screen.findByText('巡检回复3'))
      const messages = within(screen.getByTestId('messages'))
      expect(await messages.findByText('巡检回复3')).toHaveProperty('tagName', 'MARK')
      expect(scrollIntoView.mock.calls.length).toBeGreaterThanOrEqual(count)
      await user.click(group)
      expect(messages.queryByText('巡检回复3')).not.toBeInTheDocument()
    }
  })

  it('checks only requested historical reports and folds them after a review', async () => {
    const reviewRoutineReports = vi.fn(async () => {})
    bridge = {
      ...fakeBridge(),
      reviewRoutineReports,
      history: vi.fn(async () => [...routinePair(1, 'review'), ...routinePair(3, 'review')]),
    }
    const user = userEvent.setup()
    renderApp()
    await user.click((await screen.findAllByRole('button', { name: '五仓库巡检 · 已完成' }))[0])
    expect(reviewRoutineReports).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: /用主模型判断这 2 轮/ }))
    expect(reviewRoutineReports).toHaveBeenCalledWith('chief', [2, 4])
    await emit({
      kind: 'routine-reviews',
      botId: 'chief',
      reviews: [
        { taskId: 'task-1', replySeq: 2, isUnchanged: true },
        { taskId: 'task-3', replySeq: 4, isUnchanged: true },
      ],
    })
    expect(screen.getByRole('button', { name: /连续 2 轮无变化/, expanded: false })).toBeInTheDocument()
  })

  it('opens a task result restored without a model or a follow-up reply without rerunning it', async () => {
    const result = { kind: 'task-result', taskId: 't1', title: '排班', status: 'done', text: '九点集合' } as const
    bridge = { ...fakeBridge(), history: vi.fn(async () => [{ ...stamp(1), ...result }]) }
    const user = userEvent.setup()
    renderApp()
    const button = await screen.findByRole('button', { name: '排班 · 已完成', expanded: false })
    await user.click(button)
    expect(screen.getByText('九点集合')).toBeInTheDocument()
    await user.click(button)
    expect(screen.queryByText('九点集合')).not.toBeInTheDocument()
    expect(bridge.send).not.toHaveBeenCalled()
    expect(bridge.taskConclusion).not.toHaveBeenCalled()
  })

  it('loads a clipped conclusion only on expansion, using the chat entry and never a ref in the text', async () => {
    const result = {
      ...stamp(7),
      kind: 'task-result' as const,
      taskId: 't1',
      title: '排班',
      status: 'done' as const,
      text: '开头… (the conclusion has 3004 characters; open t1#88 with read_history for all of it, reading on as it says)',
    }
    bridge = {
      ...fakeBridge(),
      history: vi.fn(async () => [result]),
      taskConclusion: vi.fn(async () => '开头\n\n**九点集合**'),
    }
    const user = userEvent.setup()
    renderApp()
    const button = await screen.findByRole('button', { name: '排班 · 已完成' })
    expect(bridge.taskConclusion).not.toHaveBeenCalled()
    await user.click(button)
    expect(await screen.findByText('九点集合')).toBeInTheDocument()
    expect(screen.queryByText(/read_history/)).not.toBeInTheDocument()
    expect(bridge.taskConclusion).toHaveBeenCalledWith('chief', 7)
    await user.click(button)
    await user.click(button)
    expect(bridge.taskConclusion).toHaveBeenCalledTimes(1)
    expect(bridge.send).not.toHaveBeenCalled()
  })

  it('keeps a clipped preview on a failed read and retries without a new chat turn', async () => {
    const result = {
      ...stamp(8),
      kind: 'task-result' as const,
      taskId: 't2',
      title: '排班',
      status: 'done' as const,
      text: '已排妥…（结论共 3004 字，全文用 read_history 打开 t2#3，按提示续读）',
    }
    bridge = {
      ...fakeBridge(),
      history: vi.fn(async () => [result]),
      taskConclusion: vi.fn(async () => '已排妥，九点集合').mockRejectedValueOnce(new Error('读取失败')),
    }
    const user = userEvent.setup()
    renderApp()
    await user.click(await screen.findByRole('button', { name: '排班 · 已完成' }))
    expect(await screen.findByText(/已排妥/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '重新读取' }))
    expect(await screen.findByText('已排妥，九点集合')).toBeInTheDocument()
    expect(bridge.send).not.toHaveBeenCalled()
  })

  it('opens a delegated task from the original chat even when it has left the recent task list', async () => {
    const task: TaskView = {
      id: 't1',
      title: '上季复盘',
      status: 'done',
      statusText: '',
      createdAt: 100,
      endedAt: 500,
      requestedBy: 'chief',
      isRoutine: false,
    }
    const tool = {
      ...stamp(1),
      kind: 'tool' as const,
      name: 'start_task',
      input: { botId: 'secretary', title: task.title },
      output: { taskId: task.id },
    }
    bridge = {
      ...fakeBridge(),
      history: vi.fn(async (botId) => (botId === 'chief' ? [tool] : [])),
      taskProcess: vi.fn(async () => ({ task, process: null })),
    }
    const user = userEvent.setup()
    renderApp()
    await user.click(await screen.findByRole('button', { name: '查看任务 上季复盘' }))
    expect(bridge.taskProcess).toHaveBeenCalledWith('secretary', 't1')
    expect(await screen.findByRole('heading', { name: task.title })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '近况' }))
    expect(screen.queryByRole('button', { name: '查看任务 上季复盘' })).not.toBeInTheDocument()
  })

  it('announces a task of the open bot ending, with what following a flow earned', async () => {
    renderApp()
    const result = { kind: 'task-result', taskId: 't1', title: '竞品调研', status: 'done', text: '结论' } as const
    await emit({ kind: 'entry', botId: 'chief', entry: { ...stamp(1), ...result, flowId: 'f1' } })
    expect(screen.getByRole('button', { name: /任务完成\s*竞品调研\s*\+50 经验/ })).toBeInTheDocument()
  })

  it('celebrates when a message lifts the open bot to the next level', async () => {
    bridge = { ...fakeBridge(), history: vi.fn(async () => said(24)) }
    renderApp()
    expect(await screen.findAllByText('在吗')).toHaveLength(24) // the history has loaded
    await emit({ kind: 'entry', botId: 'chief', entry: { ...stamp(25), kind: 'user', text: '再来一个' } })
    expect(screen.getByText('信任升级')).toBeInTheDocument()
    expect(screen.getByText('升到 Lv.2')).toBeInTheDocument()
  })

  it('shows what the open bot is running in the background', async () => {
    const running: TaskView = {
      id: 't1',
      title: '竞品调研',
      status: 'running',
      statusText: '读网页',
      createdAt: Date.now(),
      endedAt: null,
      requestedBy: null,
      isRoutine: false,
    }
    bridge = {
      ...fakeBridge(),
      panel: vi.fn(async () => ({
        duty: dutyOf(''),
        routines: [],
        flows: [],
        skills: [],
        miniApps: [],
        library: [],
        tasks: [running],
        models: NO_MODELS,
      })),
    }
    renderApp()
    expect(await screen.findByRole('button', { name: /^竞品调研\s*0:0\d$/ })).toBeInTheDocument()
  })
})

describe('App before the onboarding has run', () => {
  it('leaves credential recovery to the onboarding step instead of opening settings over it', async () => {
    vi.mocked(bridge.getModelServices).mockResolvedValue({ ...NOTHING_CONNECTED, credentialIssue: 'unreadable' })
    render(<App bridge={bridge} needsOnboarding />)
    await emit({ kind: 'error', code: 'no-key', botId: 'chief', message: '401' })
    expect(bridge.getModelServices).toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toHaveAccessibleName(strings().onboarding.dialogLabel)
    expect(screen.queryByText(strings().models.credentials.unreadable)).toBeNull()
  })

  it('shows the onboarding first, saves nothing meanwhile and does not push the settings for the missing key', async () => {
    bridge = fakeBridge(false)
    render(<App bridge={bridge} needsOnboarding />)
    expect(screen.getByRole('dialog', { name: '初始引导' })).toBeInTheDocument()
    await waitFor(() => expect(bridge.getModelServices).toHaveBeenCalled())
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(bridge.saveSidebar).not.toHaveBeenCalled()
  })

  it('pins the secretary right after the main bot once the onboarding has hired', async () => {
    bridge = { ...fakeBridge(false), onboard: vi.fn(async () => [secretary()]) }
    const user = userEvent.setup()
    render(<App bridge={bridge} needsOnboarding />)
    await user.click(await screen.findByRole('button', { name: '确定' }))
    await user.click(await screen.findByRole('button', { name: '确定' }))
    await user.click(await screen.findByRole('button', { name: '下一步' }))
    await user.click(await screen.findByRole('button', { name: '跳过介绍' }))
    await user.click(await screen.findByRole('button', { name: '稍后再说' }))
    await user.click(await screen.findByRole('button', { name: '跳过' }))
    await emit({ kind: 'bot-created', bot: secretary() })
    const pinned = await screen.findByRole('group', { name: '置顶区' })
    await waitFor(() =>
      expect(
        within(pinned)
          .getAllByRole('button')
          .map((tile) => tile.textContent),
      ).toEqual(['CEO0/7', '秘书Bot']),
    )
  })

  it('puts a suggestion of the greeting into the message box without sending it', async () => {
    const user = userEvent.setup()
    renderApp()
    const suggestion = '每周一早上给我一份竞品动态'
    await emit({
      kind: 'entry',
      botId: 'chief',
      entry: { ...stamp(1), kind: 'bot', text: '你好', suggestions: [suggestion] },
    })
    await user.click(screen.getByRole('button', { name: suggestion }))
    expect(screen.getByRole('textbox', { name: '跟 小满 说点什么' }).textContent).toBe(suggestion)
    expect(bridge.send).not.toHaveBeenCalled()
  })
})

describe('新手指引', () => {
  it('opens its checklist from the main bot page', async () => {
    const { user } = renderDemoApp()
    await user.click(screen.getByRole('button', { name: /^新手指引/ }))
    expect(screen.getByRole('heading', { name: '新手指引' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: '跟 小满 说点什么' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '对话' }))
    expect(screen.getByRole('textbox', { name: '跟 小满 说点什么' })).toBeInTheDocument()
  })

  it('counts a message to the main bot as saying hi, on a card and on its tile', async () => {
    const { user } = renderDemoApp()
    await user.type(screen.getByRole('textbox', { name: '跟 小满 说点什么' }), '你好{enter}')
    expect(await screen.findByRole('status', { name: '新手指引做成了第 1 件' })).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: '置顶区' })).getByText('1/7')).toBeInTheDocument()
  })

  it('fills the message box when the user asks to be shown how to say hi', async () => {
    const { user } = renderDemoApp()
    await user.click(screen.getByRole('button', { name: /^新手指引/ }))
    await user.click(screen.getByRole('button', { name: '带我去做' }))
    expect(screen.getByRole('textbox', { name: '跟 小满 说点什么' })).toHaveTextContent('你能帮我做什么？')
  })

  it('counts every tab of the panel once seen', async () => {
    const { user } = renderDemoApp()
    await user.click(screen.getByRole('button', { name: '展开面板' }))
    const tabs = screen.getByRole('group', { name: '面板内容' })
    for (const name of ['Bot 核心', '自定义', '资料库']) await user.click(within(tabs).getByRole('button', { name }))
    expect(await screen.findByRole('status', { name: '新手指引做成了第 1 件' })).toBeInTheDocument()
  })

  it('waits for settings to close before showing one graduation card when a routine arrives during usage', async () => {
    const done = ['hello', 'island', 'hire', 'section', 'panel']
    localStorage.setItem('app:guide', JSON.stringify({ done }))
    const { user } = renderDemoApp(bridge)
    await user.click(screen.getByRole('button', { name: '用量' }))
    const usage = await screen.findByRole('dialog', { name: '用量' })
    await emit({
      kind: 'routines',
      botId: 'chief',
      routines: [
        { id: 'water', name: '喝水提醒', timezone: TIMEZONE, isEnabled: true, nextRunAt: Date.now() + 60_000 },
      ],
    })
    expect(screen.queryByRole('dialog', { name: '新手指引毕业了' })).not.toBeInTheDocument()
    await user.click(within(usage).getByRole('button', { name: '关闭' }))
    expect(await screen.findByRole('dialog', { name: '新手指引毕业了' })).toBeInTheDocument()
  })

  describe('with just usage left', () => {
    beforeEach(() => {
      const done = ['hello', 'island', 'hire', 'section', 'routine', 'panel']
      localStorage.setItem('app:guide', JSON.stringify({ done }))
    })

    const guideTab = () => screen.getByRole('button', { name: /^新手指引/ })

    it('lets the user read usage from the sidebar before graduating without visiting GitHub', async () => {
      const { user } = renderDemoApp()
      await user.click(guideTab())
      expect(screen.getByRole('button', { name: /查看用量统计/ })).toHaveAttribute('aria-expanded', 'true')
      await user.click(screen.getByRole('button', { name: '带我去做' }))
      expect(screen.getByRole('textbox', { name: '跟 小满 说点什么' })).toBeInTheDocument()
      expect(guideTab()).toHaveTextContent('6/7')

      await user.click(screen.getByRole('button', { name: '用量' }))
      const usage = await screen.findByRole('dialog', { name: '用量' })
      expect(await within(usage).findByRole('group', { name: '时间范围' }, { timeout: 3000 })).toBeInTheDocument()
      expect(screen.queryByRole('dialog', { name: '新手指引毕业了' })).not.toBeInTheDocument()
      await user.click(within(usage).getByRole('button', { name: '关闭' }))
      const finale = await screen.findByRole('dialog', { name: '新手指引毕业了' })
      await user.click(within(finale).getByRole('button', { name: '毕业' }))
      expect(screen.queryByRole('button', { name: /^新手指引/ })).not.toBeInTheDocument()
    })

    it('counts a visit to usage even when the user switches to another page before closing settings', async () => {
      const { user } = renderDemoApp()
      await user.click(screen.getByRole('button', { name: '设置' }))
      const settings = await screen.findByRole('dialog')
      await user.click(within(settings).getByRole('button', { name: '用量' }))
      expect(within(settings).getByRole('heading', { name: '用量' })).toBeInTheDocument()
      expect(guideTab()).toHaveTextContent('7/7')
      await user.click(within(settings).getByRole('button', { name: '通用' }))
      expect(within(settings).getByRole('heading', { name: '通用' })).toBeInTheDocument()
      await user.click(within(settings).getByRole('button', { name: '关闭' }))
      expect(await screen.findByRole('dialog', { name: '新手指引毕业了' })).toBeInTheDocument()
    })

    it('no longer counts changing the theme', async () => {
      const { user } = renderDemoApp()
      await user.click(screen.getByRole('button', { name: '设置' }))
      await user.click(screen.getByRole('button', { name: '通用' }))
      await user.selectOptions(screen.getByLabelText('主题'), '深色')
      expect(guideTab()).toHaveTextContent('6/7')
    })

    it('prevents a second GitHub visit after switching tabs while the first is still opening', async () => {
      const opened = Promise.withResolvers<void>()
      vi.mocked(bridge.openRepository).mockReturnValueOnce(opened.promise)
      const { user } = renderDemoApp(bridge)
      await user.click(guideTab())
      await user.click(screen.getByRole('link', { name: '去 GitHub' }))
      await user.click(screen.getByRole('button', { name: '对话' }))
      await user.click(guideTab())
      const pending = screen.getByRole('link', { name: '去 GitHub' })
      expect(pending).toHaveAttribute('aria-disabled', 'true')
      await user.click(pending)
      expect(bridge.openRepository).toHaveBeenCalledTimes(1)
      await act(async () => opened.resolve())
      expect(screen.getByText('谢谢你来看看 NewBot！')).toBeInTheDocument()
    })

    it('remembers the optional GitHub visit without counting it toward graduation', async () => {
      const { user, unmount } = renderDemoApp(bridge)
      await user.click(guideTab())
      expect(guideTab()).toHaveTextContent('6/7')
      await user.click(screen.getByRole('link', { name: '去 GitHub' }))
      expect(await screen.findByText('谢谢你来看看 NewBot！')).toBeInTheDocument()
      expect(guideTab()).toHaveTextContent('6/7')

      unmount()
      const reopened = renderDemoApp(bridge)
      await reopened.user.click(guideTab())
      expect(screen.getByText('谢谢你来看看 NewBot！')).toBeInTheDocument()
      expect(guideTab()).toHaveTextContent('6/7')
      expect(bridge.openRepository).toHaveBeenCalledTimes(1)
    })
  })

  it('still lets users who finished the old theme task graduate', async () => {
    localStorage.setItem(
      'app:guide',
      JSON.stringify({
        startedAt: 0,
        done: ['hello', 'island', 'hire', 'section', 'routine', 'panel', 'theme'],
        seenTabs: [],
        isGraduated: false,
      }),
    )
    const { user } = renderDemoApp()
    await user.click(screen.getByRole('button', { name: /^新手指引/ }))
    await user.click(screen.getByRole('button', { name: '毕业' }))
    expect(screen.queryByRole('button', { name: /^新手指引/ })).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '跟 小满 说点什么' })).toBeInTheDocument()
  })
})
