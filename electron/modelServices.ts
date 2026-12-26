import { z } from 'zod'
import { listModels } from '../harness/modelList'
import type { ModelObject } from '../harness/runModel'
import { checkTavily, type SearchConfig } from '../harness/webSearch'
import {
  AccountId,
  AccountInput,
  accountProtocol,
  type AccountSaveResult,
  containsApiKey,
  ManualModel,
  ModelProtocol,
  AccountUse,
  canSearch,
  type CredentialIssue,
  DEEPSEEK_MODEL,
  ModelChoice,
  type ModelServicesView,
  SearchProvider,
  SERVICES,
  ServiceId,
  TavilyInput,
} from '../shared/modelServices'
import { strings } from '../shared/strings'
import { newId } from '../shared/newId'
import { accountModel, testModel } from './accountModel'
import { credentialFile } from './credentialFile'

const CUSTOM_PREFIX = 'custom-'

const Account = z.object({
  id: AccountId,
  service: ServiceId,
  name: z.string(),
  baseURL: z.string(),
  apiKey: z.string(),
  protocol: ModelProtocol.optional(),
  manualModel: ManualModel.optional(),
})
type Account = z.infer<typeof Account>

const ModelAccounts = z.object({
  accounts: z.array(Account),
  chat: ModelChoice.nullable(),
})
const Saved = ModelAccounts.extend({
  searchProvider: SearchProvider.nullable(),
  tavily: TavilyInput.nullable(),
})
type Saved = z.infer<typeof Saved>

const LegacyAccounts = ModelAccounts.extend({
  searchAccountId: AccountId.nullable(),
  searchProvider: z.never().optional(),
  tavily: z.never().optional(),
}).transform(
  ({ accounts, chat, searchAccountId }): Saved => ({
    accounts,
    chat,
    searchProvider: accounts.some((account) => account.id === searchAccountId && canSearch(account))
      ? 'deepseek'
      : null,
    tavily: null,
  }),
)

/** The one connection older versions saved, before there were accounts. */
const LegacyConfig = z.object({
  apiKey: z.string().min(1),
  baseURL: z.string().url().default(SERVICES.deepseek.baseURL),
  model: z.string().min(1).default(DEEPSEEK_MODEL),
})

const EMPTY: Saved = { accounts: [], chat: null, searchProvider: null, tavily: null }
export const modelCredentials = credentialFile(
  'model.bin',
  z.union([Saved, LegacyAccounts, LegacyConfig.transform(fromLegacy)]),
)

/**
 * Model accounts and web search connections are encrypted with the system keychain.
 * Keys never leave the main process: the renderer gets views with the last four characters.
 */
