import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import type { BotModels, Entry } from '../../shared/bridge'
import type { ModelServicesView } from '../../shared/modelServices'
import { strings } from '../../shared/strings'
import { CustomModels } from './CustomTab'
import { PanelModels } from './PanelModels'

afterEach(cleanup)

const rowOf = (label: string) => {
  const row = within(screen.getByRole('list', { name: '模型' }))
    .getAllByRole('listitem')
    .find((item) => item.textContent?.startsWith(label))
  if (!row) throw new Error(`没有「${label}」这一行`)
  return within(row)
}

it('shows the model its tasks were switched to, apart from its chat', () => {
  const tasks = { accountId: 'qwen', model: 'qwen/qwen3.8-27b', isGone: false }
  render(<PanelModels models={{ main: 'deepseek-flash', chat: null, tasks }} entries={[]} />)
  expect(rowOf('聊天').getByText('deepseek-flash')).toBeInTheDocument()
  expect(rowOf('后台任务').getByText('qwen/qwen3.8-27b')).toBeInTheDocument()
  expect(rowOf('后台任务').getByText(/你在聊天里让它换的/)).toBeInTheDocument()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

it('says its tasks run on the main model once the account of their model is gone', () => {
  const tasks = { accountId: 'qwen', model: 'qwen/qwen3.8-27b', isGone: true }
  render(<PanelModels models={{ main: 'deepseek-flash', chat: null, tasks }} entries={[]} />)
  expect(rowOf('后台任务').getByText('账号已断开，用主模型 deepseek-flash')).toBeInTheDocument()
})

it('does not promise a fallback when no main model is configured', () => {
  const chat = { accountId: 'gone', model: 'qwen', isGone: true }
  render(<PanelModels models={{ main: null, chat, tasks: null }} entries={[]} />)
  expect(rowOf('聊天').getByText('账号已断开，尚未设置主模型')).toBeInTheDocument()
})

const main = 'deepseek-flash'
const account = {
  id: 'one',
  service: 'custom' as const,
  name: 'Demo',
  baseURL: 'https://one.test',
  keyHint: '••••1111',
}
const second = { ...account, id: 'two', baseURL: 'https://two.test', keyHint: '••••2222' }
const selected = { accountId: 'two', model: 'kimi', isGone: false }

function renderDesktop(models: BotModels = { main, chat: null, tasks: null }, entries: Entry[] = []) {
  const bridge = {
    getModelServices: vi.fn(
      async (): Promise<ModelServicesView> => ({
        accounts: [account, second],
        chat: { accountId: 'one', model: main },
        searchProvider: null,
        tavily: null,
      }),
    ),
    listModels: vi.fn(async (id: string) => (id === 'one' ? [main, 'kimi'] : ['kimi'])),
    setBotModel: vi.fn(async () => {}),
  }
  const onSuggest = vi.fn()
  render(<CustomModels models={models} entries={entries} botId="alice" bridge={bridge} onSuggest={onSuggest} />)
  return { user: userEvent.setup(), bridge, onSuggest }
}

it('prefills a change request without switching the model or reading the accounts', async () => {
  const { user, bridge, onSuggest } = renderDesktop()
  await user.click(screen.getByRole('button', { name: '在聊天里改' }))
  expect(onSuggest).toHaveBeenCalledWith([
    '帮我把聊天模型换成 ',
    '后台任务改用 ',
    '聊天跟随主模型',
    '后台任务跟随主模型',
  ])
  expect(bridge.getModelServices).not.toHaveBeenCalled()
  expect(bridge.setBotModel).not.toHaveBeenCalled()
})

it('lets a chat pin the current main model to its account instead of following future changes', async () => {
  const { user, bridge } = renderDesktop()
  await user.click(rowOf('聊天').getByRole('button'))
  expect(screen.getByRole('menu', { name: '聊天模型' })).toBeInTheDocument()
  expect(screen.getByRole('menuitemradio', { name: /跟随主模型/, checked: true })).toBeInTheDocument()
  await user.click(await screen.findByRole('menuitemradio', { name: /Demo.*deepseek-flash/, checked: false }))
  expect(bridge.setBotModel).toHaveBeenCalledWith('alice', 'chat', { accountId: 'one', model: main })
})

it('disambiguates the same model on two same-named accounts and switches only the task model', async () => {
  const { user, bridge } = renderDesktop({ main, chat: { ...selected, isManual: true }, tasks: selected })
  expect(rowOf('聊天').getByText('手动指定')).toBeInTheDocument()
  expect(rowOf('后台任务').getByText('在聊天中指定')).toBeInTheDocument()
  await user.click(rowOf('后台任务').getByRole('button'))
  expect(await screen.findByRole('menuitemradio', { name: /2222.*kimi/, checked: true })).toBeInTheDocument()
  await user.click(screen.getByRole('menuitemradio', { name: /1111.*kimi/, checked: false }))
  expect(bridge.setBotModel).toHaveBeenCalledWith('alice', 'tasks', { accountId: 'one', model: 'kimi' })
})

it.each(['unreadable', 'damaged'] as const)(
  'explains why the account list is empty when credentials are %s',
  async (credentialIssue) => {
    const { user, bridge } = renderDesktop({ main: null, chat: null, tasks: null })
    bridge.getModelServices.mockResolvedValue({
      accounts: [],
      chat: null,
      searchProvider: null,
      tavily: null,
      credentialIssue,
    })
    await user.click(rowOf(strings().bot.models.chat).getByRole('button'))
    expect(await screen.findByText(strings().models.credentials[credentialIssue])).toBeInTheDocument()
    expect(screen.queryByText(strings().models.menu.noAccounts)).toBeNull()
    expect(bridge.listModels).not.toHaveBeenCalled()
  },
)

it('still lists the environment model alongside the credential warning', async () => {
  const { user, bridge } = renderDesktop()
  bridge.getModelServices.mockResolvedValue({
    accounts: [account],
    chat: { accountId: account.id, model: main },
    searchProvider: null,
    tavily: null,
    credentialIssue: 'unreadable',
  })
  await user.click(rowOf(strings().bot.models.chat).getByRole('button'))
  expect(await screen.findByText(strings().models.credentials.unreadable)).toBeInTheDocument()
  expect(await screen.findByRole('menuitemradio', { name: /Demo.*deepseek-flash/ })).toBeInTheDocument()
})

it('allows resetting an unavailable account even when there are no accounts left', async () => {
  const { user, bridge } = renderDesktop({ main, chat: null, tasks: { ...selected, isGone: true } })
  bridge.getModelServices.mockResolvedValue({
    accounts: [],
    chat: { accountId: 'one', model: main },
    searchProvider: null,
    tavily: null,
  })
  expect(rowOf('后台任务').getByText(/账号已断开/)).toBeInTheDocument()
  await user.click(rowOf('后台任务').getByRole('button'))
  expect(await screen.findByText('还没有账号')).toBeInTheDocument()
  await user.click(screen.getByRole('menuitemradio', { name: /跟随主模型/ }))
  expect(bridge.setBotModel).toHaveBeenCalledWith('alice', 'tasks', null)
})

it('keeps the last fallback visible when a chat model was pinned manually', () => {
  renderDesktop({ main, chat: { ...selected, isManual: true }, tasks: null }, [
    { kind: 'bot', seq: 1, at: 1, text: 'done', model: 'last-main', fallbackFrom: 'kimi' },
  ])
  expect(rowOf('聊天').getByText('上次连不上，用了主模型 last-main')).toBeInTheDocument()
})

it('explains why a bot still needs the main model even after choosing individual models', async () => {
  const { user, bridge } = renderDesktop({ main: null, chat: selected, tasks: selected })
  expect(screen.getByText(/设置 → 模型服务/)).toBeInTheDocument()
  await user.click(rowOf('聊天').getByRole('button'))
  await user.click(screen.getByRole('menuitemradio', { name: /跟随主模型/ }))
  expect(bridge.setBotModel).toHaveBeenCalledWith('alice', 'chat', null)
})

it('keeps working accounts selectable while another account is still loading', async () => {
  const { user, bridge } = renderDesktop()
  bridge.listModels.mockImplementationOnce(() => new Promise<string[]>(() => {}))
  await user.click(rowOf('聊天').getByRole('button'))
  const item = await screen.findByRole('menuitemradio', { name: /kimi/ })
  expect(screen.getByText(/正在读取模型/)).toBeInTheDocument()
  await user.click(item)
  expect(bridge.setBotModel).toHaveBeenCalledWith('alice', 'chat', { accountId: 'two', model: 'kimi' })
})

it('shows an account lookup failure while still offering to follow the main model', async () => {
  const { user, bridge } = renderDesktop({ main, chat: selected, tasks: null })
  bridge.getModelServices.mockRejectedValueOnce(new Error('accounts unavailable'))
  await user.click(rowOf('聊天').getByRole('button'))
  expect(await screen.findByText(/accounts unavailable/)).toBeInTheDocument()
  await user.click(screen.getByRole('menuitemradio', { name: /跟随主模型/ }))
  expect(bridge.setBotModel).toHaveBeenCalledWith('alice', 'chat', null)
})

it('does not rewrite a chat choice when its already selected model is clicked', async () => {
  const { user, bridge } = renderDesktop({ main, chat: selected, tasks: null })
  const button = rowOf('聊天').getByRole('button')
  await user.click(button)
  await user.click(await screen.findByRole('menuitemradio', { name: /2222.*kimi/, checked: true }))
  expect(bridge.setBotModel).not.toHaveBeenCalled()
  expect(button).toHaveFocus()
})

it('shows account and save failures without claiming that the selection changed', async () => {
  const { user, bridge } = renderDesktop()
  bridge.listModels.mockRejectedValueOnce(new Error('account offline'))
  bridge.setBotModel.mockRejectedValueOnce(new Error('write failed'))
  await user.click(rowOf('聊天').getByRole('button'))
  expect(await screen.findByText(/account offline/)).toBeInTheDocument()
  await user.click(await screen.findByRole('menuitemradio', { name: /kimi/ }))
  expect(await screen.findByRole('alert')).toHaveTextContent('write failed')
  expect(rowOf('聊天').getByText('跟随主模型')).toBeInTheDocument()
})

it('can search a long list and move to a match with the keyboard', async () => {
  const { user, bridge } = renderDesktop()
  bridge.listModels.mockResolvedValueOnce(Array.from({ length: 60 }, (_, index) => `model-${index}`))
  await user.click(rowOf('聊天').getByRole('button'))
  await user.type(await screen.findByRole('searchbox'), 'MODEL-57')
  expect(screen.queryByRole('menuitemradio', { name: /model-56/ })).not.toBeInTheDocument()
  await user.keyboard('{ArrowDown}{Enter}')
  expect(bridge.setBotModel).toHaveBeenCalledWith('alice', 'chat', { accountId: 'one', model: 'model-57' })
})

it('can reach search by keyboard and keeps focus there as the selected model comes back into view', async () => {
  const { user, bridge } = renderDesktop({ main, chat: selected, tasks: null })
  bridge.listModels.mockResolvedValueOnce(Array.from({ length: 20 }, (_, index) => `model-${index}`))
  await user.click(rowOf('聊天').getByRole('button'))
  const input = await screen.findByRole('searchbox')
  await user.tab()
  expect(input).toHaveFocus()
  await user.keyboard('notfound')
  expect(screen.getByText('没有匹配的模型')).toBeInTheDocument()
  await user.clear(input)
  expect(input).toHaveFocus()
  expect(bridge.setBotModel).not.toHaveBeenCalled()
})

it('returns focus to the row when the menu is dismissed by keyboard', async () => {
  const { user, bridge } = renderDesktop()
  const row = rowOf('聊天').getByRole('button')
  await user.click(row)
  await screen.findByRole('menuitemradio', { name: /2222.*kimi/ })
  await user.keyboard('{End}')
  expect(screen.getByRole('menuitemradio', { name: /2222.*kimi/ })).toHaveFocus()
  await user.keyboard('{Escape}')
  expect(row).toHaveFocus()
  expect(row).toHaveAttribute('aria-expanded', 'false')
  expect(bridge.setBotModel).not.toHaveBeenCalled()
})
