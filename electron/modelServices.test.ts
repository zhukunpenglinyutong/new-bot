// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { safeStorage } from 'electron'
import { assert, beforeEach, expect, it, vi } from 'vitest'
import { SERVICES, TAVILY_ENDPOINT } from '../shared/modelServices'
import { setLanguage } from '../shared/language'
import { strings } from '../shared/strings'
import { createModelServices, modelCredentials } from './modelServices'

const listModels = vi.hoisted(() =>
  vi.fn(async (_endpoint: { service: string; apiKey: string; baseURL: string }) => ['deepseek-flash']),
)
const checkTavily = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../harness/webSearch', () => ({ checkTavily }))
vi.mock('../harness/modelList', () => ({ listModels }))
vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (text: string) => Buffer.from(`sealed:${text}`),
    decryptString: (data: Buffer) => data.toString().replace(/^sealed:/, ''),
  },
}))

const DEEPSEEK = { id: null, service: 'deepseek', name: '', baseURL: 'https://api.deepseek.com', apiKey: 'sk-deep1234' }
const TAVILY = { endpoint: TAVILY_ENDPOINT, apiKey: 'test-tavily-9876' }
const OPENAI = { id: null, service: 'openai', name: '', baseURL: 'https://api.openai.com/v1', apiKey: 'sk-open5678' }

let dir = ''
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'models-'))
  checkTavily.mockReset()
  listModels.mockReset()
  listModels.mockResolvedValue(['deepseek-flash', 'deepseek-pro'])
})

it('starts with no accounts and no model to chat with', () => {
  const services = createModelServices(dir)
  expect(services.view()).toEqual({ accounts: [], chat: null, searchProvider: null, tavily: null })
  expect(services.model()).toBeNull()
})

it('starts chat on the default model and turns web search on when the first account is DeepSeek', async () => {
  const services = createModelServices(dir)
  const view = await services.saveAccount(DEEPSEEK, null)
  assert(!('kind' in view))
  expect(view.chat).toEqual({ accountId: 'deepseek', model: 'deepseek-flash' })
  expect(view.searchProvider).toBe('deepseek')
  expect(services.searchConfig()).toEqual({ kind: 'deepseek', apiKey: DEEPSEEK.apiKey })
})

it('keeps chat where it is when another account is added for nothing in particular', async () => {
  const services = createModelServices(dir)
  await services.saveAccount(DEEPSEEK, null)
  listModels.mockResolvedValue(['gpt-5', 'gpt-5-mini'])
  const view = await services.saveAccount(OPENAI, null)
  assert(!('kind' in view))
  expect(view.chat).toEqual({ accountId: 'deepseek', model: 'deepseek-flash' })
})

it('leaves chat for the user to pick when the service names no model to start on', async () => {
  const services = createModelServices(dir)
  listModels.mockResolvedValue(['babbage-002', 'gpt-5'])
  const view = await services.saveAccount(OPENAI, 'chat')
  assert(!('kind' in view))
  expect(view.chat).toBeNull()
})

it('moves chat to the default model of DeepSeek when it is connected for chat', async () => {
  const services = createModelServices(dir)
  listModels.mockResolvedValue(['gpt-5'])
  await services.saveAccount(OPENAI, null)
  services.setChatModel({ accountId: 'openai', model: 'gpt-5' })
  listModels.mockResolvedValue(['deepseek-flash'])
  const view = await services.saveAccount(DEEPSEEK, 'chat')
  assert(!('kind' in view))
  expect(view.chat).toEqual({ accountId: 'deepseek', model: 'deepseek-flash' })
})

it('keeps the saved key when a change leaves the key empty and the address as it was', async () => {
  const services = createModelServices(dir)
  await services.saveAccount(DEEPSEEK, null)
  await services.saveAccount({ ...DEEPSEEK, id: 'deepseek', apiKey: '' }, null)
  expect(listModels).toHaveBeenLastCalledWith({
    service: 'deepseek',
    apiKey: 'sk-deep1234',
    baseURL: 'https://api.deepseek.com',
  })
})