export function createModelServices(dir: string) {
  const credentials = modelCredentials.open(dir)
  let saved = credentials.value ?? fromEnv()
  let model = modelOf(saved.accounts, saved.chat)
  const modelsByAccount = new Map<string, string[]>()

  const accountOf = (id: string) => saved.accounts.find((account) => account.id === id)
  const view = () => viewOf(saved, credentials.credentialIssue)

  function write(next: Saved): ModelServicesView {
    const updated = next.searchProvider && !searchConfigOf(next) ? { ...next, searchProvider: null } : next
    // Version 1.0.0 rejects the entire account file if searchAccountId is missing.
    const searchAccountId =
      updated.searchProvider === 'deepseek' ? (updated.accounts.find(canSearch)?.id ?? null) : null
    const stored = { ...updated, searchAccountId }
    credentials.write(stored)
    if (updated.accounts !== saved.accounts || updated.chat !== saved.chat)
      model = modelOf(updated.accounts, updated.chat)
    saved = updated
    return view()
  }

  return {
    model: () => model, // the main model; null = none chosen yet
    accounts: () => saved.accounts.map((account) => ({ id: account.id, name: nameOf(account) })),
    modelOf: (choice: ModelChoice) => modelOf(saved.accounts, choice), // null: its account was removed
    searchConfig: () => searchConfigOf(saved),
    view,
    async listModels(accountId: unknown) {
      const account = accountOf(parse(AccountId, accountId))
      if (!account) throw new Error(disconnected())
      const isLocal = SERVICES[account.service].kind === 'local'
      const cached = isLocal ? undefined : modelsByAccount.get(account.id)
      if (cached) return cached
      const listed = await modelsFor(account)
      if (accountOf(account.id) !== account) throw new Error(strings().models.menu.accountChanged)
      if (listed.length) modelsByAccount.set(account.id, listed)
      return listed
    },
    async previewAccount(input: unknown) {
      const before = saved
      const models = await modelsFor(prepareAccount(before, parse(AccountInput, input)))
      if (saved !== before) throw new Error(strings().main.accounts.superseded)
      return models
    },
    async testAccount(input: unknown, model: unknown) {
      const before = saved
      const account = prepareAccount(before, parse(AccountInput, input))
      const result = await testModel(account, parse(ModelChoice.shape.model, model))
      if (saved !== before) throw new Error(strings().main.accounts.superseded)
      return result
    },
    async saveAccount(input: unknown, use: unknown): Promise<AccountSaveResult> {
      credentials.ensureWritable()
      const forUse = parse(AccountUse.nullable(), use)
      const parsed = parse(AccountInput, input)
      if (forUse === 'search' && !canSearch(parsed)) throw new Error(strings().main.accounts.searchNeedsDeepSeek)
      const before = saved
      const account = prepareAccount(before, parsed)
      const models = await modelsFor(account)
      if (saved !== before) throw new Error(strings().main.accounts.superseded)
      if (!models.length) {
        if (account.service === 'custom') return { kind: 'manual' }
        throw new Error(strings().main.accounts.noChatModels)
      }
      const next = withAccount(saved, account, models, forUse)
      if (account.service === 'custom' && saved.chat && !next.chat && parsed.replaceModel !== saved.chat.model)
        return { kind: 'confirm', model: saved.chat.model }
      const view = write(next)
      modelsByAccount.set(account.id, models)
      return view
    },
    removeAccount(accountId: unknown) {
      const id = parse(AccountId, accountId)
      modelsByAccount.delete(id)
      return write(withoutAccount(saved, id))
    },
    setChatModel(choice: unknown) {
      const chat = parse(ModelChoice, choice)
      if (!accountOf(chat.accountId)) throw new Error(disconnected())
      return write({ ...saved, chat })
    },
    setSearchProvider(provider: unknown) {
      const searchProvider = parse(SearchProvider.nullable(), provider)
      const next = { ...saved, searchProvider }
      if (searchProvider && !searchConfigOf(next)) {
        const words = strings().main.accounts
        throw new Error(searchProvider === 'deepseek' ? words.searchNeedsDeepSeek : words.searchNeedsTavily)
      }
      return write(next)
    },
    async saveTavily(input: unknown) {
      credentials.ensureWritable()
      const tavily = parse(TavilyInput, input)
      const before = saved
      await checkTavily(tavily)
      if (saved !== before) throw new Error(strings().main.accounts.superseded)
      return write({ ...saved, tavily, searchProvider: saved.tavily ? saved.searchProvider : 'tavily' })
    },
    removeTavily() {
      return write({ ...saved, tavily: null })
    },
  }
}

// Everything from the renderer is untrusted input; the first problem becomes the message the user sees.
function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const parsed = schema.safeParse(input)
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? strings().main.accounts.invalidInput)
  return parsed.data
}

function prepareAccount(saved: Saved, input: z.output<typeof AccountInput>): Account {
  const service = SERVICES[input.service]
  const id = service.kind === 'custom' ? (input.id ?? newId(CUSTOM_PREFIX)) : service.id
  const words = strings().main.accounts
  if ((service.kind === 'custom' && !id.startsWith(CUSTOM_PREFIX)) || (input.id && input.id !== id))
    throw new Error(words.serviceMismatch)
  const existing = saved.accounts.find((account) => account.id === id)
  if (service.kind === 'custom' && input.id && !existing) throw new Error(disconnected())
  const apiKey = input.apiKey || (existing?.baseURL === input.baseURL ? existing.apiKey : '')
  if ((service.kind === 'key' || existing?.apiKey) && !apiKey) throw new Error(words.needKey)
  if (service.kind === 'custom' && !input.name) throw new Error(words.needName)
  const name = service.kind === 'custom' ? input.name : service.name
  const protocol = accountProtocol(input, existing)
  const { baseURL, manualModel } = input
  if (apiKey && (containsApiKey(name, apiKey) || (manualModel && containsApiKey(manualModel, apiKey))))
    throw new Error(words.keyInField)
  return {
    id,
    service: service.id,
    name,
    baseURL,
    apiKey,
    ...(protocol !== 'chat' && { protocol }),
    ...(manualModel && { manualModel }),
  }
}

