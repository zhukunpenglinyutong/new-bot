import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AnimatePresence } from 'motion/react'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import type { AccountSaveResult, ModelProtocol, ModelServicesView } from '../../shared/modelServices'
import { strings } from '../../shared/strings'
import { ModelSettings } from './ModelSettings'

afterEach(cleanup)

const DEEPSEEK = {
  id: 'deepseek',
  service: 'deepseek' as const,
  name: 'DeepSeek',
  baseURL: 'https://api.deepseek.com',
  keyHint: '••••1234',
}
const OPENAI = {
  id: 'openai',
  service: 'openai' as const,
  name: 'OpenAI',
  baseURL: 'https://api.openai.com/v1',
  keyHint: '••••5678',
}
const CONNECTED: ModelServicesView = {
  accounts: [DEEPSEEK],
  chat: { accountId: 'deepseek', model: 'deepseek-flash' },
  searchProvider: 'deepseek',
  tavily: null,
}
const CUSTOM = { ...OPENAI, id: 'relay', name: '公司', service: 'custom' as const, baseURL: 'https://relay.example/v1' }
const TAVILY = { endpoint: 'https://api.tavily.com/search', keyHint: '••••9012' }
const WITH_TAVILY: ModelServicesView = { ...CONNECTED, searchProvider: 'tavily', tavily: TAVILY }

function renderPage(services = CONNECTED) {
  const bridge = {
    listModels: vi.fn(async (accountId: string) =>
      accountId === 'openai' ? ['gpt-5'] : ['deepseek-flash', 'deepseek-pro'],
    ),
    setChatModel: vi.fn(async () => services),
    setSearchProvider: vi.fn(async () => services),
    saveTavily: vi.fn(async () => services),
    removeTavily: vi.fn(async () => services),
    saveAccount: vi.fn(async (): Promise<AccountSaveResult> => services),
    previewAccount: vi.fn(async () => ['one', 'two']),
    testAccount: vi.fn(async (): Promise<ModelProtocol | null> => null),
    removeAccount: vi.fn(async () => services),
  }
  const onServicesChange = vi.fn()
  function Page() {
    const [current, setCurrent] = useState(services)
    return (
      <AnimatePresence>
        <ModelSettings
          bridge={bridge}
          services={current}
          onServicesChange={(next) => {
            setCurrent(next)
            onServicesChange(next)
          }}
        />
      </AnimatePresence>
    )
  }
  render(<Page />)
  return { bridge, onServicesChange, user: userEvent.setup() }
}

it('splits a pasted endpoint and saves only the base URL and selected protocol', async () => {
  const { user, bridge } = renderPage()
  await user.click(screen.getByRole('button', { name: '添加账号' }))
  await user.click(await screen.findByRole('button', { name: /^自定义接口/ }))
  expect(screen.getByRole('dialog', { name: '添加自定义接口' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '接口协议 Chat Completions' })).toBeInTheDocument()
  await user.type(screen.getByLabelText('名称'), '公司')
  const address = screen.getByLabelText('接口地址')
  await user.click(address)
  await user.paste('https://relay.example/v1/messages')
  expect(address).toHaveValue(CUSTOM.baseURL)
  await user.click(screen.getByRole('button', { name: '接口协议 Messages' }))
  const responses = await screen.findByRole('menuitemcheckbox', { name: 'Responses' })
  expect(responses).toHaveTextContent('/responses')
  await user.click(responses)
  await user.click(screen.getByRole('button', { name: '添加' }))
  expect(bridge.saveAccount).toHaveBeenCalledWith(
    { id: null, service: 'custom', name: '公司', baseURL: CUSTOM.baseURL, apiKey: '', protocol: 'responses' },
    null,
  )
  expect(bridge.testAccount).not.toHaveBeenCalled()
})

it('clears and hides the current key when the address changes and requires a new key for a saved secret', async () => {
  const { user } = renderPage({ ...CONNECTED, accounts: [CUSTOM] })
  await user.click(screen.getByRole('button', { name: /^公司.*Chat Completions/ }))
  const key = screen.getByLabelText('API Key')
  await user.type(key, 'sk-private')
  await user.click(screen.getByRole('button', { name: '显示 Key' }))
  await user.type(screen.getByLabelText('接口地址'), '/other')
  expect(screen.getByLabelText('API Key')).toHaveValue('')
  expect(screen.getByLabelText('API Key')).toHaveAttribute('type', 'password')
  expect(screen.getByRole('button', { name: '保存' })).toBeDisabled()
  expect(screen.getByRole('button', { name: '测试连接' })).toBeDisabled()
})

it('keeps a path starting with an endpoint name intact while it is still being typed', async () => {
  const { user, bridge } = renderPage({ ...CONNECTED, accounts: [{ ...CUSTOM, keyHint: '' }] })
  await user.click(screen.getByRole('button', { name: /^公司/ }))
  const address = screen.getByLabelText('接口地址')
  await user.type(address, '/messages-proxy/v1/responses{enter}')
  expect(bridge.saveAccount).toHaveBeenCalledWith(
    expect.objectContaining({ baseURL: CUSTOM.baseURL + '/messages-proxy/v1', protocol: 'responses' }),
    null,
  )
})

it('treats an existing account address as a base URL even when it ends with a protocol path', async () => {
  const baseURL = CUSTOM.baseURL + '/messages'
  const { user, bridge } = renderPage({ ...CONNECTED, accounts: [{ ...CUSTOM, baseURL }] })
  await user.click(screen.getByRole('button', { name: /^公司/ }))
  expect(screen.getByRole('button', { name: '保存' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: '测试连接' }))
  expect(bridge.previewAccount).toHaveBeenCalledWith(expect.objectContaining({ baseURL, protocol: 'chat' }))
  expect(await screen.findByRole('dialog', { name: '测试连接' })).toHaveTextContent(baseURL + '/chat/completions')
})

it('splits only the final endpoint from a pasted URL with a protocol path in its prefix', async () => {
  const { user, bridge } = renderPage({ ...CONNECTED, accounts: [{ ...CUSTOM, keyHint: '' }] })
  await user.click(screen.getByRole('button', { name: /^公司/ }))
  const address = screen.getByLabelText('接口地址')
  await user.clear(address)
  await user.paste(CUSTOM.baseURL + '/messages/responses')
  await user.tab()
  expect(address).toHaveValue(CUSTOM.baseURL + '/messages')
  await user.click(screen.getByRole('button', { name: '保存' }))
  expect(bridge.saveAccount).toHaveBeenCalledWith(
    expect.objectContaining({ baseURL: CUSTOM.baseURL + '/messages', protocol: 'responses' }),
    null,
  )
})