it('never sends a saved key to a new address: it asks for the key again', async () => {
  const services = createModelServices(dir)
  await services.saveAccount(DEEPSEEK, null)
  listModels.mockClear()
  const moved = { ...DEEPSEEK, id: 'deepseek', apiKey: '', baseURL: 'https://elsewhere.example.com' }
  await expect(services.saveAccount(moved, null)).rejects.toThrow('请填写 API Key')
  expect(listModels).not.toHaveBeenCalled()
})

it('refuses a custom account whose id belongs to another service', async () => {
  const services = createModelServices(dir)
  await services.saveAccount(DEEPSEEK, null)
  const posing = { id: 'deepseek', service: 'custom', name: '中转', baseURL: 'https://relay.example.com', apiKey: '' }
  await expect(services.saveAccount(posing, null)).rejects.toThrow('账号和服务商对不上')
})

it('refuses an endpoint that lists no model to chat with', async () => {
  const services = createModelServices(dir)
  listModels.mockResolvedValue([])
  await expect(services.saveAccount(DEEPSEEK, null)).rejects.toThrow('没有列出可以对话的模型')
})

it('saves nothing when the connection check fails', async () => {
  const services = createModelServices(dir)
  listModels.mockRejectedValue(new Error('API Key 无效'))
  await expect(services.saveAccount(DEEPSEEK, null)).rejects.toThrow('API Key 无效')
  expect(services.view().accounts).toEqual([])
  expect(fs.existsSync(path.join(dir, 'model.bin'))).toBe(false)
})

it('asks for a key before checking a service that needs one', async () => {
  const services = createModelServices(dir)
  await expect(services.saveAccount({ ...OPENAI, apiKey: '' }, null)).rejects.toThrow('请填写 API Key')
  expect(listModels).not.toHaveBeenCalled()
})

it('turns off what an account was used for when it is disconnected', async () => {
  const services = createModelServices(dir)
  await services.saveAccount(DEEPSEEK, null)
  const view = services.removeAccount('deepseek')
  expect(view).toEqual({ accounts: [], chat: null, searchProvider: null, tavily: null })
  expect(services.model()).toBeNull()
})

it('builds the model a bot is set to on its account, and nothing once the account is gone', async () => {
  const services = createModelServices(dir)
  await services.saveAccount(DEEPSEEK, null)
  expect(services.accounts()).toEqual([{ id: 'deepseek', name: 'DeepSeek' }])
  expect(services.modelOf({ accountId: 'deepseek', model: 'deepseek-pro' })).toMatchObject({ modelId: 'deepseek-pro' })
  services.removeAccount('deepseek')
  expect(services.modelOf({ accountId: 'deepseek', model: 'deepseek-pro' })).toBeNull()
})

it('reads accounts saved while there was an assistant model, leaving it out', () => {
  const account = {
    id: 'deepseek',
    service: 'deepseek',
    name: 'DeepSeek',
    baseURL: 'https://api.deepseek.com',
    apiKey: 'k',
  }
  const chat = { accountId: 'deepseek', model: 'deepseek-flash' }
  const saved = { accounts: [account], chat, assistant: chat, searchAccountId: null }
  fs.writeFileSync(path.join(dir, 'model.bin'), `sealed:${JSON.stringify(saved)}`)
  expect(createModelServices(dir).view()).toMatchObject({ chat, searchProvider: null, tavily: null })
  expect(createModelServices(dir).view()).not.toHaveProperty('assistant')
})

it('shows the renderer only the last four characters of a key', async () => {
  const services = createModelServices(dir)
  const view = await services.saveAccount(DEEPSEEK, null)
  assert(!('kind' in view))
  expect(view.accounts).toEqual([
    { id: 'deepseek', service: 'deepseek', name: 'DeepSeek', baseURL: 'https://api.deepseek.com', keyHint: '••••1234' },
  ])
  expect(JSON.stringify(view)).not.toContain('sk-deep1234')
})

