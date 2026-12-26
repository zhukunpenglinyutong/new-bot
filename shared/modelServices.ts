import { z } from 'zod'
import { strings } from './strings'

const SERVICE_IDS = [
  'deepseek',
  'openai',
  'anthropic',
  'gemini',
  'qwen',
  'kimi',
  'glm',
  'doubao',
  'grok',
  'minimax',
  'siliconflow',
  'openrouter',
  'ollama',
  'lmstudio',
  'bionic',
  'omlx',
  'custom',
] as const
export const ServiceId = z.enum(SERVICE_IDS)
export type ServiceId = z.infer<typeof ServiceId>

export const ModelProtocol = z.enum(['chat', 'responses', 'messages'], {
  error: () => strings().common.account.invalidProtocol,
})
export type ModelProtocol = z.infer<typeof ModelProtocol>

export const MODEL_PROTOCOLS = {
  chat: { name: 'Chat Completions', path: '/chat/completions' },
  responses: { name: 'Responses', path: '/responses' },
  messages: { name: 'Messages', path: '/messages' },
} satisfies Record<ModelProtocol, { name: string; path: string }>

export interface Service {
  id: ServiceId
  name: string
  kind: 'key' | 'local' | 'custom' // local: runs on this machine, its key optional; custom: any compatible endpoint the user names
  baseURL: string
  keyPage: string | null // where its API keys are made
  defaultModel: string | null // what chat starts on when the account is connected; otherwise the first model it lists
}

export const DEEPSEEK_MODEL = 'deepseek-flash'

export const SERVICES: Record<ServiceId, Service> = {
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    kind: 'key',
    baseURL: 'https://api.deepseek.com',
    keyPage: 'https://platform.deepseek.com/api_keys',
    defaultModel: DEEPSEEK_MODEL,
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    kind: 'key',
    baseURL: 'https://api.openai.com/v1',
    keyPage: 'https://platform.openai.com/api-keys',
    defaultModel: null,
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic',
    kind: 'key',
    baseURL: 'https://api.anthropic.com/v1',
    keyPage: 'https://console.anthropic.com/settings/keys',
    defaultModel: null,
  },
  gemini: {
    id: 'gemini',
    name: 'Gemini',
    kind: 'key',
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyPage: 'https://aistudio.google.com/apikey',
    defaultModel: null,
  },
  qwen: {
    id: 'qwen',
    get name() {
      return strings().common.services.qwen
    },
    kind: 'key',
    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    keyPage: 'https://bailian.console.aliyun.com',
    defaultModel: null,
  },
  kimi: {
    id: 'kimi',
    name: 'Kimi',
    kind: 'key',
    baseURL: 'https://api.moonshot.cn/v1',
    keyPage: 'https://platform.moonshot.cn/console/api-keys',
    defaultModel: null,
  },
  glm: {
    id: 'glm',
    get name() {
      return strings().common.services.glm
    },
    kind: 'key',
    baseURL: 'https://open.bigmodel.cn/api/paas/v4',
    keyPage: 'https://open.bigmodel.cn/usercenter/apikeys',
    defaultModel: null,
  },
  doubao: {
    id: 'doubao',
    get name() {
      return strings().common.services.doubao
    },
    kind: 'key',
    baseURL: 'https://ark.cn-beijing.volces.com/api/v3',
    keyPage: 'https://console.volcengine.com/ark',
    defaultModel: null,
  },
  grok: {
    id: 'grok',
    name: 'Grok',
    kind: 'key',
    baseURL: 'https://api.x.ai/v1',
    keyPage: 'https://console.x.ai',
    defaultModel: null,
  },
  minimax: {
    id: 'minimax',
    name: 'MiniMax',
    kind: 'key',
    baseURL: 'https://api.minimaxi.com/v1',
    keyPage: 'https://platform.minimaxi.com',
    defaultModel: null,
  },
  siliconflow: {
    id: 'siliconflow',
    get name() {
      return strings().common.services.siliconflow
    },
    kind: 'key',
    baseURL: 'https://api.siliconflow.cn/v1',
    keyPage: 'https://cloud.siliconflow.cn/account/ak',
    defaultModel: null,
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    kind: 'key',
    baseURL: 'https://openrouter.ai/api/v1',
    keyPage: 'https://openrouter.ai/settings/keys',
    defaultModel: null,
  },
  ollama: {
    id: 'ollama',
    name: 'Ollama',
    kind: 'local',
    baseURL: 'http://localhost:11434/v1',
    keyPage: null,
    defaultModel: null,
  },
  lmstudio: {
    id: 'lmstudio',
    name: 'LM Studio',
    kind: 'local',
    baseURL: 'http://localhost:1234/v1',
    keyPage: null,
    defaultModel: null,
  },
  bionic: {
    id: 'bionic',
    name: 'Bionic',
    kind: 'local',
    baseURL: 'http://localhost:1235/v1',
    keyPage: null,
    defaultModel: null,
  },
  omlx: {
    id: 'omlx',
    name: 'oMLX',
    kind: 'local',
    baseURL: 'http://localhost:8000/v1',
    keyPage: null,
    defaultModel: null,
  },
  custom: {
    id: 'custom',
    get name() {
      return strings().common.services.custom
    },
    kind: 'custom',
    baseURL: '',
    keyPage: null,
    defaultModel: null,
  },
}