it('offers a manual ID only when the endpoint lists no models and asks before clearing the main model', async () => {
  const { user, bridge, onServicesChange } = renderPage({
    ...CONNECTED,
    accounts: [{ ...CUSTOM, protocol: 'messages' }],
    chat: { accountId: CUSTOM.id, model: 'legacy' },
  })
  bridge.saveAccount
    .mockResolvedValueOnce({ kind: 'manual' })
    .mockResolvedValueOnce({ kind: 'confirm', model: 'legacy' })
    .mockResolvedValueOnce({
      ...CONNECTED,
      chat: null,
      accounts: [{ ...CUSTOM, protocol: 'responses', manualModel: 'new-model' }],
    })
  bridge.listModels.mockResolvedValue(['new-model'])
  await user.click(screen.getByRole('button', { name: /^公司.*Messages/ }))
  await user.click(screen.getByRole('button', { name: '接口协议 Messages' }))
  await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Responses' }))
  expect(screen.queryByLabelText('模型 ID')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '保存' }))
  expect(await screen.findByText('接口未提供模型列表，请手动填写。')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '保存' })).toBeDisabled()
  await user.type(screen.getByLabelText('模型 ID'), 'new-model{enter}')
  const confirm = await screen.findByRole('dialog', { name: '主模型需要重新选择' })
  expect(confirm).toHaveTextContent('legacy')
  expect(onServicesChange).not.toHaveBeenCalled()
  expect(bridge.saveAccount).toHaveBeenCalledTimes(2)
  await user.click(within(confirm).getByRole('button', { name: '保存并选择' }))
  expect(bridge.saveAccount).toHaveBeenLastCalledWith(
    expect.objectContaining({
      id: 'relay',
      protocol: 'responses',
      manualModel: 'new-model',
      replaceModel: 'legacy',
    }),
    null,
  )
  expect(bridge.testAccount).not.toHaveBeenCalled()
  expect(await screen.findByRole('option', { name: 'new-model' })).toBeInTheDocument()
  expect(screen.getByRole('combobox', { name: '搜索模型或服务商' })).toHaveFocus()
})

it('preserves the saved manual ID until the user switches back to automatic discovery', async () => {
  const { user, bridge } = renderPage({
    ...CONNECTED,
    accounts: [{ ...CUSTOM, protocol: 'messages', manualModel: 'custom-model' }],
  })
  await user.click(screen.getByRole('button', { name: /^公司/ }))
  expect(screen.getByLabelText('模型 ID')).toHaveValue('custom-model')
  expect(screen.getByRole('button', { name: '保存' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: '自动获取' }))
  expect(screen.queryByLabelText('模型 ID')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '保存' }))
  expect(bridge.saveAccount).toHaveBeenCalledWith(
    expect.not.objectContaining({ manualModel: expect.any(String) }),
    null,
  )
})

it('shows the new OpenAI protocol in the test confirmation without sending on cancel', async () => {
  const { user, bridge } = renderPage()
  await user.click(screen.getByRole('button', { name: '添加账号' }))
  await user.click(await screen.findByRole('button', { name: /^OpenAI/ }))
  await user.type(screen.getByLabelText('API Key'), 'sk-test')
  await user.click(screen.getByRole('button', { name: '测试连接' }))
  const confirm = await screen.findByRole('dialog', { name: '测试连接' })
  expect(confirm).toHaveTextContent('https://api.openai.com/v1/responses')
  await user.click(within(confirm).getByRole('button', { name: '取消' }))
  expect(bridge.testAccount).not.toHaveBeenCalled()
  expect(bridge.saveAccount).not.toHaveBeenCalled()
  expect(screen.getByLabelText('API Key')).toHaveValue('sk-test')
})

it('shows the proxy protocol when testing an existing OpenAI account at a new address', async () => {
  const { user } = renderPage({ ...CONNECTED, accounts: [DEEPSEEK, { ...OPENAI, protocol: 'responses' }] })
  await user.click(screen.getByRole('button', { name: /^OpenAI/ }))
  await user.click(screen.getByRole('button', { name: '自定义接口地址' }))
  const address = screen.getByLabelText('接口地址')
  await user.clear(address)
  await user.paste(CUSTOM.baseURL)
  await user.type(screen.getByLabelText('API Key'), 'sk-proxy')
  await user.click(screen.getByRole('button', { name: '测试连接' }))
  expect(await screen.findByRole('dialog', { name: '测试连接' })).toHaveTextContent(
    CUSTOM.baseURL + '/chat/completions',
  )
})

it('requires explicit confirmation before testing the chosen model and never saves it', async () => {
  const { user, bridge, onServicesChange } = renderPage()
  await user.click(screen.getByRole('button', { name: /DeepSeek.*在用/ }))
  expect(screen.queryByText('接口协议')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '测试连接' }))
  const confirm = await screen.findByRole('dialog', { name: '测试连接' })
  expect(confirm).toHaveTextContent('https://api.deepseek.com/chat/completions')
  expect(confirm).toHaveTextContent('可能产生少量费用')
  expect(bridge.testAccount).not.toHaveBeenCalled()
  await user.selectOptions(within(confirm).getByLabelText('测试模型'), 'two')
  await user.click(within(confirm).getByRole('button', { name: '发送测试' }))
  expect(bridge.testAccount).toHaveBeenCalledWith(expect.objectContaining({ id: 'deepseek', apiKey: '' }), 'two')
  expect(await screen.findByText('two 已回复测试消息')).toBeInTheDocument()
  expect(bridge.saveAccount).not.toHaveBeenCalled()
  expect(onServicesChange).not.toHaveBeenCalled()
})

