import { z } from 'zod'
import { strings } from '../shared/strings'
import { containsApiKey, type ModelProtocol, type ServiceId } from '../shared/modelServices'

const TIMEOUT_MS = 10_000

const ModelName = z.string().trim().min(1)
const ListedModel = z
  .union([
    ModelName,
    z.object({
      id: ModelName.nullish().catch(null),
      slug: ModelName.nullish().catch(null),
      visibility: z.unknown().optional(),
    }),
  ])
  .nullable()
  .catch(null)
const ListedModels = z.array(ListedModel)
const DataList = z.object({ data: ListedModels })
const ModelsList = z.object({ models: ListedModels })

const statusErrors = (): Record<number, string> => ({
  400: strings().harness.modelList.invalidKey,
  401: strings().harness.modelList.invalidKey,
  403: strings().harness.modelList.noAccess,
  404: strings().harness.modelList.noModelsPath,
  429: strings().harness.modelList.tooManyRequests,
})

const NOT_FOR_CHAT =
  /embed|whisper|tts|dall-e|audio|transcri|moderation|rerank|speech|realtime|image|video|sora|veo|seedream|seedance|cogview|cogvideo|kolors|flux|wan2|wanx/i

export async function listModels(endpoint: Endpoint): Promise<string[]> {
  const { service, baseURL, apiKey } = endpoint
  const body = await getJson(`${baseURL}/models`, endpoint)
  // OpenRouter lists its models to anyone, so only /key shows whether the key works
  if (service === 'openrouter') await getJson(`${baseURL}/key`, endpoint)
  const ids = modelIdsOf(body).filter((id) => !NOT_FOR_CHAT.test(id) && (!apiKey || !containsApiKey(id, apiKey)))
  return [...new Set(ids)].sort((a, b) => a.localeCompare(b))
}

interface Endpoint {
  protocol?: ModelProtocol
  service: ServiceId
  apiKey: string
  baseURL: string
}

/** Model ids from the OpenAI (`data[].id`), bare-array and Codex (`models[].slug`) response shapes. */
function modelIdsOf(body: unknown): string[] {
  const data = DataList.safeParse(body)
  const dataIds = data.success ? modelIdsIn(data.data.data) : []
  if (dataIds.length > 0) return dataIds

  const bare = ListedModels.safeParse(body)
  if (bare.success) return modelIdsIn(bare.data)

  const models = ModelsList.safeParse(body)
  return models.success ? modelIdsIn(models.data.models) : []
}

function modelIdsIn(listed: z.output<typeof ListedModels>): string[] {
  return listed.flatMap((model) => modelIdOf(model) ?? [])
}

function modelIdOf(model: z.output<typeof ListedModel>): string | null {
  if (model === null || typeof model === 'string') return model
  // Codex catalogs show only "list" models in their picker; "hide" and "none" stay out
  if (model.visibility === 'hide' || model.visibility === 'none') return null
  return model.id ?? model.slug ?? null
}

async function getJson(url: string, { apiKey, service, protocol }: Endpoint): Promise<unknown> {
  const headers: Record<string, string> = {}
  if (protocol === 'messages') {
    headers['anthropic-version'] = '2023-06-01'
    if (apiKey) headers['x-api-key'] = apiKey
  } else if (apiKey) headers.Authorization = `Bearer ${apiKey}`
  let res: Response
  try {
    res = await fetch(url, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new Error(strings().harness.modelList.unreachable)
  }
  if (service === 'custom' && [404, 405, 501].includes(res.status)) return []
  if (!res.ok) throw new Error(statusErrors()[res.status] ?? strings().harness.modelList.httpError(res.status))
  const body: unknown = await res.json().catch(() => undefined)
  // gateways serve their web page with 200 on unknown paths, so a missing /v1 looks like success
  if (body === undefined) throw new Error(strings().harness.modelList.webPage)
  return body
}
