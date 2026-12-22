// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listModels } from './modelList'

const account = { service: 'custom' as const, apiKey: 'sk-abc', baseURL: 'https://api.example.com/v1' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('listModels', () => {
  it('asks the endpoint for its models with the key', async () => {
    fetchMock.mockResolvedValue(json({ data: [{ id: 'm1' }] }))
    await listModels(account)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.com/v1/models',
      expect.objectContaining({ headers: { Authorization: 'Bearer sk-abc' } }),
    )
  })

  it('sends no key to a local service that has none', async () => {
    fetchMock.mockResolvedValue(json({ data: [] }))
    await listModels({ service: 'ollama', apiKey: '', baseURL: 'http://localhost:11434/v1' })
    expect(fetchMock).toHaveBeenCalledWith('http://localhost:11434/v1/models', expect.objectContaining({ headers: {} }))
  })

  it('returns the chat models sorted by name, leaving out embeddings, speech and image models', async () => {
    fetchMock.mockResolvedValue(
      json({ data: [{ id: 'gpt-5' }, { id: 'text-embedding-3-small' }, { id: 'gpt-image-1' }, { id: 'claude-x' }] }),
    )
    await expect(listModels(account)).resolves.toEqual(['claude-x', 'gpt-5'])
  })

  it('reads a catalog that names its models by slug', async () => {
    fetchMock.mockResolvedValue(
      json({ models: [{ id: null, slug: 'deepseek/deepseek-v4.1-flash-1017', visibility: 'list' }] }),
    )
    await expect(listModels(account)).resolves.toEqual(['deepseek/deepseek-v4.1-flash-1017'])
  })

  it('leaves out the models a catalog keeps off its list', async () => {
    fetchMock.mockResolvedValue(
      json({
        models: [
          { slug: 'listed', visibility: 'list' },
          { slug: 'hidden', visibility: 'hide' },
          { slug: 'unlisted', visibility: 'none' },
        ],
      }),
    )
    await expect(listModels(account)).resolves.toEqual(['listed'])
  })

  it('prefers the id to the slug', async () => {
    fetchMock.mockResolvedValue(json({ models: [{ id: 'id-wins', slug: 'slug-loses' }] }))
    await expect(listModels(account)).resolves.toEqual(['id-wins'])
  })

  it('falls back to the slug when the id is blank', async () => {
    fetchMock.mockResolvedValue(json({ models: [{ id: ' ', slug: 'from-slug' }] }))
    await expect(listModels(account)).resolves.toEqual(['from-slug'])
  })

  it('trims the spaces around a model id', async () => {
    fetchMock.mockResolvedValue(json({ data: [{ id: ' gpt-5 ' }] }))
    await expect(listModels(account)).resolves.toEqual(['gpt-5'])
  })

  it('keeps the other models when one entry is malformed', async () => {
    fetchMock.mockResolvedValue(json({ data: [{ id: 'a' }, null, 5, ['b'], { id: 7 }, { id: 'c' }] }))
    await expect(listModels(account)).resolves.toEqual(['a', 'c'])
  })

  it('reads models when data lists none it can use', async () => {
    fetchMock.mockResolvedValue(json({ data: [], models: [{ slug: 'fallback-model' }] }))
    await expect(listModels(account)).resolves.toEqual(['fallback-model'])
  })

  it('keeps data over models when data lists models', async () => {
    fetchMock.mockResolvedValue(json({ data: [{ id: 'openai-model' }], models: [{ slug: 'codex-model' }] }))
    await expect(listModels(account)).resolves.toEqual(['openai-model'])
  })

  it('accepts a bare array of ids, slugs and strings', async () => {
    fetchMock.mockResolvedValue(json(['x', { id: 'y' }, { slug: 'z' }]))
    await expect(listModels(account)).resolves.toEqual(['x', 'y', 'z'])
  })

  it('checks an OpenRouter key at /key, as OpenRouter lists its models to anyone', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [{ id: 'openai/gpt-5' }] })).mockResolvedValueOnce(json({}, 401))
    const openrouter = {
      service: 'openrouter' as const,
      apiKey: 'sk-or-wrong',
      baseURL: 'https://openrouter.ai/api/v1',
    }
    await expect(listModels(openrouter)).rejects.toThrow('API Key 无效')
    expect(fetchMock).toHaveBeenLastCalledWith('https://openrouter.ai/api/v1/key', expect.anything())
  })

  it('returns no models when the server sends no list', async () => {
    fetchMock.mockResolvedValue(json({}))
    await expect(listModels(account)).resolves.toEqual([])
  })

  it('rejects an address that answers with a web page instead of the API', async () => {
    fetchMock.mockResolvedValue(new Response('<!doctype html><html></html>', { status: 200 }))
    await expect(listModels(account)).rejects.toThrow('/v1')
  })

  it('turns HTTP and network failures into readable reasons', async () => {
    fetchMock.mockResolvedValue(json({}, 401))
    await expect(listModels(account)).rejects.toThrow('API Key 无效，请检查 Key 和接口地址是否匹配')
    fetchMock.mockResolvedValue(json({}, 400))
    await expect(listModels(account)).rejects.toThrow('API Key 无效')
    fetchMock.mockResolvedValue(json({}, 500))
    await expect(listModels(account)).rejects.toThrow('HTTP 500')
    fetchMock.mockRejectedValue(new TypeError('fetch failed'))
    await expect(listModels(account)).rejects.toThrow('连不上接口地址')
  })
})

it('lists Messages models with the same credentials as inference and refuses redirects', async () => {
  fetchMock.mockResolvedValue(json({ data: [{ id: 'relay-chat' }] }))
  await expect(listModels({ ...account, protocol: 'messages' })).resolves.toEqual(['relay-chat'])
  expect(fetchMock).toHaveBeenCalledWith(
    account.baseURL + '/models',
    expect.objectContaining({
      headers: { 'x-api-key': account.apiKey, 'anthropic-version': '2023-06-01' },
      redirect: 'error',
    }),
  )
})

it.each([404, 405, 501])('allows manual selection when the relay has no listing (%i)', async (status) => {
  fetchMock.mockResolvedValue(json({}, status))
  await expect(listModels(account)).resolves.toEqual([])
  await expect(listModels({ ...account, service: 'openai' })).rejects.toThrow()
})

it('does not expose a credential echoed by the model catalog', async () => {
  fetchMock.mockResolvedValue(json({ data: [{ id: account.apiKey }, 'other'] }))
  await expect(listModels(account)).resolves.toEqual(['other'])
})
