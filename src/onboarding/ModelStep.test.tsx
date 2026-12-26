import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { type AccountSaveResult, type ModelChoice, type ModelServicesView, SERVICES } from '../../shared/modelServices'
import { strings } from '../../shared/strings'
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

function renderModel(initial: ModelServicesView | null) {
  const bridge = {
    saveAccount: vi.fn(async (): Promise<AccountSaveResult> => SAVED),
    listModels: vi.fn(async () => ['flash', 'pro']),
    setChatModel: vi.fn(async (chat: ModelChoice) => ({ ...SAVED, chat })),
  }
  const onNext = vi.fn()
  const onBack = vi.fn()
  function Setup() {
    const [services, setServices] = useState(initial)
    return (
      <ModelStep services={services} bridge={bridge} onServicesChange={setServices} onNext={onNext} onBack={onBack} />
    )
  }
  render(<Setup />)
  return { user: userEvent.setup(), bridge, onNext, onBack }
}

function renderStep(initial: ModelServicesView | null = EMPTY) {
  const { user, bridge, onNext } = renderModel(initial)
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
  const changeProtocol = async (name: string) => {
    await user.click(screen.getByRole('button', { name: /接口协议/ }))
    await user.click(screen.getByRole('menuitemcheckbox', { name }))
  }
  return { user, bridge, onNext, address, key, changeAddress, changeProtocol, connect }
}

it.each(['unreadable', 'damaged'] as const)(
  'offers back and later without asking for a key when credentials are %s',
  async (credentialIssue) => {
    const { user, bridge, onNext, onBack } = renderModel({ ...EMPTY, credentialIssue })
    const { models, onboarding } = strings()
    expect(screen.getByText(models.credentials[credentialIssue])).toBeInTheDocument()
    expect(screen.queryByLabelText(models.account.apiKey)).toBeNull()
    expect(screen.queryByText(onboarding.model.lede)).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
    await user.click(screen.getByRole('button', { name: onboarding.back }))
    expect(onBack).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: onboarding.model.later }))
    expect(onNext).toHaveBeenCalledOnce()
    expect(bridge.saveAccount).not.toHaveBeenCalled()
    expect(bridge.listModels).not.toHaveBeenCalled()
  },
)

it('opens the onboarding form only after opting to replace damaged credentials', async () => {
  const { user, bridge } = renderModel({ ...EMPTY, credentialIssue: 'damaged' })
  await user.click(screen.getByRole('button', { name: strings().models.credentials.reconfigure }))
  expect(screen.getByLabelText(strings().models.account.apiKey)).toHaveFocus()
  expect(bridge.saveAccount).not.toHaveBeenCalled()
})

