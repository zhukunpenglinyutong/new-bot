// @vitest-environment node
import { createServer } from 'node:http'
import { generateText, streamText, stepCountIs, tool } from 'ai'
import { afterEach, assert, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { describeError } from '../harness/describeError'
import { runModel } from '../harness/runModel'
import { MODEL_PROTOCOLS, ModelProtocol } from '../shared/modelServices'
import { accountModel, testModel } from './accountModel'

const relay = { service: 'custom' as const, baseURL: 'https://relay.example.com/v1', apiKey: 'example-key' }
const model = 'claude-sonnet-4-5'
const reply = 'OK'
const usage = { input_tokens: 7, output_tokens: 2, total_tokens: 9 }
const toolInput = '{"place":"Shanghai"}'
const call = {
  id: 'fc_1',
  status: 'completed',
  type: 'function_call',
  call_id: 'call_test',
  name: 'lookup',
  arguments: toolInput,
}
const outputMessage = {
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  status: 'completed',
  content: [{ type: 'output_text', text: reply, annotations: [] }],
}

function responses(useTool: boolean) {
  const response = {
    id: useTool ? 'resp_tool' : 'resp_text',
    model,
    created_at: 1766185827,
    object: 'response',
    status: 'completed',
    usage,
    output: [useTool ? call : outputMessage],
  }
  const stream = [
    { type: 'response.created', response },
    {
      type: 'response.output_item.added',
      output_index: 0,
      item: useTool ? { ...call, arguments: '' } : { ...outputMessage, content: [] },
    },
    useTool
      ? { type: 'response.function_call_arguments.delta', output_index: 0, item_id: call.id, delta: toolInput }
      : {
          type: 'response.output_text.delta',
          output_index: 0,
          item_id: outputMessage.id,
          content_index: 0,
          delta: reply,
        },
    { type: 'response.output_item.done', output_index: 0, item: useTool ? call : outputMessage },
    { type: 'response.completed', response },
  ]
  return { response, stream }
}

function messages(useTool: boolean) {
  const stop_reason = useTool ? 'tool_use' : 'end_turn'
  const response = {
    type: 'message',
    role: 'assistant',
    id: useTool ? 'msg_tool' : 'msg_text',
    model,
    stop_reason,
    stop_sequence: null,
    content: [{ type: 'text', text: reply }],
    usage,
  }
  const stream = [
    { type: 'message_start', message: { ...response, stop_reason: null, content: [] } },
    {
      type: 'content_block_start',
      index: 0,
      content_block: useTool
        ? { type: 'tool_use', name: 'lookup', id: 'toolu_1', input: {} }
        : { type: 'text', text: '' },
    },
    {
      type: 'content_block_delta',
      index: 0,
      delta: useTool ? { type: 'input_json_delta', partial_json: toolInput } : { type: 'text_delta', text: reply },
    },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason, stop_sequence: null }, usage },
    { type: 'message_stop' },
  ]
  return { response, stream }
}

function events(stream: unknown[]) {
  return new Response(stream.map((item) => 'data: ' + JSON.stringify(item) + '\n\n').join(''), {
    headers: { 'Content-Type': 'text/event-stream' },
  })
}

