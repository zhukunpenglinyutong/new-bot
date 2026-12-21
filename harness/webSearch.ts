import { z } from 'zod'
import { containsApiKey, TAVILY_ENDPOINT, type TavilyInput } from '../shared/modelServices'
import { strings } from '../shared/strings'
import { clip } from './textWindow'

const SEARCH_TIMEOUT_MS = 15_000
const MAX_RESULTS = 8
const SUMMARY_CHARS = 800

export type SearchConfig = { kind: 'deepseek'; apiKey: string } | ({ kind: 'tavily' } & TavilyInput)

const Usage = z.object({ key: z.object({ usage: z.number() }) })
const SearchResult = z.object({ title: z.string(), url: z.url({ protocol: /^https?$/ }) })
const DeepSeekResults = z.object({
  results: z.array(
    SearchResult.extend({
      site_name: z.string().nullish(),
      date: z.string().nullish(),
      rerank_score: z.number().nullish(),
      summary: z.string().nullish(),
      snippet: z.string().nullish(),
    }),
  ),
})
const TavilyResults = z.object({
  results: z.array(SearchResult.extend({ content: z.string(), score: z.number() })),
})

export async function webSearch(query: string, config: SearchConfig) {
  const hits = await search(query, config)
  return hits.slice(0, MAX_RESULTS).map((hit) => {
    if (Object.values(hit).some((field) => typeof field === 'string' && containsApiKey(field, config.apiKey)))
      throw new Error(strings().harness.webSearch.invalidResponse)
    return { ...hit, summary: clip(hit.summary, SUMMARY_CHARS) }
  })
}

export async function checkTavily(input: TavilyInput): Promise<void> {
  if (input.endpoint === TAVILY_ENDPOINT) {
    await request(new URL('/usage', TAVILY_ENDPOINT).href, input.apiKey, Usage)
    return
  }
  await tavilySearch('Tavily', input, 1)
}

async function search(query: string, config: SearchConfig) {
  switch (config.kind) {
    case 'deepseek': {
      const { results } = await request('https://api.deepseek.com/v1/tools/search', config.apiKey, DeepSeekResults, {
        query,
        count: MAX_RESULTS,
      })
      return results.map((hit) => ({
        title: hit.title,
        url: hit.url,
        site: hit.site_name,
        date: hit.date,
        score: hit.rerank_score == null ? undefined : Math.round(hit.rerank_score * 10) / 10,
        summary: hit.summary || hit.snippet || '',
      }))
    }
    case 'tavily': {
      const { results } = await tavilySearch(query, config, MAX_RESULTS)
      return results.map((hit) => ({
        title: hit.title,
        url: hit.url,
        score: hit.score,
        summary: hit.content,
      }))
    }
    default:
      return config satisfies never
  }
}

function tavilySearch(query: string, { endpoint, apiKey }: TavilyInput, maxResults: number) {
  return request(endpoint, apiKey, TavilyResults, { query, search_depth: 'basic', max_results: maxResults })
}

async function request<Output>(endpoint: string, apiKey: string, schema: z.ZodType<Output>, body?: object) {
  const words = strings().harness.webSearch
  const signal = AbortSignal.timeout(SEARCH_TIMEOUT_MS)
  let response: Response
  try {
    response = await fetch(endpoint, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${apiKey}`, ...(body && { 'Content-Type': 'application/json' }) },
      body: JSON.stringify(body),
      redirect: 'error',
      signal,
    })
  } catch {
    throw new Error(signal.aborted ? words.timeout : words.unreachable)
  }
  if (!response.ok) {
    const errors: Record<number, string> = {
      401: words.invalidKey,
      402: words.noBalance,
      403: words.noAccess,
      404: words.notFound,
      429: words.tooManyRequests,
      432: words.quotaExceeded,
      433: words.quotaExceeded,
    }
    throw new Error(errors[response.status] ?? words.httpError(response.status))
  }
  const result = schema.safeParse(await response.json().catch(() => undefined))
  if (signal.aborted) throw new Error(words.timeout)
  if (!result.success) throw new Error(words.invalidResponse)
  return result.data
}
