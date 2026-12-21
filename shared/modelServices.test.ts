import { expect, it } from 'vitest'
import { AccountInput } from './modelServices'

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
