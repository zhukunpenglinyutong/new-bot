import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { type ModelChoice, type ModelServicesView, SERVICES } from '../../shared/modelServices'
import { ModelStep } from './ModelStep'

afterEach(cleanup)

const RELAY = {
  id: 'custom-relay',
  service: 'custom' as const,
  name: 'relay.example.org',
  baseURL: 'https://relay.example.org/v1',
  keyHint: '••••1234',
}
const EMPTY: ModelServicesView = { accounts: [], chat: null, searchProvider: null, tavily: null }
const SAVED: ModelServicesView = { ...EMPTY, accounts: [RELAY] }
const ACTIVE: ModelServicesView = { ...SAVED, chat: { accountId: RELAY.id, model: 'pro' } }

function renderStep(initial: ModelServicesView | null = EMPTY) {
  const bridge = {
    saveAccount: vi.fn(async () => SAVED),
    listModels: vi.fn(async () => ['flash', 'pro']),
    setChatModel: vi.fn(async (chat: ModelChoice) => ({ ...SAVED, chat })),
  }
  const onNext = vi.fn()
  function Setup() {
    const [services, setServices] = useState(initial)
    return (
      <ModelStep services={services} bridge={bridge} onServicesChange={setServices} onNext={onNext} onBack={vi.fn()} />
    )
  }
  render(<Setup />)
  const user = userEvent.setup()
  const address = screen.getByRole('textbox', { name: 'Base URL' })
  const key = screen.getByLabelText('API Key')
  const changeAddress = async (value: string) => {
    await user.clear(address)
    await user.paste(value)
  }
  const connect = async () => {
    await changeAddress(`  ${RELAY.baseURL}/// `)
    await user.type(key, '  sk-relay1234  {enter}')
  }
  return { user, bridge, onNext, address, key, changeAddress, connect }
}

it('connects a compatible endpoint and uses the selected model before continuing', async () => {
  const { user, bridge, onNext, address, key, connect } = renderStep()
  expect(address).toHaveValue(SERVICES.deepseek.baseURL)
  expect(key).toHaveFocus()
  expect(screen.getByRole('link', { name: /DeepSeek/ })).toHaveAttribute('href', SERVICES.deepseek.keyPage)
  await connect()
  expect(screen.queryByRole('link', { name: /DeepSeek/ })).toBeNull()
  expect(bridge.saveAccount).toHaveBeenCalledWith(
    { id: null, service: 'custom', name: RELAY.name, baseURL: RELAY.baseURL, apiKey: 'sk-relay1234' },
    'chat',
  )
  expect(bridge.listModels).toHaveBeenCalledWith(RELAY.id)
  expect(key).toHaveValue('')
  const next = screen.getByRole('button', { name: '下一步' })
  expect(next).toBeDisabled()
  await user.selectOptions(screen.getByRole('combobox', { name: '主模型' }), 'pro')
  await user.click(next)
  expect(bridge.setChatModel).toHaveBeenCalledWith(ACTIVE.chat)
  expect(onNext).toHaveBeenCalledOnce()
})

it('keeps a single listed model ready to confirm and retries a failed choice without adding another account', async () => {
  const { user, bridge, onNext, connect } = renderStep()
  bridge.listModels.mockResolvedValue(['pro'])
  bridge.setChatModel.mockRejectedValueOnce(new Error('保存失败'))
  await connect()
  expect(screen.getByRole('combobox', { name: '主模型' })).toHaveValue('pro')
  const next = screen.getByRole('button', { name: '下一步' })
  await user.click(next)
  expect(await screen.findByText(/保存失败/)).toBeInTheDocument()
  expect(onNext).not.toHaveBeenCalled()
  await user.click(next)
  expect(onNext).toHaveBeenCalledOnce()
  expect(bridge.saveAccount).toHaveBeenCalledOnce()
  expect(bridge.setChatModel).toHaveBeenCalledTimes(2)
})

it('reports an invalid address before sending a key and clears the error on correction', async () => {
  const { user, bridge, address, key, changeAddress } = renderStep()
  await changeAddress('relay.example.org')
  await user.type(key, 'sk-wrong{enter}')
  expect(address).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByRole('status')).toHaveTextContent(/https:/)
  expect(bridge.saveAccount).not.toHaveBeenCalled()
  await changeAddress(RELAY.baseURL)
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
  expect(key).toHaveValue('')
})

it('continues with the existing model without reconnecting or retyping its key', async () => {
  const { user, bridge, onNext, address, key } = renderStep(ACTIVE)
  expect(address).toHaveValue(RELAY.baseURL)
  expect(key.getAttribute('placeholder')).toContain(RELAY.keyHint)
  await user.click(screen.getByRole('button', { name: '下一步' }))
  expect(bridge.saveAccount).not.toHaveBeenCalled()
  expect(onNext).toHaveBeenCalledOnce()
})

it('drops both the saved hint and a typed key when switching from a relay to DeepSeek', async () => {
  const { user, address, key } = renderStep(ACTIVE)
  await user.type(key, 'sk-private')
  await user.click(screen.getByRole('button', { name: '恢复默认' }))
  expect(address).toHaveValue(SERVICES.deepseek.baseURL)
  expect(key).toHaveValue('')
  expect(key.getAttribute('placeholder')).not.toContain(RELAY.keyHint)
  expect(screen.getByRole('button', { name: '连接' })).toBeDisabled()
})