export const AccountId = z.string().min(1).max(100)
export const ACCOUNT_NAME_MAX = 40

/** Whether web_search can go through the account: DeepSeek's search API only takes keys of DeepSeek itself. */
export function canSearch(account: { service: ServiceId; baseURL: string }): boolean {
  return account.service === 'deepseek' && URL.parse(account.baseURL)?.origin === SERVICES.deepseek.baseURL
}

/** A model of one of the user's accounts: the main model, or the one a bot, routine, flow or task is set to. */
export const ModelChoice = z.object({ accountId: AccountId, model: z.string().trim().min(1).max(200) })
export type ModelChoice = z.infer<typeof ModelChoice>

export const BotModelTarget = z.enum(['chat', 'tasks'])
export type BotModelTarget = z.infer<typeof BotModelTarget>

/** What an account is being connected for, so saving it also puts it to that use. */
export const AccountUse = z.enum(['chat', 'search'])
export type AccountUse = z.infer<typeof AccountUse>

const ApiAddress = z
  .string()
  .trim()
  .regex(/^https?:\/\/[^/]/i, { error: () => strings().common.account.addressScheme })
  .refine(
    (address) => {
      const url = URL.parse(address)
      return url && !url.username && !url.password && !/[\s\\?#]/.test(address)
    },
    { error: () => strings().common.account.invalidAddress },
  )

export const ModelBaseURL = ApiAddress.transform((url) => url.replace(/\/+$/, ''))

// The Messages SDK appends /v1 to the official root, so listing and confirmation must use it too.
export function modelBaseFor(baseURL: string, protocol?: ModelProtocol) {
  if (protocol !== 'messages') return baseURL
  const official = SERVICES.anthropic.baseURL
  return new URL(baseURL).href === new URL(official).origin + '/' ? official : baseURL
}

export function splitModelAddress(value: string) {
  const address = ModelBaseURL.safeParse(value)
  if (!address.success) return null
  const path = new URL(address.data).pathname
  const protocol = ModelProtocol.options.find((entry) => path.endsWith(MODEL_PROTOCOLS[entry].path))
  if (!protocol) return null
  const baseURL = address.data.slice(0, -MODEL_PROTOCOLS[protocol].path.length)
  return { baseURL, protocol }
}

export function accountProtocol(
  input: Pick<AccountInput, 'id' | 'service' | 'baseURL' | 'protocol'>,
  existing: Pick<AccountView, 'baseURL' | 'protocol'> | null = input.id === null ? null : input,
): ModelProtocol {
  const { service, baseURL } = input
  if (service === 'custom') return input.protocol ?? 'chat'
  if (existing?.baseURL === baseURL) return existing.protocol ?? 'chat'
  if (URL.parse(baseURL)?.href.replace(/\/+$/, '') !== SERVICES[service].baseURL) return 'chat'
  if (service === 'openai') return 'responses'
  if (service === 'anthropic') return 'messages'
  return 'chat'
}

const ApiKey = z
  .string()
  .trim()
  .max(400, { error: () => strings().common.account.keyTooLong })
  .regex(/^\S*$/, { error: () => strings().common.account.keyHasSpaces })

export const SearchProvider = z.enum(['deepseek', 'tavily'], {
  error: () => strings().common.account.invalidSearchProvider,
})
export type SearchProvider = z.infer<typeof SearchProvider>

export const TAVILY_ENDPOINT = 'https://api.tavily.com/search'

export function containsApiKey(text: string, apiKey: string) {
  if (!text.includes(apiKey)) return false
  return apiKey.length >= 8 || text.includes('Bearer ' + apiKey) || text.split(/[/?&=#]/).includes(apiKey)
}

export const TavilyInput = z
  .object({
    endpoint: ApiAddress.transform((address) => new URL(address))
      .refine((url) => url.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), {
        abort: true,
        error: () => strings().common.account.searchNeedsHttps,
      })
      .transform((url) => (url.href === TAVILY_ENDPOINT + '/' ? TAVILY_ENDPOINT : url.href)),
    apiKey: ApiKey.min(1, { error: () => strings().main.accounts.needKey }),
  })
  .refine(({ endpoint, apiKey }) => !containsApiKey(endpoint, apiKey), {
    error: () => strings().common.account.keyInAddress,
  })
export type TavilyInput = z.input<typeof TavilyInput>

export const ManualModel = z
  .string()
  .trim()
  .regex(/^\S{1,200}$/, { error: () => strings().common.account.invalidModelId })

/** An account to connect or change, as the renderer sends it. */
export const AccountInput = z
  .object({
    id: AccountId.nullable(), // null: a new account
    service: ServiceId,
    // only a custom account takes the user's name
    name: z
      .string()
      .trim()
      .max(ACCOUNT_NAME_MAX, {
        error: () => strings().common.account.nameTooLong(ACCOUNT_NAME_MAX),
      }),
    baseURL: ModelBaseURL,
    // '' = keep the saved one when the address stays, or none
    apiKey: ApiKey,
    protocol: ModelProtocol.optional(),
    manualModel: ManualModel.optional(),
    replaceModel: ModelChoice.shape.model.optional(),
  })
  .refine((input) => input.service === 'custom' || (!input.protocol && !input.manualModel), {
    error: () => strings().common.account.invalidProtocol,
  })
  .refine((input) => !input.apiKey || !containsApiKey(input.baseURL, input.apiKey), {
    error: () => strings().common.account.keyInAddress,
  })
  .transform((input) => ({ ...input, baseURL: modelBaseFor(input.baseURL, input.protocol) }))
export type AccountInput = z.input<typeof AccountInput>

/** What the renderer may see of an account: never the key itself. */
export interface AccountView {
  id: string
  service: ServiceId
  name: string
  baseURL: string
  protocol?: ModelProtocol
  manualModel?: string
  keyHint: string // '' when it has no key
}

export type AccountSaveResult = ModelServicesView | { kind: 'manual' } | { kind: 'confirm'; model: string }

export type CredentialIssue = 'unreadable' | 'damaged'

/** The 模型服务 page: the accounts, and what each use is set to. */
export interface ModelServicesView {
  credentialIssue?: CredentialIssue
  accounts: AccountView[]
  chat: ModelChoice | null // the main model; null: the bots cannot reply until one is chosen
  searchProvider: SearchProvider | null
  tavily: { endpoint: string; keyHint: string } | null
}
