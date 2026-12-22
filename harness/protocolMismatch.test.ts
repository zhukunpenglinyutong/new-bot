import { APICallError } from 'ai'
import { expect, it } from 'vitest'
import { protocolMismatch } from './protocolMismatch'

const failedCall = (message: string, statusCode = 400, responseBody?: string) =>
  new APICallError({
    message,
    url: 'https://relay.example.com/v1/chat/completions',
    requestBodyValues: {},
    statusCode,
    responseBody,
  })

it.each([
  ['Unsupported legacy protocol: /v1/chat/completions is not supported. Please use /v1/responses.', 'responses'],
  ['This model only supports the Responses API.', 'responses'],
  ['This model is only available on the /v1/responses endpoint.', 'responses'],
  ['Did you mean to use v1/responses?', 'responses'],
  ['Please use Responses instead.', 'responses'],
  ['请改用 /v1/messages 接口', 'messages'],
  ['该模型仅支持 Messages 协议', 'messages'],
])('identifies the API explicitly requested by the service in "%s"', (message, expected) => {
  expect(protocolMismatch(failedCall(message))).toBe(expected)
})

it('recognizes Chat Completions when the service explicitly requires it', () => {
  const error = new APICallError({
    message: 'Use the Chat Completions API instead.',
    url: 'https://relay.example.com/v1/messages',
    requestBodyValues: {},
    statusCode: 404,
  })
  expect(protocolMismatch(error)).toBe('chat')
})

it.each([
  { error: { message: 'Please use /v1/messages' } },
  { error: 'Please use /v1/messages' },
  { error: { code: 404, message: 'Please use /v1/messages' } },
  { type: 'response.failed', response: { error: { message: 'Please use /v1/messages' } } },
])('reads an explicit suggestion from a relay whose error format the SDK does not recognize (%j)', (body) => {
  expect(protocolMismatch(failedCall('Not found', 404, JSON.stringify(body)))).toBe('messages')
})

it.each([
  'Not Found',
  'Missing required field: messages',
  'Use messages with a valid role',
  'Do not use /v1/responses',
  '/v1/responses is not supported',
  'Please use /v1/chat/completions',
  'Please use /v1/messages/count_tokens',
  'Cannot use /v1/messages',
  'Please use /v1/responses or /v1/messages',
])('does not guess another protocol from "%s"', (message) => {
  expect(protocolMismatch(failedCall(message, 404))).toBeUndefined()
})

it('does not turn a credentials error into a protocol suggestion', () => {
  expect(protocolMismatch(failedCall('Please use /v1/messages', 401))).toBeUndefined()
})