it('resumes model selection for an account already saved without a main model', async () => {
  const { user, bridge } = renderStep(SAVED)
  await user.click(screen.getByRole('button', { name: '连接' }))
  expect(bridge.listModels).toHaveBeenCalledWith(RELAY.id)
  expect(bridge.saveAccount).not.toHaveBeenCalled()
  expect(screen.getByRole('combobox', { name: '主模型' })).toBeInTheDocument()
})

it('waits for the saved address before accepting a key', () => {
  const { address, key } = renderStep(null)
  expect(address).toBeDisabled()
  expect(key).toBeDisabled()
  expect(screen.getByRole('button', { name: '稍后再说' })).toBeEnabled()
})

it('uses the exact account whose key was updated when two accounts share an address', async () => {
  const other = { ...RELAY, id: 'custom-other', name: 'Other' }
  const initial = { ...ACTIVE, accounts: [RELAY, other] }
  const { bridge, user, key } = renderStep(initial)
  bridge.saveAccount.mockResolvedValue(initial)
  bridge.listModels.mockResolvedValue(['new-chat'])
  await user.type(key, 'sk-replacement{enter}')
  expect(bridge.saveAccount).toHaveBeenCalledWith(expect.objectContaining({ id: RELAY.id }), 'chat')
  expect(bridge.listModels).toHaveBeenCalledWith(RELAY.id)
  await user.click(screen.getByRole('button', { name: '下一步' }))
  expect(bridge.setChatModel).toHaveBeenCalledWith({ accountId: RELAY.id, model: 'new-chat' })
})

it('checks that a replacement key can still use the previous default before continuing', async () => {
  const account = { ...RELAY, id: 'deepseek', service: 'deepseek' as const, baseURL: SERVICES.deepseek.baseURL }
  const initial = { ...EMPTY, accounts: [account], chat: { accountId: account.id, model: 'deepseek-flash' } }
  const { bridge, user, key } = renderStep(initial)
  bridge.saveAccount.mockResolvedValue(initial)
  bridge.listModels.mockResolvedValue(['deepseek-pro'])
  await user.type(key, 'sk-new{enter}')
  expect(screen.getByRole('combobox', { name: '主模型' })).toHaveValue('deepseek-pro')
})

it('never suggests creating an official key for a legacy DeepSeek relay', () => {
  renderStep({ ...ACTIVE, accounts: [{ ...RELAY, service: 'deepseek' }] })
  expect(screen.queryByRole('link', { name: /DeepSeek/ })).toBeNull()
})

it('uses the provider key check for a built-in endpoint even when the host has capitals and a default port', async () => {
  const { bridge, user, key, changeAddress } = renderStep()
  await changeAddress('https://OpenRouter.ai:443/api/v1')
  bridge.saveAccount.mockRejectedValue(new Error('API Key 无效'))
  await user.type(key, 'sk-invalid{enter}')
  expect(bridge.saveAccount).toHaveBeenCalledWith(expect.objectContaining({ service: 'openrouter' }), 'chat')
  expect(screen.getByRole('status')).toHaveTextContent('API Key 无效')
})

it('only reveals a newly entered key on request and hides it again after changing the address', async () => {
  const { user, key, changeAddress } = renderStep()
  await user.type(key, 'sk-temporary')
  expect(key).toHaveAttribute('type', 'password')
  await user.click(screen.getByRole('button', { name: '显示 Key' }))
  expect(key).toHaveAttribute('type', 'text')
  await changeAddress(RELAY.baseURL)
  expect(key).toHaveAttribute('type', 'password')
  expect(key).toHaveAttribute('placeholder', '换了地址，要重新填 Key')
})

it('retries a failed model list without saving the key again or falling back to an unchecked model', async () => {
  const { user, key, bridge, onNext } = renderStep(ACTIVE)
  bridge.saveAccount.mockResolvedValue(ACTIVE)
  bridge.listModels.mockRejectedValueOnce(new Error('未能读取模型'))
  await user.type(key, 'sk-updated{enter}')
  expect(screen.getByRole('status')).toHaveTextContent('未能读取模型')
  await user.click(screen.getByRole('button', { name: '连接' }))
  expect(bridge.saveAccount).toHaveBeenCalledOnce()
  expect(bridge.listModels).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('status')).toHaveTextContent('已连接')
  expect(onNext).not.toHaveBeenCalled()
})

it('adds a new account when multiple saved accounts share the address and none is the main account', async () => {
  const accounts = [RELAY, { ...RELAY, id: 'custom-other', name: 'Other' }]
  const { bridge, user, key } = renderStep({ ...EMPTY, accounts })
  const created = { ...RELAY, id: 'custom-new', keyHint: '••••5678' }
  bridge.saveAccount.mockResolvedValue({ ...EMPTY, accounts: [...accounts, created] })
  await user.type(key, 'sk-new5678{enter}')
  expect(bridge.saveAccount).toHaveBeenCalledWith(expect.objectContaining({ id: null, service: 'custom' }), 'chat')
  expect(bridge.listModels).toHaveBeenCalledWith(created.id)
  expect(key.getAttribute('placeholder')).toContain(created.keyHint)
})

it('hides the next key after the user empties a revealed one', async () => {
  const { user, key } = renderStep()
  await user.type(key, 'sk-old')
  await user.click(screen.getByRole('button', { name: '显示 Key' }))
  await user.clear(key)
  await user.paste('sk-new')
  expect(key).toHaveAttribute('type', 'password')
})