it('keeps the accounts and choices across restarts', async () => {
  await createModelServices(dir).saveAccount(DEEPSEEK, null)
  expect(createModelServices(dir).view().chat).toEqual({ accountId: 'deepseek', model: 'deepseek-flash' })
})

it('reads the single connection older versions saved as a DeepSeek account', () => {
  const legacy = { apiKey: 'sk-old0000', baseURL: 'https://api.deepseek.com', model: 'deepseek-pro' }
  fs.writeFileSync(path.join(dir, 'model.bin'), `sealed:${JSON.stringify(legacy)}`)
  const view = createModelServices(dir).view()
  expect(view.accounts.map((account) => account.service)).toEqual(['deepseek'])
  expect(view.chat).toEqual({ accountId: 'deepseek', model: 'deepseek-pro' })
  expect(view.searchProvider).toBe('deepseek')
})

it('reads an older connection to another service as a custom account without web search', () => {
  const legacy = { apiKey: 'sk-old0000', baseURL: 'https://relay.example.com/v1', model: 'qwen-max' }
  fs.writeFileSync(path.join(dir, 'model.bin'), `sealed:${JSON.stringify(legacy)}`)
  const view = createModelServices(dir).view()
  expect(view.accounts.map(({ service, name }) => ({ service, name }))).toEqual([
    { service: 'custom', name: 'relay.example.com' },
  ])
  expect(view.searchProvider).toBeNull()
})

it('refuses a model provider with no built-in search', async () => {
  const services = createModelServices(dir)
  listModels.mockResolvedValue(['gpt-5'])
  await services.saveAccount(OPENAI, null)
  expect(() => services.setSearchProvider('openai')).toThrow()
})

it('keeps web search off for a DeepSeek account on another address, whose key DeepSeek would not take', async () => {
  const services = createModelServices(dir)
  const view = await services.saveAccount({ ...DEEPSEEK, baseURL: 'https://relay.example.com' }, null)
  assert(!('kind' in view))
  expect(view.searchProvider).toBeNull()
  expect(() => services.setSearchProvider('deepseek')).toThrow('DeepSeek 官方地址')
})

it('reads the models of a local service afresh each time, as new ones may have been downloaded', async () => {
  const services = createModelServices(dir)
  const ollama = { id: null, service: 'ollama', name: '', baseURL: 'http://localhost:11434/v1', apiKey: '' }
  await services.saveAccount(ollama, null)
  listModels.mockResolvedValue(['qwen3:8b', 'gemma3:4b'])
  await expect(services.listModels('ollama')).resolves.toEqual(['qwen3:8b', 'gemma3:4b'])
})

it.each([{ baseURL: 'http://localhost:21434/v1' }, { apiKey: 'replacement-key' }])(
  'rejects an in-flight model list when the account changes to %o',
  async (change) => {
    const services = createModelServices(dir)
    const account = { id: 'ollama', service: 'ollama', name: '', baseURL: 'http://localhost:11434/v1', apiKey: '' }
    await services.saveAccount(account, null)
    const previous = Promise.withResolvers<string[]>()
    listModels.mockReturnValueOnce(previous.promise)
    const pending = services.listModels(account.id)
    listModels.mockResolvedValue(['new-model'])
    await services.saveAccount({ ...account, ...change }, null)
    previous.resolve(['old-model'])
    await expect(pending).rejects.toThrow('账号已更改')
    await expect(services.listModels(account.id)).resolves.toEqual(['new-model'])
  },
)

it('lists the models of an account once and then answers from memory', async () => {
  const services = createModelServices(dir)
  await services.saveAccount(DEEPSEEK, null)
  listModels.mockClear()
  await expect(services.listModels('deepseek')).resolves.toEqual(['deepseek-flash', 'deepseek-pro'])
  expect(listModels).not.toHaveBeenCalled()
})

