import { expect, it } from 'vitest'
import {
  AccountInput,
  accountProtocol,
  SERVICES,
  splitModelAddress,
  TavilyInput,
  TAVILY_ENDPOINT,
} from './modelServices'

const account = { id: null, service: 'custom', name: 'Relay', apiKey: 'sk-test' }

it.each([
  'https://api.example.org/proxy/v1',
  'http://localhost:11434/v1',
  'http://127.0.0.1:8000',
  'http://[::1]:1234/v1',
])('keeps the host, port and path of %s while trimming whitespace and trailing slashes', (baseURL) => {
  expect(AccountInput.parse({ ...account, baseURL: `  ${baseURL}/// ` }).baseURL).toBe(baseURL)
})

it.each([
  'ftp://example.org',
  'https:///v1',
  'http://host:99999',
  'https://example.org/my api',
  'https://example.org\\v1',
  'https://user:password@example.org/v1',
  'https://example.org/v1?key=secret',
  'https://example.org/v1#models',
  'https://example.org/v1?',
  'https://example.org/v1#',
])('rejects %s as a base for model requests', (baseURL) => {
  expect(AccountInput.safeParse({ ...account, baseURL }).success).toBe(false)
})

it.each(['https://relay.example.net/v2/search/', 'http://127.0.0.1:8077/search', 'http://[::1]:8080/search'])(
  'keeps the complete Tavily endpoint %s',
  (endpoint) => {
    expect(TavilyInput.parse({ endpoint, apiKey: ' test-key ' })).toEqual({ endpoint, apiKey: 'test-key' })
  },
)

it('recognizes the official Tavily endpoint with a trailing slash', () => {
  expect(TavilyInput.parse({ endpoint: TAVILY_ENDPOINT + '/', apiKey: 'test-key' }).endpoint).toBe(TAVILY_ENDPOINT)
})

it.each([
  'http://search.example.org/search',
  'http://localhost.example.org/search',
  'https://name:password@relay.example.net/search',
  'https://relay.example.net/search?key=secret',
  'https://relay.example.net/search#secret',
  'not an address',
])('refuses the unsafe Tavily endpoint %s', (endpoint) => {
  expect(TavilyInput.safeParse({ endpoint, apiKey: 'test-key' }).success).toBe(false)
})

it('rejects a short key used as a path segment in the Tavily endpoint', () => {
  const endpoint = 'https://relay.example.net/demo/search'
  expect(TavilyInput.safeParse({ endpoint, apiKey: 'demo' }).success).toBe(false)
})

it.each([
  ['chat', '/chat/completions'],
  ['messages', '/messages'],
  ['responses', '/responses'],
])('recognizes a complete %s URL and keeps the proxy path', (protocol, path) => {
  const baseURL = 'https://proxy.example.org/my/api/v1'
  expect(splitModelAddress(` ${baseURL}${path}/ `)).toEqual({ baseURL, protocol })
})

it.each(['https://proxy/v1', 'https://proxy/messages-v2', 'https://proxy/responses?secret', 'http://messages'])(
  'never infers a protocol from %s',
  (url) => expect(splitModelAddress(url)).toBeNull(),
)

it('allows only custom endpoints to specify a model ID or select a protocol', () => {
  const input = { ...account, baseURL: 'https://relay/v1' }
  for (const invalid of [
    { protocol: 'invalid' },
    { manualModel: 'one two' },
    { service: 'deepseek', protocol: 'responses' },
    { service: 'openai', manualModel: 'gpt-4' },
  ])
    expect(AccountInput.safeParse({ ...input, ...invalid }).success).toBe(false)
})

it('chooses native protocols for new official accounts and keeps previous or proxied accounts on Chat', () => {
  for (const service of ['openai', 'anthropic'] as const) {
    const input = { service, baseURL: SERVICES[service].baseURL, id: null }
    expect(accountProtocol(input)).toBe(service === 'openai' ? 'responses' : 'messages')
    expect(accountProtocol({ ...input, id: service })).toBe('chat')
    expect(accountProtocol({ ...input, baseURL: 'https://proxy/v1' })).toBe('chat')
  }
})

it('matches official hosts regardless of case and the explicit default port', () => {
  expect(accountProtocol({ id: null, service: 'openai', baseURL: 'https://API.OPENAI.com:443/v1/' })).toBe('responses')
})

it('uses the canonical Messages base address for the official root without changing relay paths', () => {
  const input = { ...account, protocol: 'messages' }
  for (const root of ['https://api.anthropic.com', 'https://API.ANTHROPIC.COM:443/']) {
    expect(AccountInput.parse({ ...input, baseURL: root }).baseURL).toBe(SERVICES.anthropic.baseURL)
  }
  const baseURL = 'https://proxy.test'
  expect(AccountInput.parse({ ...input, baseURL }).baseURL).toBe(baseURL)
})
