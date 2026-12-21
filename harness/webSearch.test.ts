// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkTavily, webSearch } from './webSearch'

const DEEPSEEK = { kind: 'deepseek', apiKey: 'sk-test' } as const
const TAVILY = { kind: 'tavily', endpoint: 'https://api.tavily.com/search', apiKey: 'tvly-secret' } as const
const CUSTOM = { ...TAVILY, endpoint: 'https://gateway.example.com/tools/web' }
const HIT = { title: 'News', url: 'https://example.com/news', content: 's'.repeat(2000), score: 0.81 }

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>
beforeEach(() => {
  fetchMock = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('webSearch', () => {
  it('keeps the DeepSeek search request and compact results', async () => {
    fetchMock.mockResolvedValue(
      Response.json({
        results: [
          {
            title: 'AI SDK 7',
            url: 'https://vercel.com/blog/ai-sdk-7',
            site_name: 'Vercel',
            date: '2026-06-24T16:00:00+00:00',
            rerank_score: 2.539,
            summary: 's'.repeat(2000),
            content: 'ignored',
          },
        ],
      }),
    )
    const hits = await webSearch('AI SDK 7', DEEPSEEK)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.deepseek.com/v1/tools/search')
    expect(init).toMatchObject({ method: 'POST', redirect: 'error' })
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer sk-test')
    expect(JSON.parse(String(init?.body))).toEqual({ query: 'AI SDK 7', count: 8 })
    expect(hits).toEqual([
      {
        title: 'AI SDK 7',
        url: 'https://vercel.com/blog/ai-sdk-7',
        site: 'Vercel',
        date: '2026-06-24T16:00:00+00:00',
        score: 2.5,
        summary: 's'.repeat(800),
      },
    ])
  })

  it('keeps the DeepSeek snippet when there is no summary', async () => {
    fetchMock.mockResolvedValue(Response.json({ results: [{ title: 'News', url: HIT.url, snippet: 'short' }] }))
    await expect(webSearch('News', DEEPSEEK)).resolves.toMatchObject([{ summary: 'short' }])
  })

  it.each([TAVILY, CUSTOM])(
    'requests basic Tavily results at $endpoint and returns compact summaries',
    async (config) => {
      fetchMock.mockResolvedValue(
        Response.json({
          results: Array.from({ length: 9 }, () => ({ ...HIT, raw_content: 'ignored' })),
          answer: 'ignored',
        }),
      )
      const hits = await webSearch('today', config)
      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toBe(config.endpoint)
      expect(init).toMatchObject({ method: 'POST', redirect: 'error', signal: expect.any(AbortSignal) })
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer tvly-secret')
      expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json')
      expect(JSON.parse(String(init?.body))).toEqual({ query: 'today', search_depth: 'basic', max_results: 8 })
      expect(hits).toHaveLength(8)
      expect(hits[0]).toEqual({ title: 'News', url: HIT.url, score: 0.81, summary: 's'.repeat(800) })
    },
  )

  it.each([
    { config: DEEPSEEK, status: 401, reason: 'API Key 无效' },
    { config: DEEPSEEK, status: 402, reason: '余额不足' },
    { config: DEEPSEEK, status: 429, reason: '太频繁' },
    { config: TAVILY, status: 401, reason: 'API Key 无效' },
    { config: TAVILY, status: 429, reason: '太频繁' },
    { config: TAVILY, status: 432, reason: '额度' },
    { config: TAVILY, status: 433, reason: '额度' },
    { config: CUSTOM, status: 403, reason: '权限' },
    { config: CUSTOM, status: 404, reason: '找不到搜索接口' },
    { config: CUSTOM, status: 500, reason: 'HTTP 500' },
  ])(
    'explains $config.kind HTTP $status without leaking errors or retrying elsewhere',
    async ({ config, status, reason }) => {
      fetchMock.mockResolvedValue(Response.json({ detail: { error: config.apiKey } }, { status }))
      const request = webSearch('query', config)
      await expect(request).rejects.toThrow(reason)
      await expect(request).rejects.not.toThrow(config.apiKey)
      expect(fetchMock).toHaveBeenCalledTimes(1)
    },
  )

  it('rejects an echoed key even when the summary would cut it in half', async () => {
    const content = 's'.repeat(795) + CUSTOM.apiKey
    fetchMock.mockResolvedValue(Response.json({ results: [{ ...HIT, content }] }))
    await expect(webSearch('today', CUSTOM)).rejects.toThrow('返回')
  })
})

describe('checkTavily', () => {
  it('verifies an official key via usage without sending a search', async () => {
    fetchMock.mockResolvedValue(Response.json({ key: { usage: 0, limit: null } }))
    await checkTavily(TAVILY)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.tavily.com/usage')
    expect(init).toMatchObject({ method: 'GET', redirect: 'error', signal: expect.any(AbortSignal) })
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer tvly-secret')
    expect(init?.body).toBeUndefined()
  })

  it('rejects an unexpected usage response', async () => {
    fetchMock.mockResolvedValue(Response.json({ key: { usage: '0' } }))
    await expect(checkTavily(TAVILY)).rejects.toThrow('返回')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('checks a custom endpoint with one fixed query and accepts an empty list', async () => {
    fetchMock.mockResolvedValue(Response.json({ results: [] }))
    await checkTavily(CUSTOM)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(CUSTOM.endpoint)
    expect(init).toMatchObject({ method: 'POST', redirect: 'error' })
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer tvly-secret')
    expect(JSON.parse(String(init?.body))).toEqual({ query: 'Tavily', search_depth: 'basic', max_results: 1 })
  })

  it.each(['<html>tvly-secret</html>', '{}', '{"results":[{"title":"tvly-secret"}]}'])(
    'rejects malformed search data %s',
    async (body) => {
      fetchMock.mockResolvedValue(new Response(body))
      const request = checkTavily(CUSTOM)
      await expect(request).rejects.toThrow('返回')
      await expect(request).rejects.not.toThrow(CUSTOM.apiKey)
    },
  )

  it('does not expose transport errors to the user', async () => {
    fetchMock.mockRejectedValue(new TypeError('Invalid header Bearer tvly-secret'))
    const request = checkTavily(CUSTOM)
    await expect(request).rejects.toThrow('连不上')
    await expect(request).rejects.not.toThrow(CUSTOM.apiKey)
  })

  it('reports a timeout during connection checks', async () => {
    vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(AbortSignal.abort())
    fetchMock.mockImplementation(async (_, init) => {
      init?.signal?.throwIfAborted()
      return Response.json({ results: [] })
    })
    await expect(checkTavily(CUSTOM)).rejects.toThrow('超时')
  })
})

it('accepts a normal link containing the single-letter placeholder key of a local proxy', async () => {
  fetchMock.mockResolvedValue(Response.json({ results: [HIT] }))
  await expect(webSearch('news', { ...CUSTOM, apiKey: 't' })).resolves.toMatchObject([{ url: HIT.url }])
})

it('rejects a short credential echoed in a result link', async () => {
  const url = 'https://example.com/news?api_key=demo'
  fetchMock.mockResolvedValue(Response.json({ results: [{ ...HIT, url }] }))
  await expect(webSearch('news', { ...CUSTOM, apiKey: 'demo' })).rejects.toThrow('返回')
})