it('offers a protocol suggested by the service only after a test without silently switching or retrying', async () => {
  const { user, bridge } = renderPage({ ...CONNECTED, accounts: [CUSTOM] })
  bridge.previewAccount.mockResolvedValueOnce([]).mockResolvedValueOnce(['new-model'])
  bridge.testAccount.mockResolvedValueOnce('responses')
  await user.click(screen.getByRole('button', { name: /^公司/ }))
  await user.click(screen.getByRole('button', { name: '测试连接' }))
  await user.type(await screen.findByLabelText('模型 ID'), 'new-model')
  await user.click(screen.getByRole('button', { name: '测试连接' }))
  expect(bridge.previewAccount).toHaveBeenLastCalledWith(expect.objectContaining({ manualModel: 'new-model' }))
  await user.click(await screen.findByRole('button', { name: '发送测试' }))
  expect(bridge.testAccount).toHaveBeenCalledWith(expect.objectContaining({ manualModel: 'new-model' }), 'new-model')
  const suggestion = await screen.findByRole('button', { name: '改用 Responses' })
  expect(screen.getByRole('button', { name: '保存' })).toBeDisabled()
  expect(screen.getByRole('button', { name: '接口协议 Chat Completions' })).toBeInTheDocument()
  await user.click(suggestion)
  expect(screen.getByRole('button', { name: '接口协议 Responses' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '保存' })).toBeEnabled()
  expect(bridge.testAccount).toHaveBeenCalledTimes(1)
  expect(bridge.saveAccount).not.toHaveBeenCalled()
})

it('keeps the account unchanged when the user cancels clearing a missing main model', async () => {
  const { user, bridge, onServicesChange } = renderPage({
    ...CONNECTED,
    accounts: [{ ...CUSTOM, manualModel: 'legacy' }],
    chat: { accountId: CUSTOM.id, model: 'legacy' },
  })
  bridge.saveAccount.mockResolvedValueOnce({ kind: 'confirm', model: 'legacy' })
  await user.click(screen.getByRole('button', { name: /^公司/ }))
  await user.type(screen.getByLabelText('模型 ID'), '-new{enter}')
  const confirm = await screen.findByRole('dialog', { name: '主模型需要重新选择' })
  await user.click(within(confirm).getByRole('button', { name: '取消' }))
  expect(screen.getByLabelText('模型 ID')).toHaveValue('legacy-new')
  expect(bridge.saveAccount).toHaveBeenCalledTimes(1)
  expect(onServicesChange).not.toHaveBeenCalled()
  expect(bridge.listModels).not.toHaveBeenCalled()
})

async function clickBackdrop(user: ReturnType<typeof userEvent.setup>) {
  const dialog = screen.getByRole('dialog')
  await user.click(dialog)
  await waitFor(() => expect(dialog).not.toBeInTheDocument())
}

it('restores the first DeepSeek form with its key masked when reopened from Add account', async () => {
  const { user, bridge } = renderPage({ accounts: [], chat: null, searchProvider: null, tavily: null })
  await user.click(screen.getByRole('button', { name: '自定义接口地址' }))
  const address = screen.getByLabelText('接口地址')
  await user.clear(address)
  await user.type(address, 'https://proxy.example/v1')
  await user.type(screen.getByLabelText('API Key'), 'sk-draft')
  await user.click(screen.getByRole('button', { name: '显示 Key' }))
  await clickBackdrop(user)
  expect(bridge.saveAccount).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: '添加账号' }))
  await user.click(await screen.findByRole('button', { name: /^DeepSeek/ }))
  expect(screen.getByLabelText('API Key')).toHaveValue('sk-draft')
  expect(screen.getByLabelText('API Key')).toHaveAttribute('type', 'password')
  expect(screen.getByLabelText('接口地址')).toHaveValue('https://proxy.example/v1')
})

it('never carries a custom DeepSeek address or key into built-in search', async () => {
  const { user } = renderPage({ accounts: [], chat: null, searchProvider: null, tavily: null })
  await user.click(screen.getByRole('button', { name: '自定义接口地址' }))
  await user.type(screen.getByLabelText('接口地址'), '/proxy')
  await user.type(screen.getByLabelText('API Key'), 'sk-proxy')
  await clickBackdrop(user)
  await user.click(screen.getByRole('button', { name: '未开启' }))
  await user.click(await screen.findByRole('menuitemcheckbox', { name: 'DeepSeek 内置搜索' }))
  expect(screen.getByLabelText('API Key')).toHaveValue('')
  expect(screen.queryByLabelText('接口地址')).not.toBeInTheDocument()
})

