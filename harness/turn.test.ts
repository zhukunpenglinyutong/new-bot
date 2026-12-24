// @vitest-environment node
import { APICallError, simulateReadableStream, tool } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { expect, it, vi } from 'vitest'
import { z } from 'zod'
import { createStore } from './store'
import { runTurn } from './turn'

function setup(model: MockLanguageModelV4) {
  const store = createStore(':memory:')
  store.syncRoster([{ id: 'writer', name: '写作' }])
  return {
    store,
    botId: 'writer',
    transcriptId: 'writer',
    runId: 'run',
    model: { model, current: model, name: () => model.modelId, fallbackFrom: () => undefined },
    system: '',
    messages: [{ role: 'user' as const, content: '写一段' }],
    tools: {},
    maxSteps: 1,
    silenceSeconds: 5,
    trace: { title: '写一段', inputs: [], compaction: null },
    onTrace: () => {},
  }
}

it('keeps the raw service error out of the debug trace and logs', async () => {
  const error = new APICallError({
    url: 'https://relay.example.com/v1/chat/completions',
    message: 'Invalid endpoint for sk-test-secret. Use /v1/responses',
    requestBodyValues: {},
    statusCode: 400,
  })
  const options = setup(
    new MockLanguageModelV4({
      doStream: async () => {
        throw error
      },
    }),
  )
  const onTrace = vi.fn()
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    await expect(runTurn({ ...options, onTrace })).rejects.toBe(error)
    expect(onTrace).toHaveBeenLastCalledWith(expect.objectContaining({ error: expect.stringContaining('Responses') }))
    expect(JSON.stringify(onTrace.mock.calls)).not.toContain('sk-test-secret')
    expect(log).not.toHaveBeenCalled()
  } finally {
    log.mockRestore()
    options.store.close()
  }
})

it('does not recreate a deleted chat when stopping a partially streamed reply', async () => {
  const options = setup(
    new MockLanguageModelV4({
      doStream: async ({ abortSignal }) => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] })
            controller.enqueue({ type: 'text-start', id: 't' })
            controller.enqueue({ type: 'text-delta', id: 't', delta: '写到一半' })
            abortSignal?.addEventListener('abort', () => controller.error(abortSignal.reason))
          },
        }),
      }),
    }),
  )
  const stop = new AbortController()
  const { store, botId } = options
  await runTurn({
    ...options,
    stopSignal: stop.signal,
    onStreaming(text) {
      if (!text) return
      stop.abort()
      store.deleteBot(botId)
    },
  })
  expect(store.get().bots[botId]).toBeUndefined()
  expect(store.range(botId, 1)).toEqual([])
  store.close()
})

it('discards late tool results and usage after the tool’s bot is deleted', async () => {
  const options = setup(
    new MockLanguageModelV4({
      doStream: {
        stream: simulateReadableStream({
          chunks: [
            { type: 'stream-start', warnings: [] },
            { type: 'tool-call', toolCallId: 'call', toolName: 'lookup', input: '{}' },
            {
              type: 'finish',
              finishReason: { unified: 'tool-calls', raw: undefined },
              usage: {
                inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
                outputTokens: { total: 1, text: 1, reasoning: undefined },
              },
            },
          ],
        }),
      },
    }),
  )
  const { store, botId } = options
  await runTurn({
    ...options,
    tools: {
      lookup: tool({
        inputSchema: z.object({}),
        execute: async () => {
          store.deleteBot(botId)
          return '结果'
        },
      }),
    },
  })
  expect(store.get().bots[botId]).toBeUndefined()
  expect(store.range(botId, 1)).toEqual([])
  expect(store.usageRuns(0)).toEqual([])
  store.close()
})