function chosenModel(baseURL: string, protocol: ModelProtocol) {
  const main = accountModel({ ...relay, baseURL: baseURL + '/main', protocol: 'responses' }, 'main')
  return runModel(
    main,
    { accountId: 'relay', model },
    {
      accounts: () => [],
      listModels: async () => [],
      modelOf: () => accountModel({ ...relay, baseURL: baseURL + '/chosen', protocol }, model),
    },
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it.each(ModelProtocol.options)('rejects a %s redirect without following it or falling back', async (protocol) => {
  const paths: string[] = []
  const server = createServer((request, response) => {
    paths.push(request.url ?? '')
    if (paths.length === 1) response.writeHead(307, { Location: '/moved' }).end(relay.apiKey)
    else response.writeHead(400).end()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const address = server.address()
    assert(address && typeof address !== 'string')
    const run = chosenModel(`http://127.0.0.1:${address.port}`, protocol)
    const result = streamText({ model: run.model, prompt: 'private', maxRetries: 0, onError: () => {} })
    const errors: string[] = []
    for await (const part of result.fullStream) {
      if (part.type === 'error') errors.push(describeError(part.error).message)
    }
    expect(paths).toEqual(['/chosen' + MODEL_PROTOCOLS[protocol].path])
    expect(run.fallbackFrom()).toBeUndefined()
    expect(errors).toEqual(['接口返回错误（HTTP 307）'])
  } finally {
    server.close()
  }
})

it('falls back on a missing model reported before any Responses output', async () => {
  const failure = {
    type: 'response.failed',
    sequence_number: 1,
    response: { error: { code: 'model_not_found', message: 'Unknown model: ' + model } },
  }
  const send = vi
    .fn()
    .mockResolvedValueOnce(events([failure]))
    .mockResolvedValueOnce(events(responses(false).stream))
  vi.stubGlobal('fetch', send)
  const run = chosenModel(relay.baseURL, 'responses')
  const answer = streamText({ model: run.model, prompt: 'hello', maxRetries: 0, onError: () => {} })
  expect(await answer.text).toBe(reply)
  expect(run.fallbackFrom()).toBe(model)
  expect(send.mock.calls.map(([url]) => url)).toEqual([
    relay.baseURL + '/chosen/responses',
    relay.baseURL + '/main/responses',
  ])
})

it('reports a protocol error when a Responses endpoint answers HTTP 200 with Chat Completions', async () => {
  const send = vi.fn(async () =>
    events([{ id: 'chat-1', choices: [{ index: 0, delta: { content: relay.apiKey }, finish_reason: 'stop' }] }]),
  )
  vi.stubGlobal('fetch', send)
  await expect(testModel({ ...relay, protocol: 'responses' }, model)).rejects.toThrow('接口协议')
  expect(send).toHaveBeenCalledOnce()
})

it('keeps encrypted reasoning across tools for a namespaced OpenAI reasoning model', async () => {
  const alias = 'openai/gpt-5'
  const reasoning = { id: 'rs_1', type: 'reasoning', summary: [], encrypted_content: 'opaque' }
  const { response } = responses(true)
  const first = { ...response, model: alias, output: [reasoning, call] }
  const send = vi
    .fn()
    .mockResolvedValueOnce(
      events([
        { type: 'response.created', response: first },
        { type: 'response.output_item.added', output_index: 0, item: { id: reasoning.id, type: 'reasoning' } },
        { type: 'response.output_item.done', output_index: 0, item: reasoning },
        { type: 'response.output_item.added', output_index: 1, item: { ...call, arguments: '' } },
        { type: 'response.function_call_arguments.delta', output_index: 1, item_id: call.id, delta: toolInput },
        { type: 'response.output_item.done', output_index: 1, item: call },
        { type: 'response.completed', response: first },
      ]),
    )
    .mockResolvedValueOnce(events(responses(false).stream))
  vi.stubGlobal('fetch', send)
  const answer = streamText({
    model: accountModel({ ...relay, protocol: 'responses' }, alias),
    prompt: 'hello',
    tools: { lookup: tool({ inputSchema: z.object({ place: z.string() }), execute: async () => 'found' }) },
    stopWhen: stepCountIs(2),
  })
  expect(await answer.text).toBe(reply)
  const [start, followUp] = send.mock.calls.map(([, init]) => JSON.parse(init.body))
  expect(start).toMatchObject({ model: alias, store: false, include: ['reasoning.encrypted_content'] })
  expect(followUp.input).toContainEqual(reasoning)
})

it.each(['openai/gpt-4o', 'openai/unknown', 'other/gpt-5'])(
  'leaves Responses requests for %s free of extra reasoning parameters',
  async (id) => {
    const send = vi.fn().mockResolvedValueOnce(events(responses(false).stream))
    vi.stubGlobal('fetch', send)
    await testModel({ ...relay, protocol: 'responses' }, id)
    expect(JSON.parse(send.mock.calls[0][1].body)).not.toHaveProperty('include')
  },
)

it.each(['responses', 'messages'] as const)(
  'streams tool calls and generates non-streaming summaries over %s',
  async (protocol) => {
    const requests: string[] = []
    const send = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe(relay.baseURL + MODEL_PROTOCOLS[protocol].path)
      assert(typeof init.body === 'string')
      const body = JSON.parse(init.body)
      requests.push(init.body)
      const headers = new Headers(init.headers)
      expect(init.redirect).toBe('manual')
      if (protocol === 'responses') {
        expect(body.store).toBe(false)
        expect(headers.get('authorization')).toBe('Bearer ' + relay.apiKey)
      } else {
        expect(headers.get('x-api-key')).toBe(relay.apiKey)
        expect(headers.has('anthropic-version')).toBe(true)
      }
      const fixture = protocol === 'responses' ? responses : messages
      const { response, stream } = fixture(requests.length === 1)
      return body.stream ? events(stream) : Response.json(response)
    })
    vi.stubGlobal('fetch', send)
    const opts = { model: accountModel({ ...relay, protocol }, model), prompt: 'hello', maxRetries: 0 }
    const execute = vi.fn(async () => 'from-local-tool')
    const lookup = tool({
      description: 'demo',
      inputSchema: z.object({ place: z.string(), hint: z.string().optional() }),
      execute,
    })
    const answer = streamText({ ...opts, tools: { lookup }, stopWhen: stepCountIs(2) })
    for await (const part of answer.fullStream) {
      if (part.type === 'error') throw part.error
    }
    expect(await answer.text).toBe(reply)
    expect(await answer.totalUsage).toMatchObject({ inputTokens: 14, outputTokens: 4 })
    expect(execute).toHaveBeenCalledOnce()
    expect(requests[1]).toContain('from-local-tool')
    expect((await generateText(opts)).text).toBe(reply)
    expect(requests).toHaveLength(3)
  },
)

it.each(ModelProtocol.options)('tests %s with no saved key, environment key, tools or history', async (protocol) => {
  vi.stubEnv('OPENAI_API_KEY', 'private')
  vi.stubEnv('ANTHROPIC_API_KEY', 'private')
  const send = vi.fn(async (_url: string, _init: RequestInit) => {
    if (protocol === 'responses') return events(responses(false).stream)
    if (protocol === 'messages') return events(messages(false).stream)
    return events([
      {
        id: 'chat-1',
        model,
        created: 1766185827,
        choices: [{ index: 0, delta: { content: reply }, finish_reason: 'stop' }],
      },
    ])
  })
  vi.stubGlobal('fetch', send)
  await expect(testModel({ ...relay, protocol, apiKey: '' }, model)).resolves.toBeNull()
  expect(send).toHaveBeenCalledOnce()
  const [url, init] = send.mock.calls[0]
  expect(url).toBe(relay.baseURL + MODEL_PROTOCOLS[protocol].path)
  const headers = new Headers(init.headers)
  expect(init.redirect).toBe('manual')
  expect(headers.get('x-opencode-session')).toMatch(/^test-/)
  expect(headers.has('authorization')).toBe(false)
  expect(headers.has('x-api-key')).toBe(false)
  assert(typeof init.body === 'string')
  const body = JSON.parse(init.body)
  expect(body.tools ?? []).toEqual([])
  expect(body.input ?? body.messages).toHaveLength(1)
})

it('only suggests a protocol on an explicit mismatch, without retrying or replaying the request', async () => {
  const send = vi.fn(async () =>
    Response.json({ error: { message: 'Unsupported protocol. Use /v1/responses instead.' } }, { status: 400 }),
  )
  vi.stubGlobal('fetch', send)
  await expect(testModel(relay, model)).resolves.toBe('responses')
  expect(send).toHaveBeenCalledOnce()
})

it('rejects a connection test with no text and hides the raw service error', async () => {
  const send = vi
    .fn()
    .mockResolvedValueOnce(events([]))
    .mockResolvedValueOnce(Response.json({ error: { message: relay.apiKey } }, { status: 401 }))
  vi.stubGlobal('fetch', send)
  await expect(testModel(relay, model)).rejects.toThrow('未收到有效回复')
  await expect(testModel(relay, model)).rejects.toThrow('API Key 无效')
  expect(send).toHaveBeenCalledTimes(2)
})

it('recognizes protocol or key errors sent as events in a successful HTTP stream', async () => {
  const failure = (code: string, message: string) =>
    events([{ error: { type: 'invalid_request_error', message, code } }])
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(failure('400', 'Please use /v1/responses instead'))
      .mockResolvedValueOnce(failure('401', relay.apiKey)),
  )
  await expect(testModel(relay, model)).resolves.toBe('responses')
  await expect(testModel(relay, model)).rejects.toThrow('API Key 无效')
})