it("shows a provider's account under the provider's name in the app's language, whatever it was saved under", async () => {
  const services = createModelServices(dir)
  await services.saveAccount(
    { ...DEEPSEEK, service: 'qwen', baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1' },
    null,
  )
  setLanguage('en')
  try {
    expect(services.view().accounts.map((account) => account.name)).toEqual(['Qwen'])
    expect(services.accounts()).toEqual([{ id: 'qwen', name: 'Qwen' }])
  } finally {
    setLanguage('zh')
  }
})

it('archives damaged settings only once and clears the issue on the first successful save', async () => {
  const file = path.join(dir, 'model.bin')
  fs.writeFileSync(file, 'sealed:{not json')
  const services = createModelServices(dir)
  expect(services.view()).toStrictEqual({
    credentialIssue: 'damaged',
    accounts: [],
    chat: null,
    searchProvider: null,
    tavily: null,
  })
  const view = await services.saveAccount(DEEPSEEK, null)
  expect(view).not.toHaveProperty('credentialIssue')
  expect(services.view()).toStrictEqual(view)
  expect(fs.readFileSync(file, 'utf8')).not.toContain('credentialIssue')
  await services.saveTavily(TAVILY)
  expect(createModelServices(dir).view()).toEqual(services.view())
  const kept = fs.readdirSync(dir).filter((name) => name.startsWith('model.bin.unreadable-'))
  expect(kept.map((name) => fs.readFileSync(path.join(dir, name), 'utf8'))).toEqual(['sealed:{not json'])
})

it('leaves a file it could not read in place until something is saved, so a keychain that says no once is not final', () => {
  fs.writeFileSync(path.join(dir, 'model.bin'), 'sealed:{not json')
  createModelServices(dir)
  expect(fs.readdirSync(dir)).toEqual(['model.bin'])
})

it('never replaces accounts after a transient keychain refusal, even if encryption recovers', async () => {
  const original = createModelServices(dir)
  await original.saveAccount(DEEPSEEK, null)
  const previous = await original.saveTavily(TAVILY)
  listModels.mockClear()
  checkTavily.mockClear()
  const file = path.join(dir, 'model.bin')
  const saved = fs.readFileSync(file)
  vi.spyOn(safeStorage, 'decryptString').mockImplementationOnce(() => {
    throw new Error('refused')
  })
  const locked = createModelServices(dir)
  expect(locked.view()).toStrictEqual({
    credentialIssue: 'unreadable',
    accounts: [],
    chat: null,
    searchProvider: null,
    tavily: null,
  })
  const failure = new Error(strings().main.accounts.cannotRead('model.bin'))
  await expect(locked.saveAccount(OPENAI, null)).rejects.toThrow(failure)
  await expect(locked.saveTavily(TAVILY)).rejects.toThrow(failure)
  expect(listModels).not.toHaveBeenCalled()
  expect(checkTavily).not.toHaveBeenCalled()
  expect(fs.readFileSync(file)).toEqual(saved)
  expect(fs.readdirSync(dir)).toEqual(['model.bin'])
  expect(createModelServices(dir).view()).toStrictEqual(previous)
  expect(locked.view().credentialIssue).toBe('unreadable')
  expect(() => locked.setSearchProvider(null)).toThrow(failure)
})

it('keeps the environment model usable without hiding or unlocking unreadable credentials', async () => {
  const file = path.join(dir, 'model.bin')
  fs.writeFileSync(file, 'private-ciphertext')
  vi.spyOn(safeStorage, 'decryptString').mockImplementationOnce(() => {
    throw new Error('private-error')
  })
  vi.stubEnv('DEEPSEEK_API_KEY', DEEPSEEK.apiKey)
  try {
    const services = createModelServices(dir)
    expect(services.model()).not.toBeNull()
    const view = services.view()
    expect(view.credentialIssue).toBe('unreadable')
    expect(view.accounts[0].keyHint).toBe('••••1234')
    expect(JSON.stringify(view)).not.toMatch(/private-error|private-ciphertext|sk-deep1234/)
    expect(() => services.setChatModel(view.chat)).toThrow('model.bin')
    await expect(services.saveAccount(OPENAI, null)).rejects.toThrow('model.bin')
    expect(listModels).not.toHaveBeenCalled()
    expect(fs.readFileSync(file, 'utf8')).toBe('private-ciphertext')
  } finally {
    vi.unstubAllEnvs()
  }
})

it('keeps the original unreadable file in place if sealing the replacement fails', async () => {
  const file = path.join(dir, 'model.bin')
  fs.writeFileSync(file, 'sealed:{not json')
  vi.spyOn(safeStorage, 'encryptString').mockImplementationOnce(() => {
    throw new Error('sensitive')
  })
  const services = createModelServices(dir)
  await expect(services.saveAccount(DEEPSEEK, null)).rejects.toThrow('model.bin')
  expect(services.view().credentialIssue).toBe('damaged')
  expect(fs.readFileSync(file, 'utf8')).toBe('sealed:{not json')
})

it.each(['chat', null, 'search'])('clears a main model missing after replacing the account key for %s', async (use) => {
  const services = createModelServices(dir)
  await services.saveAccount(DEEPSEEK, 'chat')
  listModels.mockResolvedValue(['deepseek-pro'])
  await services.saveAccount({ ...DEEPSEEK, id: 'deepseek', apiKey: 'sk-new' }, use)
  expect(services.model()).toBeNull()
  expect(createModelServices(dir).view().chat).toBeNull()
})

it('keeps the main model when it remains available after editing its account', async () => {
  const services = createModelServices(dir)
  const chat = { accountId: 'deepseek', model: 'deepseek-pro' }
  await services.saveAccount(DEEPSEEK, null)
  services.setChatModel(chat)
  await services.saveAccount({ ...DEEPSEEK, id: 'deepseek', apiKey: 'sk-new' }, null)
  expect(createModelServices(dir).view().chat).toEqual(chat)
})

it('clears DeepSeek search when its model account moves to a relay', async () => {
  const services = createModelServices(dir)
  await services.saveAccount(DEEPSEEK, null)
  const view = await services.saveAccount({ ...DEEPSEEK, baseURL: 'https://relay.example.com' }, null)
  assert(!('kind' in view))
  expect(view.searchProvider).toBeNull()
  expect(createModelServices(dir).searchConfig()).toBeNull()
})

it('preserves the previous search choice across the model.bin upgrade', () => {
  const account = { ...DEEPSEEK, id: 'deepseek' }
  const file = path.join(dir, 'model.bin')
  for (const searchAccountId of [null, 'deepseek', 'removed']) {
    const saved = { accounts: [account], chat: null, searchAccountId }
    fs.writeFileSync(file, `sealed:${JSON.stringify(saved)}`)
    const services = createModelServices(dir)
    expect(services.view().searchProvider).toBe(searchAccountId === 'deepseek' ? 'deepseek' : null)
  }
})

it.each(['deepseek', 'tavily', null])(
  'keeps model accounts readable by 1.0.0 after choosing %s for search',
  async (provider) => {
    const file = path.join(dir, 'model.bin')
    const accounts = [{ ...DEEPSEEK, id: 'deepseek' }]
    const chat = { accountId: 'deepseek', model: 'deepseek-flash' }
    fs.writeFileSync(file, safeStorage.encryptString(JSON.stringify({ accounts, chat, searchAccountId: 'deepseek' })))
    const services = createModelServices(dir)
    await services.saveTavily(TAVILY)
    services.setSearchProvider(provider)
    const stored = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)))
    expect(stored).toMatchObject({ accounts, chat, searchAccountId: provider === 'deepseek' ? 'deepseek' : null })
    expect(createModelServices(dir).view()).toMatchObject({
      chat,
      searchProvider: provider,
      tavily: { endpoint: TAVILY_ENDPOINT },
    })
  },
)