it('connects a compatible endpoint and uses the selected model before continuing', async () => {
  const { user, bridge, onNext, address, key, connect } = renderStep()
  expect(address).toHaveValue(SERVICES.deepseek.baseURL)
  expect(key).toHaveFocus()
  expect(screen.getByRole('link', { name: /DeepSeek/ })).toHaveAttribute('href', SERVICES.deepseek.keyPage)
  await connect()
  expect(screen.queryByRole('link', { name: /DeepSeek/ })).toBeNull()
  expect(bridge.saveAccount).toHaveBeenCalledWith(
    { id: null, service: 'custom', name: RELAY.name, baseURL: RELAY.baseURL, apiKey: 'sk-relay1234', protocol: 'chat' },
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

it('recognizes the protocol from a pasted relay path and keeps the selector off built-in services', async () => {
  const { user, bridge, address, key, changeAddress } = renderStep()
  expect(screen.queryByRole('button', { name: /接口协议/ })).toBeNull()
  await changeAddress(`${RELAY.baseURL}/messages`)
  expect(address).toHaveValue(RELAY.baseURL)
  expect(screen.getByRole('button', { name: '接口协议 Messages' })).toBeInTheDocument()
  await user.type(key, 'sk-relay1234{enter}')
  expect(bridge.saveAccount).toHaveBeenCalledWith(
    expect.objectContaining({ baseURL: RELAY.baseURL, protocol: 'messages' }),
    'chat',
  )
  await changeAddress(`${SERVICES.openai.baseURL}/responses`)
  expect(address).toHaveValue(SERVICES.openai.baseURL)
  expect(screen.queryByRole('button', { name: /接口协议/ })).toBeNull()
})

it('keeps a typed path prefix intact until the address is complete', async () => {
  const { user, address, key, bridge } = renderStep()
  await user.clear(address)
  await user.type(address, 'https://relay.example.org/messages-proxy/v1/responses')
  expect(address).toHaveValue('https://relay.example.org/messages-proxy/v1/responses')
  await user.click(key)
  expect(address).toHaveValue('https://relay.example.org/messages-proxy/v1')
  expect(screen.getByRole('button', { name: '接口协议 Responses' })).toBeInTheDocument()
  expect(bridge.saveAccount).not.toHaveBeenCalled()
})

it('splits a complete typed endpoint on Enter without requiring blur', async () => {
  const { user, address, bridge } = renderStep()
  await user.clear(address)
  await user.type(address, `${RELAY.baseURL}/messages{enter}`)
  expect(bridge.saveAccount).toHaveBeenCalledWith(
    expect.objectContaining({ baseURL: RELAY.baseURL, protocol: 'messages' }),
    'chat',
  )
})

it('preserves an explicit Chat path when the official service would default to Responses', async () => {
  const { user, changeAddress, bridge, key } = renderStep()
  await changeAddress(`${SERVICES.openai.baseURL}/chat/completions`)
  expect(screen.getByRole('button', { name: '接口协议 Chat Completions' })).toBeInTheDocument()
  await user.type(key, 'sk-new{enter}')
  expect(bridge.saveAccount).toHaveBeenCalledWith(
    expect.objectContaining({ id: null, service: 'custom', baseURL: SERVICES.openai.baseURL, protocol: 'chat' }),
    'chat',
  )
})

it('does not reuse the key of a built-in account for a different explicit protocol', async () => {
  const legacy = { ...RELAY, id: 'openai', service: 'openai' as const, baseURL: SERVICES.openai.baseURL }
  const { user, changeAddress, bridge, key } = renderStep({
    ...EMPTY,
    accounts: [legacy],
    chat: { accountId: legacy.id, model: 'pro' },
  })
  await changeAddress(`${legacy.baseURL}/responses`)
  expect(screen.getByRole('button', { name: '接口协议 Responses' })).toBeInTheDocument()
  expect(key.getAttribute('placeholder')).not.toContain(legacy.keyHint)
  await user.type(key, 'sk-test{enter}')
  expect(bridge.saveAccount).toHaveBeenCalledWith(
    expect.objectContaining({ id: null, service: 'custom', protocol: 'responses', apiKey: 'sk-test' }),
    'chat',
  )
})

it('splits only the last suffix even when a relay prefix itself ends in a protocol path', async () => {
  const { user, changeAddress, bridge, key, address } = renderStep()
  const prefix = `${RELAY.baseURL}/messages`
  await changeAddress(`${prefix}/responses`)
  await user.type(key, 'sk-test{enter}')
  expect(address).toHaveValue(prefix)
  expect(bridge.saveAccount).toHaveBeenCalledWith(
    expect.objectContaining({ baseURL: prefix, protocol: 'responses' }),
    'chat',
  )
})

it('accepts a manual model when an existing relay no longer lists models', async () => {
  const { user, bridge } = renderStep(SAVED)
  bridge.listModels.mockResolvedValueOnce([])
  await user.click(screen.getByRole('button', { name: '连接' }))
  await user.type(screen.getByRole('textbox', { name: '模型 ID' }), 'custom-id{enter}')
  expect(bridge.saveAccount).toHaveBeenCalledWith(
    expect.objectContaining({ id: RELAY.id, apiKey: '', manualModel: 'custom-id' }),
    'chat',
  )
})

it('keeps a new account separate when manual entry would match a saved protocol at the same address', async () => {
  const other = { ...RELAY, id: 'custom-other', protocol: 'messages' as const, keyHint: '••••5678' }
  const accounts = [RELAY, other]
  const { user, key, bridge, changeProtocol } = renderStep({ ...EMPTY, accounts })
  const created = { ...RELAY, id: 'custom-new', keyHint: '••••9012', manualModel: 'new-model' }
  bridge.saveAccount
    .mockResolvedValueOnce({ kind: 'manual' })
    .mockResolvedValue({ ...EMPTY, accounts: [...accounts, created] })
  bridge.listModels.mockResolvedValue([created.manualModel])
  await user.type(key, 'sk-new9012{enter}')
  expect(bridge.saveAccount).toHaveBeenCalledWith(expect.objectContaining({ id: null, protocol: 'chat' }), 'chat')
  expect(key.getAttribute('placeholder')).not.toContain(RELAY.keyHint)
  await changeProtocol('Chat Completions')
  expect(key).toHaveValue('sk-new9012')
  await user.type(screen.getByRole('textbox', { name: '模型 ID' }), 'new-model{enter}')
  expect(bridge.saveAccount).toHaveBeenLastCalledWith(
    expect.objectContaining({ id: null, apiKey: 'sk-new9012', manualModel: 'new-model' }),
    'chat',
  )
  expect(bridge.listModels).toHaveBeenCalledWith(created.id)
})

it('keeps the chosen relay account when retrying a key change with a manual model', async () => {
  const other = { ...RELAY, id: 'custom-other', protocol: 'messages' as const, keyHint: '••••5678' }
  const { user, key, bridge, changeProtocol } = renderStep({ ...ACTIVE, accounts: [RELAY, other] })
  bridge.saveAccount.mockResolvedValueOnce({ kind: 'manual' }).mockResolvedValue({
    ...ACTIVE,
    accounts: [RELAY, { ...other, manualModel: 'new-model' }],
  })
  bridge.listModels.mockResolvedValue(['new-model'])
  await changeProtocol('Messages')
  await user.type(key, 'sk-new9012{enter}')
  await user.type(screen.getByRole('textbox', { name: '模型 ID' }), 'new-model{enter}')
  expect(bridge.saveAccount).toHaveBeenLastCalledWith(
    expect.objectContaining({ id: other.id, apiKey: 'sk-new9012', manualModel: 'new-model', protocol: 'messages' }),
    'chat',
  )
  expect(bridge.listModels).toHaveBeenCalledWith(other.id)
})

it('keeps an existing relay prefix intact while editing its manual model', async () => {
  const saved = { ...RELAY, baseURL: `${RELAY.baseURL}/messages`, protocol: 'responses' as const, manualModel: 'pro' }
  const { user, bridge } = renderStep({ ...ACTIVE, accounts: [saved] })
  await user.type(screen.getByRole('textbox', { name: '模型 ID' }), '-new{enter}')
  expect(bridge.saveAccount).toHaveBeenCalledWith(
    expect.objectContaining({ id: saved.id, baseURL: saved.baseURL, protocol: saved.protocol, manualModel: 'pro-new' }),
    'chat',
  )
})

it('uses a typed model ID when the relay has no model list and retains the key for this retry', async () => {
  const { user, bridge, key, connect, onNext } = renderStep()
  bridge.saveAccount.mockResolvedValueOnce({ kind: 'manual' }).mockResolvedValue({
    ...SAVED,
    accounts: [{ ...RELAY, manualModel: 'custom-id' }],
  })
  bridge.listModels.mockResolvedValue(['custom-id'])
  await connect()
  expect(screen.getByRole('status')).toHaveTextContent('接口未提供模型列表')
  expect(screen.getByRole('button', { name: '保存' })).toBeDisabled()
  expect(bridge.listModels).not.toHaveBeenCalled()
  expect(key).toHaveValue('  sk-relay1234  ')
  expect(screen.getByRole('textbox', { name: '模型 ID' })).toHaveFocus()
  await user.type(screen.getByRole('textbox', { name: '模型 ID' }), ' custom-id {enter}')
  expect(bridge.saveAccount).toHaveBeenLastCalledWith(
    expect.objectContaining({ id: null, apiKey: 'sk-relay1234', manualModel: 'custom-id' }),
    'chat',
  )
  expect(screen.getByRole('status')).toHaveTextContent('已保存')
  await user.click(screen.getByRole('button', { name: '下一步' }))
  expect(bridge.setChatModel).toHaveBeenCalledWith({ accountId: RELAY.id, model: 'custom-id' })
  expect(onNext).toHaveBeenCalledOnce()
})

it('switches between saved protocols on one relay without reusing a typed key or overwriting either account', async () => {
  const other = { ...RELAY, id: 'other', protocol: 'messages' as const, keyHint: '••••5678' }
  const { user, key, changeProtocol, bridge } = renderStep({ ...ACTIVE, accounts: [RELAY, other] })
  await user.type(key, 'sk-replacement')
  await changeProtocol('Messages')
  expect(key).toHaveValue('')
  expect(key.getAttribute('placeholder')).toContain(other.keyHint)
  await user.click(screen.getByRole('button', { name: '连接' }))
  expect(bridge.listModels).toHaveBeenCalledWith(other.id)
  expect(bridge.saveAccount).not.toHaveBeenCalled()
})

it('leaves the active model unchanged on cancel when changing protocol would drop it', async () => {
  const { user, changeProtocol, bridge, onNext } = renderStep(ACTIVE)
  bridge.saveAccount.mockResolvedValueOnce({ kind: 'confirm', model: 'pro' })
  await changeProtocol('Responses')
  await user.click(screen.getByRole('button', { name: '连接' }))
  expect(screen.getByRole('dialog')).toHaveTextContent('pro')
  await user.click(screen.getByRole('button', { name: '取消' }))
  expect(bridge.saveAccount).toHaveBeenCalledOnce()
  expect(bridge.listModels).not.toHaveBeenCalled()
  expect(bridge.setChatModel).not.toHaveBeenCalled()
  expect(onNext).not.toHaveBeenCalled()
})

it('retries a protocol change for the same account only after confirming the specific main model', async () => {
  const { user, changeProtocol, bridge } = renderStep(ACTIVE)
  bridge.saveAccount.mockResolvedValueOnce({ kind: 'confirm', model: 'pro' }).mockResolvedValue({
    ...SAVED,
    accounts: [{ ...RELAY, protocol: 'responses' }],
  })
  await changeProtocol('Responses')
  await user.click(screen.getByRole('button', { name: '连接' }))
  expect(bridge.saveAccount).toHaveBeenCalledWith(
    expect.objectContaining({ id: RELAY.id, apiKey: '', protocol: 'responses' }),
    'chat',
  )
  await user.click(screen.getByRole('button', { name: strings().models.account.replaceConfirm }))
  expect(bridge.saveAccount).toHaveBeenLastCalledWith(
    expect.objectContaining({ id: RELAY.id, protocol: 'responses', replaceModel: 'pro' }),
    'chat',
  )
  expect(bridge.listModels).toHaveBeenCalledWith(RELAY.id)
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
