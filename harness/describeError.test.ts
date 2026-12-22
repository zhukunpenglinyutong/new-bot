import { APICallError, InvalidResponseDataError, RetryError } from 'ai'
import { expect, it } from 'vitest'
import { describeError, isUnreachable } from './describeError'

const unreachable = new APICallError({
  message: 'Cannot connect to API: ',
  url: 'http://127.0.0.1:1234/v1/chat/completions',
  requestBodyValues: {},
  isRetryable: true,
})

it('says which model service it cannot reach, after the retries gave up, instead of the bare network error', () => {
  const error = new RetryError({
    message: 'Failed after 3 attempts.',
    reason: 'maxRetriesExceeded',
    errors: [unreachable],
  })
  expect(describeError(error).message).toBe(
    '连不上模型服务 127.0.0.1:1234，请检查网络；本机的模型（Ollama、LM Studio 等）要先打开',
  )
})

it('says which model service it cannot reach when the call was not retried', () => {
  expect(describeError(unreachable).message).toContain('连不上模型服务 127.0.0.1:1234')
})

it.each([{ responseBody: 'sk-test-secret' }, { responseHeaders: {} }, { data: { choices: [] } }, { statusCode: 200 }])(
  'treats a malformed reply as a response and keeps it private (%j)',
  (details) => {
    const error = new APICallError({
      message: 'Unexpected response: sk-test-secret',
      url: 'https://relay.example.com/v1/responses',
      requestBodyValues: {},
      ...details,
    })
    expect(isUnreachable(error)).toBe(false)
    expect(describeError(error).message).toContain('接口协议')
    expect(describeError(error).message).not.toContain('sk-test-secret')
  },
)

it('reports the HTTP status without echoing private details from the service', () => {
  const answered = new APICallError({
    message: 'Internal Server Error: sk-test-secret',
    url: 'https://api.deepseek.com/chat/completions',
    requestBodyValues: {},
    statusCode: 500,
  })
  expect(describeError(answered).message).toBe('接口返回错误（HTTP 500）')
})

it('only shows the requested protocol when a service includes credentials in its error', () => {
  const error = new APICallError({
    message: 'Invalid endpoint for sk-test-secret. Please use /v1/responses instead.',
    url: 'https://relay.example.com/v1/chat/completions',
    requestBodyValues: {},
    statusCode: 404,
  })
  const { message } = describeError(error)
  expect(message).toContain('Responses')
  expect(message).toContain('接口协议')
  expect(message).not.toContain('sk-test-secret')
})

it('does not reveal the contents of a malformed response stream', () => {
  const error = new InvalidResponseDataError({ data: 'sk-test-secret' })
  expect(describeError(error).message).not.toContain('sk-test-secret')
  expect(describeError(error).message).toContain('接口协议')
})