it('rejects damaged search data even when the file includes the 1.0.0 search choice', () => {
  const saved = { accounts: [], chat: null, searchAccountId: null, searchProvider: 'tavily', tavily: {} }
  fs.writeFileSync(path.join(dir, 'model.bin'), safeStorage.encryptString(JSON.stringify(saved)))
  expect(() => modelCredentials.read(dir)).toThrow('model.bin')
  expect(createModelServices(dir).view().credentialIssue).toBe('damaged')
})

it('connects Tavily independently of the main model and keeps its key out of the renderer', async () => {
  const services = createModelServices(dir)
  const previous = await services.saveAccount(DEEPSEEK, 'chat')
  listModels.mockClear()
  const view = await services.saveTavily(TAVILY)
  expect(checkTavily).toHaveBeenCalledWith(TAVILY)
  expect(listModels).not.toHaveBeenCalled()
  expect(view).toEqual({
    ...previous,
    searchProvider: 'tavily',
    tavily: { endpoint: TAVILY_ENDPOINT, keyHint: '••••9876' },
  })
  expect(createModelServices(dir).searchConfig()).toEqual({ kind: 'tavily', ...TAVILY })
})

it('lets a user switch and turn off search without forgetting the Tavily connection', async () => {
  const services = createModelServices(dir)
  await services.saveAccount(DEEPSEEK, 'chat')
  await services.saveTavily(TAVILY)
  services.setSearchProvider('deepseek')
  expect(services.searchConfig()).toEqual({ kind: 'deepseek', apiKey: DEEPSEEK.apiKey })
  services.setSearchProvider(null)
  const reopened = createModelServices(dir)
  expect(reopened.searchConfig()).toBeNull()
  reopened.setSearchProvider('tavily')
  expect(reopened.searchConfig()).toEqual({ kind: 'tavily', ...TAVILY })
})