it('does not revive a previous DeepSeek key after connecting through search and disconnecting', async () => {
  const empty = { accounts: [], chat: null, searchProvider: null, tavily: null }
  const { user, bridge } = renderPage(empty)
  await user.type(screen.getByLabelText('API Key'), 'sk-draft')
  await clickBackdrop(user)
  bridge.saveAccount.mockResolvedValue(CONNECTED)
  await user.click(screen.getByRole('button', { name: '未开启' }))
  await user.click(await screen.findByRole('menuitemcheckbox', { name: 'DeepSeek 内置搜索' }))
  await user.type(screen.getByLabelText('API Key'), 'sk-search{enter}')
  await user.click(await screen.findByRole('button', { name: /DeepSeek.*在用/ }))
  await user.click(screen.getByRole('button', { name: '断开' }))
  const confirm = await screen.findByRole('dialog', { name: '断开 DeepSeek？' })
  await user.click(within(confirm).getByRole('button', { name: '断开' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await user.click(screen.getByRole('button', { name: '添加账号' }))
  await user.click(await screen.findByRole('button', { name: /^DeepSeek/ }))
  expect(screen.getByLabelText('API Key')).toHaveValue('')
})

it('does not reuse a restored key when changing to a different model endpoint', async () => {
  const { user } = renderPage()
  const open = () => user.click(screen.getByRole('button', { name: /DeepSeek.*在用/ }))
  await open()
  await user.type(screen.getByLabelText('API Key'), 'sk-private')
  await clickBackdrop(user)
  await open()
  await user.click(screen.getByRole('button', { name: '自定义接口地址' }))
  await user.clear(screen.getByLabelText('接口地址'))
  await user.type(screen.getByLabelText('接口地址'), 'https://other.example/v1')
  expect(screen.getByLabelText('API Key')).toHaveValue('')
  expect(screen.getByRole('button', { name: '保存' })).toBeDisabled()
})

it('keeps partial edits separate for two accounts on the same compatible service', async () => {
  const first = { ...OPENAI, id: 'first', service: 'custom' as const, name: '公司' }
  const second = { ...first, id: 'second', name: '家里' }
  const { user } = renderPage({ ...CONNECTED, accounts: [DEEPSEEK, first, second] })
  await user.click(screen.getByRole('button', { name: /^公司/ }))
  await user.type(screen.getByLabelText('名称'), '内网')
  await user.type(screen.getByLabelText('API Key'), 'sk-work')
  await clickBackdrop(user)
  await user.click(screen.getByRole('button', { name: /^家里/ }))
  expect(screen.getByLabelText('API Key')).toHaveValue('')
  expect(screen.getByLabelText('名称')).toHaveValue('家里')
  await user.type(screen.getByLabelText('API Key'), 'sk-home')
  await clickBackdrop(user)
  await user.click(screen.getByRole('button', { name: /^公司/ }))
  expect(screen.getByLabelText('名称')).toHaveValue('公司内网')
  expect(screen.getByLabelText('API Key')).toHaveValue('sk-work')
})

it.each(['取消', '关闭', '保存'])('clears an account draft after choosing %s', async (action) => {
  const { user } = renderPage()
  const open = () => user.click(screen.getByRole('button', { name: /DeepSeek.*在用/ }))
  await open()
  await user.type(screen.getByLabelText('API Key'), 'sk-test')
  await clickBackdrop(user)
  await open()
  expect(screen.getByLabelText('API Key')).toHaveValue('sk-test')
  await user.click(screen.getByRole('button', { name: action }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await open()
  expect(screen.getByLabelText('API Key')).toHaveValue('')
})

it('restores the Tavily key with its endpoint only until the user cancels', async () => {
  const { user } = renderPage()
  const open = async () => {
    await user.click(screen.getByRole('button', { name: 'DeepSeek 内置搜索' }))
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Tavily' }))
  }
  await open()
  await user.click(screen.getByRole('button', { name: '自定义接口地址' }))
  await user.type(screen.getByLabelText('接口地址'), '/custom')
  await user.type(screen.getByLabelText('API Key'), 'tvly-test')
  await clickBackdrop(user)
  await open()
  expect(screen.getByLabelText('接口地址')).toHaveValue(TAVILY.endpoint + '/custom')
  expect(screen.getByLabelText('API Key')).toHaveValue('tvly-test')
  await user.click(screen.getByRole('button', { name: '取消' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await open()
  expect(screen.queryByLabelText('接口地址')).not.toBeInTheDocument()
  expect(screen.getByLabelText('API Key')).toHaveValue('')
})

it('switches the main model to another model of the account and says it is saved', async () => {
  const { bridge, user } = renderPage()
  await user.click(screen.getByRole('button', { name: /deepseek-flash/ }))
  await user.click(await screen.findByRole('option', { name: 'deepseek-pro' }))
  expect(bridge.setChatModel).toHaveBeenCalledWith({ accountId: 'deepseek', model: 'deepseek-pro' })
  expect(await screen.findByText('已保存')).toBeInTheDocument()
})

it('searches across accounts by service and model with mixed case and spaces', async () => {
  const { user, bridge } = renderPage({ ...CONNECTED, accounts: [DEEPSEEK, OPENAI] })
  bridge.listModels.mockImplementation(async (id) =>
    id === 'openai' ? ['gpt-5', 'gpt-4.1'] : ['deepseek-flash', 'gpt-5'],
  )
  await user.click(screen.getByRole('button', { name: /deepseek-flash/ }))
  const search = screen.getByRole('combobox', { name: '搜索模型或服务商' })
  expect(search).toHaveFocus()
  await user.type(search, ' GPT-5  openai ')
  expect(screen.getByRole('option')).toHaveAccessibleName('gpt-5')
  expect(screen.getByRole('option')).toHaveAccessibleDescription('OpenAI')
  await user.keyboard('{Enter}')
  expect(bridge.setChatModel).toHaveBeenCalledWith({ accountId: 'openai', model: 'gpt-5' })
})

it('keeps the query while filtering two identical model names by account', async () => {
  const { bridge, user } = renderPage({ ...CONNECTED, accounts: [DEEPSEEK, OPENAI] })
  bridge.listModels.mockResolvedValue(['deepseek-flash', 'deepseek-pro'])
  await user.click(screen.getByRole('button', { name: /deepseek-flash/ }))
  const search = screen.getByRole('combobox')
  await user.type(search, 'flash')
  expect(screen.getByRole('option', { selected: true })).toHaveAccessibleDescription('DeepSeek')
  expect(screen.getByRole('option', { selected: false })).toHaveAccessibleDescription('OpenAI')
  await user.click(screen.getByRole('button', { name: 'OpenAI' }))
  expect(search).toHaveValue('flash')
  expect(screen.getByRole('option')).toHaveAccessibleDescription('OpenAI')
  await user.click(screen.getByRole('button', { name: '全部模型' }))
  await user.click(screen.getByRole('option', { name: 'deepseek-flash', selected: false }))
  expect(bridge.setChatModel).toHaveBeenCalledWith({ accountId: 'openai', model: 'deepseek-flash' })
})

it('clears a search without matches before Escape closes the picker and restores focus', async () => {
  const { user, bridge } = renderPage()
  const trigger = screen.getByRole('button', { name: /deepseek-flash/ })
  await user.click(trigger)
  const search = screen.getByRole('combobox')
  await user.type(search, 'missing{Enter}')
  expect(screen.getByText('没有匹配的模型')).toBeInTheDocument()
  await user.keyboard('{Escape}')
  expect(search).toHaveValue('')
  expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName('deepseek-flash')
  await user.keyboard('{Escape}')
  expect(trigger).toHaveFocus()
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
  expect(bridge.setChatModel).not.toHaveBeenCalled()
})

it('lets the input method handle Enter and Escape before committing a keyboard selection', async () => {
  const { bridge, user } = renderPage()
  await user.click(screen.getByRole('button', { name: /deepseek-flash/ }))
  const search = screen.getByRole('combobox')
  await user.type(search, 'deep{ArrowDown}')
  fireEvent.keyDown(search, { key: 'Enter', isComposing: true })
  fireEvent.keyDown(search, { key: 'Escape', isComposing: true })
  expect(bridge.setChatModel).not.toHaveBeenCalled()
  expect(search).toHaveValue('deep')
  await user.keyboard('{Enter}')
  expect(bridge.setChatModel).toHaveBeenCalledWith({ accountId: 'deepseek', model: 'deepseek-pro' })
})

it('shows ready accounts immediately and applies the current query to late results', async () => {
  const { bridge, user } = renderPage({ ...CONNECTED, accounts: [DEEPSEEK, OPENAI] })
  const pending = Promise.withResolvers<string[]>()
  bridge.listModels.mockImplementation(async (id) => (id === 'openai' ? pending.promise : ['deepseek-flash']))
  await user.click(screen.getByRole('button', { name: /deepseek-flash/ }))
  expect(screen.getByRole('button', { name: '添加其他服务商…' })).toBeInTheDocument()
  expect(await screen.findByRole('option', { name: 'deepseek-flash' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'OpenAI' }))
  expect(screen.getByText(/正在读取模型/)).toBeInTheDocument()
  await user.type(screen.getByRole('combobox'), '5')
  await act(async () => pending.resolve(['gpt-4', 'gpt-5']))
  expect(screen.getByRole('option')).toHaveAccessibleName('gpt-5')
})

it('says why an account could not list its models instead of an empty menu', async () => {
  const { bridge, user } = renderPage()
  bridge.listModels.mockRejectedValue(new Error("Error invoking remote method 'app:listModels': Error: API Key 无效"))
  await user.click(screen.getByRole('button', { name: /deepseek-flash/ }))
  expect(await screen.findByText(/读不到模型：API Key 无效/)).toBeInTheDocument()
  expect(screen.queryByRole('option')).not.toBeInTheDocument()
})

it('says a bot switches models by being asked in its chat, as the page has no switch per bot', () => {
  renderPage()
  expect(
    screen.getByText('Bot 默认都用它。要给某个 Bot 换模型，打开它的「自定义」或在聊天里告诉它。'),
  ).toBeInTheDocument()
})

it('says why a pick could not be saved, even when the call fails before it is sent', async () => {
  const { bridge, user } = renderPage()
  bridge.setChatModel.mockImplementation(() => {
    throw new Error('bridge.setChatModel is not a function')
  })
  await user.click(screen.getByRole('button', { name: /deepseek-flash/ }))
  await user.click(await screen.findByRole('option', { name: 'deepseek-pro' }))
  expect(await screen.findByText('bridge.setChatModel is not a function')).toBeInTheDocument()
})

it('turns web search off from its menu', async () => {
  const { bridge, user } = renderPage()
  bridge.setSearchProvider.mockResolvedValue({ ...CONNECTED, searchProvider: null })
  await user.click(screen.getByRole('button', { name: /DeepSeek 内置搜索/ }))
  await user.click(await screen.findByRole('menuitemcheckbox', { name: '关闭网络搜索' }))
  expect(bridge.setSearchProvider).toHaveBeenCalledWith(null)
  expect(await screen.findByRole('button', { name: '未开启' })).toBeInTheDocument()
})

it('connects DeepSeek for search only at the official address when the main model uses another service', async () => {
  const { bridge, user } = renderPage({
    accounts: [OPENAI],
    chat: { accountId: 'openai', model: 'gpt-5' },
    searchProvider: null,
    tavily: null,
  })
  await user.click(screen.getByRole('button', { name: '未开启' }))
  await user.click(await screen.findByRole('menuitemcheckbox', { name: 'DeepSeek 内置搜索' }))
  const dialog = await screen.findByRole('dialog', { name: '连接 DeepSeek' })
  expect(within(dialog).queryByRole('button', { name: '测试连接' })).not.toBeInTheDocument()
  expect(within(dialog).queryByRole('button', { name: '自定义接口地址' })).not.toBeInTheDocument()
  expect(within(dialog).queryByLabelText('接口地址')).not.toBeInTheDocument()
  await user.type(within(dialog).getByLabelText('API Key'), 'sk-search{enter}')
  expect(bridge.saveAccount).toHaveBeenCalledWith(
    { id: null, service: 'deepseek', name: '', baseURL: DEEPSEEK.baseURL, apiKey: 'sk-search' },
    'search',
  )
})

it('offers Tavily and off even when a custom DeepSeek address rules out built-in search', async () => {
  const { user } = renderPage({
    ...CONNECTED,
    accounts: [{ ...DEEPSEEK, baseURL: 'https://example.com/v1' }],
    searchProvider: null,
  })
  await user.click(screen.getByRole('button', { name: '未开启' }))
  expect(await screen.findByRole('menuitemcheckbox', { name: /DeepSeek.*官方地址/ })).toHaveAttribute(
    'aria-disabled',
    'true',
  )
  expect(screen.getByRole('menuitemcheckbox', { name: '关闭网络搜索', checked: true })).toBeInTheDocument()
  await user.click(screen.getByRole('menuitemcheckbox', { name: 'Tavily' }))
  expect(await screen.findByRole('dialog', { name: '连接 Tavily' })).toBeInTheDocument()
})

it('announces which search provider still needs a connection', async () => {
  const { user } = renderPage()
  await user.click(screen.getByRole('button', { name: 'DeepSeek 内置搜索' }))
  expect(await screen.findByRole('menuitemcheckbox', { name: 'Tavily' })).toHaveAccessibleDescription('连接…')
  expect(screen.getByRole('menuitemcheckbox', { name: 'DeepSeek 内置搜索' })).not.toHaveAccessibleDescription('连接…')
})

it('connects Tavily with just a key and shows it as the new provider without changing the main model', async () => {
  const { bridge, user } = renderPage()
  bridge.saveTavily.mockResolvedValue(WITH_TAVILY)
  await user.click(screen.getByRole('button', { name: 'DeepSeek 内置搜索' }))
  await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Tavily' }))
  const dialog = await screen.findByRole('dialog', { name: '连接 Tavily' })
  const key = within(dialog).getByLabelText('API Key')
  expect(key).toHaveAttribute('type', 'password')
  expect(within(dialog).queryByLabelText('接口地址')).not.toBeInTheDocument()
  expect(within(dialog).queryByText(/可能计费/)).not.toBeInTheDocument()
  await user.type(key, 'tvly-example{enter}')
  expect(bridge.saveTavily).toHaveBeenCalledWith({ endpoint: TAVILY.endpoint, apiKey: 'tvly-example' })
  expect(bridge.setSearchProvider).not.toHaveBeenCalled()
  expect(bridge.saveAccount).not.toHaveBeenCalled()
  expect(await screen.findByRole('button', { name: 'Tavily' })).toBeInTheDocument()
  expect(screen.getByText('在用：主模型')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /deepseek-flash/ }))
  expect(await screen.findByRole('option', { name: 'deepseek-pro' })).toBeInTheDocument()
  expect(within(screen.getByRole('listbox')).queryByText('Tavily')).not.toBeInTheDocument()
})

it('switches to an already connected Tavily without asking again for a key', async () => {
  const { bridge, user } = renderPage({ ...CONNECTED, tavily: TAVILY })
  await user.click(screen.getByRole('button', { name: 'DeepSeek 内置搜索' }))
  await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Tavily' }))
  expect(bridge.setSearchProvider).toHaveBeenCalledWith('tavily')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('switches from Tavily back to the connected DeepSeek account', async () => {
  const { bridge, user } = renderPage(WITH_TAVILY)
  await user.click(screen.getByRole('button', { name: 'Tavily' }))
  expect(await screen.findByRole('menuitemcheckbox', { name: 'Tavily', checked: true })).toBeInTheDocument()
  await user.click(screen.getByRole('menuitemcheckbox', { name: 'DeepSeek 内置搜索' }))
  expect(bridge.setSearchProvider).toHaveBeenCalledWith('deepseek')
})

it('requires a fresh key for a custom search URL and warns about the test search before saving', async () => {
  const { bridge, user } = renderPage({ ...CONNECTED, tavily: TAVILY })
  await user.click(screen.getByRole('button', { name: 'DeepSeek 内置搜索' }))
  await user.click(await screen.findByRole('menuitem', { name: '管理 Tavily…' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Tavily' }))
  const key = dialog.getByLabelText('API Key')
  expect(key).toHaveValue('')
  expect(key).toHaveAttribute('placeholder', expect.stringContaining(TAVILY.keyHint))
  await user.type(key, 'tvly-old')
  await user.click(dialog.getByRole('button', { name: '显示 Key' }))
  await user.click(dialog.getByRole('button', { name: '自定义接口地址' }))
  const address = dialog.getByLabelText('接口地址')
  expect(address).toHaveValue(TAVILY.endpoint)
  const endpoint = 'http://localhost:8080/proxy/search'
  await user.clear(address)
  await user.type(address, endpoint)
  const freshKey = dialog.getByLabelText('API Key')
  expect(freshKey).toHaveValue('')
  expect(freshKey).toHaveAttribute('type', 'password')
  expect(dialog.getByRole('button', { name: '保存' })).toBeDisabled()
  expect(dialog.getByText(/一次.*可能计费/)).toBeInTheDocument()
  await user.type(freshKey, 'tvly-proxy{enter}')
  expect(bridge.saveTavily).toHaveBeenCalledWith({ endpoint, apiKey: 'tvly-proxy' })
  expect(bridge.setSearchProvider).not.toHaveBeenCalled()
  expect(await screen.findByRole('button', { name: 'DeepSeek 内置搜索' })).toBeInTheDocument()
})

it('treats the official URL with a trailing slash as the standard non-searching key check', async () => {
  const { bridge, user } = renderPage()
  await user.click(screen.getByRole('button', { name: 'DeepSeek 内置搜索' }))
  await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Tavily' }))
  const dialog = within(await screen.findByRole('dialog', { name: '连接 Tavily' }))
  await user.click(dialog.getByRole('button', { name: '自定义接口地址' }))
  await user.type(dialog.getByLabelText('接口地址'), '/')
  expect(dialog.queryByText(/可能计费/)).not.toBeInTheDocument()
  await user.type(dialog.getByLabelText('API Key'), 'tvly-official{enter}')
  expect(bridge.saveTavily).toHaveBeenCalledWith({ endpoint: TAVILY.endpoint, apiKey: 'tvly-official' })
})

it('rejects an insecure remote Tavily URL before sending the key', async () => {
  const { bridge, user } = renderPage()
  await user.click(screen.getByRole('button', { name: 'DeepSeek 内置搜索' }))
  await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Tavily' }))
  const dialog = within(await screen.findByRole('dialog', { name: '连接 Tavily' }))
  await user.click(dialog.getByRole('button', { name: '自定义接口地址' }))
  const address = dialog.getByLabelText('接口地址')
  await user.clear(address)
  await user.type(address, 'http://example.org/search')
  await user.type(dialog.getByLabelText('API Key'), 'tvly-example{enter}')
  expect(bridge.saveTavily).not.toHaveBeenCalled()
  expect(dialog.getByRole('alert')).toHaveTextContent(/HTTPS/i)
})

it('keeps the Tavily dialog open and the previous provider selected after a failed check', async () => {
  const { bridge, user } = renderPage()
  bridge.saveTavily.mockRejectedValue(new Error("Error invoking remote method 'app:saveTavily': Error: API Key 无效"))
  await user.click(screen.getByRole('button', { name: 'DeepSeek 内置搜索' }))
  await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Tavily' }))
  await user.type(await screen.findByLabelText('API Key'), 'tvly-test{enter}')
  expect(await screen.findByRole('alert')).toHaveTextContent('API Key 无效')
  expect(screen.getByRole('dialog', { name: '连接 Tavily' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'DeepSeek 内置搜索' })).toBeInTheDocument()
})

it('prevents another edit while the Tavily key is being checked', async () => {
  const { bridge, user } = renderPage()
  bridge.saveTavily.mockImplementation(() => new Promise(() => {}))
  await user.click(screen.getByRole('button', { name: 'DeepSeek 内置搜索' }))
  await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Tavily' }))
  const dialog = await screen.findByRole('dialog', { name: '连接 Tavily' })
  await user.type(within(dialog).getByLabelText('API Key'), 'tvly-example{enter}')
  expect(within(dialog).getByRole('button', { name: '检测中…' })).toBeDisabled()
  expect(within(dialog).getByRole('button', { name: '取消' })).toBeDisabled()
  expect(within(dialog).getByRole('button', { name: '关闭' })).toBeDisabled()
  fireEvent(dialog, new Event('cancel', { cancelable: true }))
  expect(dialog).not.toHaveAttribute('inert')
})

it('confirms turning off web search before disconnecting the active Tavily service', async () => {
  const { bridge, user } = renderPage(WITH_TAVILY)
  bridge.removeTavily.mockResolvedValue({ ...CONNECTED, searchProvider: null })
  await user.click(screen.getByRole('button', { name: 'Tavily' }))
  await user.click(await screen.findByRole('menuitem', { name: '管理 Tavily…' }))
  const dialog = await screen.findByRole('dialog', { name: 'Tavily' })
  await user.click(within(dialog).getByRole('button', { name: '断开' }))
  expect(bridge.removeTavily).not.toHaveBeenCalled()
  const confirm = await screen.findByRole('dialog', { name: '断开 Tavily？' })
  expect(within(confirm).getByText('断开后，网络搜索会停用')).toBeInTheDocument()
  await user.click(within(confirm).getByRole('button', { name: '断开' }))
  expect(bridge.removeTavily).toHaveBeenCalledOnce()
  expect(await screen.findByRole('button', { name: '未开启' })).toBeInTheDocument()
})

it('can disconnect a saved Tavily connection without turning off DeepSeek search', async () => {
  const { bridge, user } = renderPage({ ...CONNECTED, tavily: TAVILY })
  bridge.removeTavily.mockResolvedValue(CONNECTED)
  await user.click(screen.getByRole('button', { name: 'DeepSeek 内置搜索' }))
  await user.click(await screen.findByRole('menuitem', { name: '管理 Tavily…' }))
  const dialog = await screen.findByRole('dialog', { name: 'Tavily' })
  await user.click(within(dialog).getByRole('button', { name: '断开' }))
  const confirm = await screen.findByRole('dialog', { name: '断开 Tavily？' })
  expect(within(confirm).getByText(/没在用/)).toBeInTheDocument()
  await user.click(within(confirm).getByRole('button', { name: '断开' }))
  expect(await screen.findByText('已断开 Tavily')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'DeepSeek 内置搜索' })).toBeInTheDocument()
  expect(bridge.setSearchProvider).not.toHaveBeenCalled()
})

it('connects a new account picked from the list of services, with its key', async () => {
  const { bridge, onServicesChange, user } = renderPage()
  await user.click(screen.getByRole('button', { name: '添加账号' }))
  await user.click(await screen.findByRole('button', { name: /^OpenAI/ }))
  await user.type(screen.getByLabelText('API Key'), 'sk-open5678')
  await user.click(screen.getByRole('button', { name: '连接' }))
  expect(bridge.saveAccount).toHaveBeenCalledWith(
    { id: null, service: 'openai', name: '', baseURL: 'https://api.openai.com/v1', apiKey: 'sk-open5678' },
    null,
  )
  expect(onServicesChange).toHaveBeenCalledWith(CONNECTED)
})

it('connects a service on this machine with the key it was set up with', async () => {
  const { bridge, user } = renderPage()
  await user.click(screen.getByRole('button', { name: '添加账号' }))
  await user.click(await screen.findByRole('button', { name: /^oMLX/ }))
  await user.type(screen.getByLabelText('API Key'), 'omlx-key1')
  await user.click(screen.getByRole('button', { name: '接入' }))
  expect(bridge.saveAccount).toHaveBeenCalledWith(
    { id: null, service: 'omlx', name: '', baseURL: 'http://localhost:8000/v1', apiKey: 'omlx-key1' },
    null,
  )
})

it('asks for a model to be picked when the account connected for chat names none to start on', async () => {
  const { user } = renderPage()
  await user.click(screen.getByRole('button', { name: /deepseek-flash/ }))
  await user.click(await screen.findByRole('button', { name: '添加其他服务商…' }))
  await user.click(await screen.findByRole('button', { name: /^OpenAI/ }))
  await user.type(screen.getByLabelText('API Key'), 'sk-open5678{enter}')
  expect(await screen.findByText('已连接，点右边选一个模型')).toBeInTheDocument()
})

it('keeps the dialog open with the reason when the key does not connect', async () => {
  const { bridge, user } = renderPage()
  bridge.saveAccount.mockRejectedValue(new Error("Error invoking remote method 'app:saveAccount': Error: API Key 无效"))
  await user.click(screen.getByRole('button', { name: '添加账号' }))
  await user.click(await screen.findByRole('button', { name: /^OpenAI/ }))
  await user.type(screen.getByLabelText('API Key'), 'sk-wrong{enter}')
  expect(await screen.findByRole('alert')).toHaveTextContent('API Key 无效')
  expect(screen.getByRole('dialog', { name: '连接 OpenAI' })).toBeInTheDocument()
})

it('says what stops working before an account in use is disconnected', async () => {
  const { bridge, user } = renderPage()
  await user.click(screen.getByRole('button', { name: /DeepSeek.*在用/ }))
  const dialog = await screen.findByRole('dialog', { name: 'DeepSeek' })
  await user.click(within(dialog).getByRole('button', { name: '断开' }))
  const confirm = await screen.findByRole('dialog', { name: '断开 DeepSeek？' })
  expect(within(confirm).getByText('断开后，主模型、网络搜索会停用')).toBeInTheDocument()
  await user.click(within(confirm).getByRole('button', { name: '断开' }))
  expect(bridge.removeAccount).toHaveBeenCalledWith('deepseek')
})

it('warns that chats and tasks with their own model will fall back when a secondary account is disconnected', async () => {
  const { user } = renderPage({ ...CONNECTED, accounts: [DEEPSEEK, OPENAI] })
  await user.click(screen.getByRole('button', { name: /OpenAI.*未用于主模型或网络搜索/ }))
  const dialog = await screen.findByRole('dialog', { name: 'OpenAI' })
  expect(within(dialog).getByText('未用于主模型或网络搜索')).toBeInTheDocument()
  await user.click(within(dialog).getByRole('button', { name: '断开' }))
  const confirm = await screen.findByRole('dialog', { name: '断开 OpenAI？' })
  expect(confirm).toHaveTextContent(/聊天和任务会改用主模型/)
})

it('asks for a main model instead of promising a fallback when none is set', async () => {
  const { user } = renderPage({ ...CONNECTED, accounts: [DEEPSEEK, OPENAI], chat: null })
  await user.click(screen.getByRole('button', { name: /OpenAI/ }))
  const dialog = await screen.findByRole('dialog', { name: 'OpenAI' })
  await user.click(within(dialog).getByRole('button', { name: '断开' }))
  const confirm = await screen.findByRole('dialog', { name: '断开 OpenAI？' })
  expect(confirm).toHaveTextContent('当前未设置主模型')
  expect(confirm).not.toHaveTextContent('改用主模型')
})

it('warns about both web search and model fallback when a secondary account also provides search', async () => {
  const { user } = renderPage({
    ...CONNECTED,
    accounts: [DEEPSEEK, OPENAI],
    chat: { accountId: 'openai', model: 'gpt-5' },
  })
  await user.click(screen.getByRole('button', { name: /DeepSeek.*在用/ }))
  const dialog = await screen.findByRole('dialog', { name: 'DeepSeek' })
  await user.click(within(dialog).getByRole('button', { name: '断开' }))
  const confirm = await screen.findByRole('dialog', { name: '断开 DeepSeek？' })
  expect(confirm).toHaveTextContent(/网络搜索会停用.*聊天和任务会改用主模型/)
})

it('says why an account could not be disconnected', async () => {
  const { bridge, user } = renderPage()
  bridge.removeAccount.mockRejectedValue(
    new Error("Error invoking remote method 'app:removeAccount': Error: 钥匙串拒绝了删除"),
  )
  await user.click(screen.getByRole('button', { name: /DeepSeek.*在用/ }))
  const dialog = await screen.findByRole('dialog', { name: 'DeepSeek' })
  await user.click(within(dialog).getByRole('button', { name: '断开' }))
  await user.click(
    within(await screen.findByRole('dialog', { name: '断开 DeepSeek？' })).getByRole('button', { name: '断开' }),
  )
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('钥匙串拒绝了删除')
})

it('shows recovery steps without offering to change unreadable model or search settings', async () => {
  const { credentials, account, page } = strings().models
  const { user, bridge } = renderPage({
    accounts: [],
    chat: null,
    searchProvider: null,
    tavily: null,
    credentialIssue: 'unreadable',
  })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByLabelText(account.apiKey)).toBeNull()
  expect(screen.queryByText(page.addAccount)).toBeNull()
  expect(screen.queryByText(page.mainModel)).toBeNull()
  expect(screen.queryByText(page.search)).toBeNull()
  expect(screen.queryByText(page.noModel)).toBeNull()
  expect(screen.queryByText(credentials.reconfigure)).toBeNull()
  expect(screen.getByRole('heading', { name: credentials.unreadable })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: credentials.showSteps, expanded: false }))
  expect(screen.getByRole('list')).toHaveTextContent('model.bin')
  expect(screen.getByRole('list')).toHaveTextContent('Tavily')
  expect(screen.getByText(credentials.privacy)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: credentials.hideSteps, expanded: true }))
  expect(screen.queryByRole('list')).toBeNull()
  expect(bridge.listModels).not.toHaveBeenCalled()
})

it('opens the provider list for damaged credentials only after an explicit reconfiguration request', async () => {
  const { credentials, account, services } = strings().models
  const { user, bridge, onServicesChange } = renderPage({
    accounts: [],
    chat: null,
    searchProvider: null,
    tavily: null,
    credentialIssue: 'damaged',
  })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText(credentials.damagedHint)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: credentials.reconfigure }))
  const list = screen.getByRole('dialog', { name: services.addAccount })
  await user.click(within(list).getByRole('button', { name: /^DeepSeek/ }))
  expect(bridge.saveAccount).not.toHaveBeenCalled()
  bridge.saveAccount.mockResolvedValue(CONNECTED)
  await user.type(screen.getByLabelText(account.apiKey), 'test-key')
  await user.click(screen.getByRole('button', { name: account.connect }))
  expect(onServicesChange).toHaveBeenCalledWith(CONNECTED)
  expect(screen.queryByText(credentials.damaged)).toBeNull()
  expect(screen.getByRole('button', { name: 'deepseek-flash' })).toBeInTheDocument()
})

it('opens on connecting DeepSeek when nothing is connected yet', () => {
  renderPage({ accounts: [], chat: null, searchProvider: null, tavily: null })
  expect(screen.getByRole('dialog', { name: '连接 DeepSeek' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '自定义接口地址' })).toBeInTheDocument()
  expect(screen.getByText('还没选模型，Bot 回不了话')).toBeInTheDocument()
})

it('keeps the main model unset when Tavily is the only connected service', () => {
  renderPage({ ...WITH_TAVILY, accounts: [], chat: null })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Tavily' })).toBeInTheDocument()
  expect(screen.getByText('还没选模型，Bot 回不了话')).toBeInTheDocument()
})

it('closes on a second click of the trigger without refetching the models', async () => {
  const { user, bridge } = renderPage()
  const trigger = screen.getByRole('button', { name: 'deepseek-flash' })
  await user.click(trigger)
  expect(screen.getByRole('combobox')).toHaveFocus()
  await user.click(trigger)
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
  expect(bridge.listModels).toHaveBeenCalledTimes(1)
})

it('keeps a late response from the previous opening out of the new list', async () => {
  const { user, bridge } = renderPage()
  const pending = Promise.withResolvers<string[]>()
  bridge.listModels.mockReturnValueOnce(pending.promise)
  const trigger = screen.getByRole('button', { name: 'deepseek-flash' })
  await user.click(trigger)
  await user.keyboard('{Escape}')
  await user.click(trigger)
  await screen.findByRole('option', { name: 'deepseek-pro' })
  await act(async () => pending.resolve(['stale']))
  expect(screen.queryByRole('option', { name: 'stale' })).not.toBeInTheDocument()
  expect(screen.getByRole('option', { name: 'deepseek-pro' })).toBeInTheDocument()
})

it('keeps the highlighted search result when an earlier account responds late', async () => {
  const { user, bridge } = renderPage({ ...CONNECTED, accounts: [DEEPSEEK, OPENAI] })
  const pending = Promise.withResolvers<string[]>()
  bridge.listModels.mockImplementation(async (id) => (id === 'deepseek' ? pending.promise : ['shared-model']))
  await user.click(screen.getByRole('button', { name: 'deepseek-flash' }))
  await user.type(screen.getByRole('combobox'), 'shared')
  expect(screen.getByRole('option')).toHaveAccessibleDescription('OpenAI')
  await act(async () => pending.resolve(['shared-model']))
  await user.keyboard('{Enter}')
  expect(bridge.setChatModel).toHaveBeenCalledWith({ accountId: 'openai', model: 'shared-model' })
})