function modelsFor({ manualModel, service, baseURL, apiKey, protocol }: Account) {
  return manualModel ? [manualModel] : listModels({ service, baseURL, apiKey, protocol })
}

/**
 * Saved with the account added or replaced. A use with nothing set yet starts on it, and so does the use it was
 * connected for; chat only when the service names a model to start on, as a listed one may not chat at all.
 */
function withAccount(saved: Saved, account: Account, models: string[], use: AccountUse | null): Saved {
  const isKnown = saved.accounts.some((known) => known.id === account.id)
  const accounts = isKnown
    ? saved.accounts.map((known) => (known.id === account.id ? account : known))
    : [...saved.accounts, account]
  const model = SERVICES[account.service].defaultModel
  const canStartChat =
    model !== null && models.includes(model) && (use === 'chat' || (use === null && saved.chat === null))
  const previous = saved.chat
  const hasLostModel = previous?.accountId === account.id && !models.includes(previous.model)
  const chat = canStartChat ? { accountId: account.id, model } : hasLostModel ? null : previous
  const isFirst = saved.accounts.length === 0 && !saved.tavily
  const searchProvider = canSearch(account) && (use === 'search' || isFirst) ? 'deepseek' : saved.searchProvider
  return { ...saved, accounts, chat, searchProvider }
}

/** Saved without the account; whatever used it is turned off. */
function withoutAccount(saved: Saved, id: string): Saved {
  return {
    ...saved,
    accounts: saved.accounts.filter((account) => account.id !== id),
    chat: saved.chat?.accountId === id ? null : saved.chat,
  }
}

function searchConfigOf({ accounts, searchProvider, tavily }: Saved): SearchConfig | null {
  switch (searchProvider) {
    case 'deepseek': {
      const account = accounts.find(canSearch)
      return account?.apiKey ? { kind: searchProvider, apiKey: account.apiKey } : null
    }
    case 'tavily':
      return tavily && { kind: searchProvider, ...tavily }
    case null:
      return null
    default:
      return searchProvider satisfies never
  }
}

const disconnected = () => strings().main.accounts.disconnected

// a service's own name follows the app's language; only a custom account keeps the name the user gave it
const nameOf = (account: Pick<Account, 'service' | 'name'>) =>
  SERVICES[account.service].kind === 'custom' ? account.name : SERVICES[account.service].name

const keyHint = (apiKey: string) => (apiKey ? '••••' + (apiKey.length > 4 ? apiKey.slice(-4) : '') : '')

function viewOf(
  { accounts, chat, searchProvider, tavily }: Saved,
  credentialIssue?: CredentialIssue,
): ModelServicesView {
  return {
    ...(credentialIssue && { credentialIssue }),
    accounts: accounts.map(({ apiKey, ...account }) => ({
      ...account,
      name: nameOf(account),
      keyHint: keyHint(apiKey),
    })),
    chat,
    searchProvider,
    tavily: tavily && { endpoint: tavily.endpoint, keyHint: keyHint(tavily.apiKey) },
  }
}

function modelOf(accounts: Account[], choice: ModelChoice | null): ModelObject | null {
  const account = accounts.find((candidate) => candidate.id === choice?.accountId)
  return account && choice ? accountModel(account, choice.model) : null
}

/** The single connection of older versions as accounts: a DeepSeek one when it pointed at DeepSeek, a custom one otherwise. */
function fromLegacy({ apiKey, baseURL, model }: z.output<typeof LegacyConfig>): Saved {
  const host = new URL(baseURL).hostname
  const isOfficial = canSearch({ service: 'deepseek', baseURL })
  const service = isOfficial || /deepseek/i.test(model) ? 'deepseek' : 'custom'
  const id = service === 'deepseek' ? 'deepseek' : `${CUSTOM_PREFIX}legacy`
  const name = service === 'deepseek' ? SERVICES.deepseek.name : host
  return {
    accounts: [{ id, service, name, baseURL, apiKey }],
    chat: { accountId: id, model },
    searchProvider: isOfficial ? 'deepseek' : null,
    tavily: null,
  }
}

// What the app saved wins, so fixing a bad key in the UI works; DEEPSEEK_API_KEY is only a fallback for dev.
function fromEnv(): Saved {
  const envKey = process.env.DEEPSEEK_API_KEY
  if (!envKey) return EMPTY
  return fromLegacy({
    apiKey: envKey,
    baseURL: SERVICES.deepseek.baseURL,
    model: process.env.DEEPSEEK_MODEL ?? DEEPSEEK_MODEL,
  })
}