it('never sends the saved Tavily key to a changed endpoint', async () => {
  const services = createModelServices(dir)
  await services.saveTavily(TAVILY)
  checkTavily.mockClear()
  await expect(services.saveTavily({ endpoint: 'https://relay.example.com/search', apiKey: '' })).rejects.toThrow(
    '请填写 API Key',
  )
  expect(checkTavily).not.toHaveBeenCalled()
})

it('leaves the previous search connection intact after a failed Tavily check', async () => {
  const services = createModelServices(dir)
  await services.saveTavily(TAVILY)
  checkTavily.mockRejectedValueOnce(new Error('API Key 无效'))
  await expect(services.saveTavily({ ...TAVILY, apiKey: 'invalid' })).rejects.toThrow('无效')
  expect(createModelServices(dir).searchConfig()).toEqual({ kind: 'tavily', ...TAVILY })
})

it('keeps search off when updating the key of an inactive Tavily connection', async () => {
  const services = createModelServices(dir)
  await services.saveTavily(TAVILY)
  services.setSearchProvider(null)
  const updated = { endpoint: 'https://relay.example.com/search', apiKey: 'updated-key' }
  expect((await services.saveTavily(updated)).searchProvider).toBeNull()
  services.setSearchProvider('tavily')
  expect(services.searchConfig()).toEqual({ kind: 'tavily', ...updated })
})

it('does not switch search when the first model is connected or removed after Tavily', async () => {
  const services = createModelServices(dir)
  await services.saveTavily(TAVILY)
  expect(await services.saveAccount(DEEPSEEK, 'chat')).toMatchObject({ searchProvider: 'tavily' })
  expect(services.removeAccount('deepseek').searchProvider).toBe('tavily')
})

it('disconnects Tavily without falling back to another provider', async () => {
  const services = createModelServices(dir)
  await services.saveAccount(DEEPSEEK, 'chat')
  await services.saveTavily(TAVILY)
  expect(services.removeTavily()).toMatchObject({ searchProvider: null, tavily: null })
  expect(() => createModelServices(dir).setSearchProvider('tavily')).toThrow('Tavily')
})

it('leaves DeepSeek search on when removing an inactive Tavily connection', async () => {
  const services = createModelServices(dir)
  await services.saveAccount(DEEPSEEK, 'chat')
  await services.saveTavily(TAVILY)
  services.setSearchProvider('deepseek')
  expect(services.removeTavily()).toMatchObject({ searchProvider: 'deepseek', tavily: null })
})

it.each(['http://api.deepseek.com', 'https://api.deepseek.com:9000', 'https://relay.example.net'])(
  'rejects a nonofficial DeepSeek search origin before sending credentials to %s',
  async (baseURL) => {
    const services = createModelServices(dir)
    await expect(services.saveAccount({ ...DEEPSEEK, baseURL }, 'search')).rejects.toThrow('DeepSeek 官方地址')
    expect(listModels).not.toHaveBeenCalled()
  },
)

it('keeps the main model unset when connecting DeepSeek only for search', async () => {
  const services = createModelServices(dir)
  expect(await services.saveAccount(DEEPSEEK, 'search')).toMatchObject({ chat: null, searchProvider: 'deepseek' })
})

it('keeps search off if it was turned off while Tavily was connecting', async () => {
  const services = createModelServices(dir)
  await services.saveAccount(DEEPSEEK, 'chat')
  const pending = services.saveTavily(TAVILY)
  services.setSearchProvider(null)
  await expect(pending).rejects.toThrow('未生效')
  expect(createModelServices(dir).view()).toMatchObject({ searchProvider: null, tavily: null })
})

it('does not restore a removed account when its earlier check finishes', async () => {
  const services = createModelServices(dir)
  await services.saveAccount(DEEPSEEK, 'chat')
  const pending = services.saveAccount({ ...DEEPSEEK, apiKey: 'test-replacement' }, 'search')
  services.removeAccount('deepseek')
  await expect(pending).rejects.toThrow('未生效')
  expect(createModelServices(dir).view()).toMatchObject({ accounts: [], searchProvider: null })
})

it('asks for a Tavily URL free of the API key before making a test request', async () => {
  const services = createModelServices(dir)
  const endpoint = 'https://relay.example.com/' + TAVILY.apiKey + '/search'
  await expect(services.saveTavily({ ...TAVILY, endpoint })).rejects.toThrow('API Key')
  expect(checkTavily).not.toHaveBeenCalled()
})

const relay = {
  id: null,
  service: 'custom',
  name: 'Relay',
  baseURL: 'https://relay.example.com/v1',
  apiKey: 'example-key',
  protocol: 'messages',
}

it('retries an empty custom model list and caches the recovered models', async () => {
  await createModelServices(dir).saveAccount(relay, null)
  const restored = createModelServices(dir)
  const [account] = restored.view().accounts
  listModels.mockClear().mockResolvedValueOnce([]).mockResolvedValueOnce(['recovered'])
  expect(await restored.listModels(account.id)).toEqual([])
  expect(await restored.listModels(account.id)).toEqual(['recovered'])
  expect(await restored.listModels(account.id)).toEqual(['recovered'])
  expect(listModels).toHaveBeenCalledTimes(2)
})

it.each([
  { service: 'openai', provider: 'openai.responses' },
  { service: 'anthropic', provider: 'anthropic.messages' },
] as const)(
  'uses the new endpoint protocol when moving $service to a proxy and back',
  async ({ service, provider }) => {
    const services = createModelServices(dir)
    const input = { ...OPENAI, service, baseURL: SERVICES[service].baseURL }
    const choice = { accountId: service, model: 'example' }
    await services.saveAccount(input, null)
    const moved = { ...input, id: service, baseURL: relay.baseURL, apiKey: relay.apiKey }
    await services.previewAccount(moved)
    expect(listModels).toHaveBeenLastCalledWith(
      expect.objectContaining({ baseURL: relay.baseURL, protocol: undefined }),
    )
    await services.saveAccount(moved, null)
    expect(services.modelOf(choice)?.provider).toBe(`${service}.chat`)
    await services.saveAccount({ ...input, id: service }, null)
    expect(createModelServices(dir).modelOf(choice)?.provider).toBe(provider)
  },
)

it('previews without saving and lets an endpoint with no list use a persistent manual model', async () => {
  const services = createModelServices(dir)
  listModels.mockResolvedValue([])
  expect(await services.previewAccount(relay)).toEqual([])
  expect(await services.saveAccount(relay, null)).toEqual({ kind: 'manual' })
  expect(services.view().accounts).toEqual([])
  listModels.mockClear()
  await services.saveAccount({ ...relay, manualModel: ' relay-model ' }, null)
  const [account] = services.view().accounts
  expect(account).toMatchObject({ protocol: 'messages', manualModel: 'relay-model' })
  expect(JSON.stringify(account)).not.toContain(relay.apiKey)
  services.setChatModel({ accountId: account.id, model: 'relay-model' })
  const restored = createModelServices(dir)
  expect(await restored.listModels(account.id)).toEqual(['relay-model'])
  expect(restored.model()?.provider).toBe('anthropic.messages')
  expect(listModels).not.toHaveBeenCalled()
})

it('keeps same-address protocols separate and confirms the exact main model before clearing it', async () => {
  const services = createModelServices(dir)
  await services.saveAccount(relay, null)
  await services.saveAccount({ ...relay, protocol: 'responses' }, null)
  const [one, two] = services.view().accounts
  const chat = { accountId: one.id, model: 'first' }
  services.setChatModel(chat)
  const change = { ...relay, id: one.id, apiKey: '', manualModel: 'second', protocol: 'chat' }
  expect(await services.saveAccount({ ...change, replaceModel: 'stale' }, null)).toEqual({
    kind: 'confirm',
    model: 'first',
  })
  expect(services.view().chat).toEqual(chat)
  expect(services.model()?.provider).toBe('anthropic.messages')
  expect(services.modelOf({ ...chat, accountId: two.id })?.provider).toBe('openai.responses')
  await services.saveAccount({ ...change, replaceModel: 'first' }, null)
  expect(services.view().chat).toBeNull()
  expect(services.modelOf(chat)?.provider).toBe('custom.chat')
  expect(await services.listModels(one.id)).toEqual(['second'])
})

it('never sends the saved custom key to another address on preview, test or save', async () => {
  const services = createModelServices(dir)
  await services.saveAccount(relay, null)
  listModels.mockClear()
  const input = { ...relay, id: services.view().accounts[0].id, apiKey: '', baseURL: 'https://different.example.com' }
  await expect(services.previewAccount(input)).rejects.toThrow('请填写 API Key')
  await expect(services.testAccount(input, 'model')).rejects.toThrow('请填写 API Key')
  await expect(services.saveAccount({ ...input, manualModel: 'model' }, null)).rejects.toThrow('请填写 API Key')
  expect(listModels).not.toHaveBeenCalled()
})

it('keeps an older official account on Chat even after editing but gives new official accounts their native protocol', async () => {
  const services = createModelServices(dir)
  await services.saveAccount(OPENAI, null)
  const choice = { accountId: 'openai', model: 'example' }
  expect(services.modelOf(choice)?.provider).toBe('openai.responses')
  const previous = { ...OPENAI, id: 'openai', name: 'OpenAI' }
  fs.writeFileSync(
    path.join(dir, 'model.bin'),
    safeStorage.encryptString(
      JSON.stringify({ accounts: [previous], chat: choice, searchProvider: null, tavily: null }),
    ),
  )
  const restored = createModelServices(dir)
  expect(restored.model()?.provider).toBe('openai.chat')
  listModels.mockResolvedValue(['example'])
  await restored.saveAccount(previous, null)
  expect(restored.model()?.provider).toBe('openai.chat')
})
