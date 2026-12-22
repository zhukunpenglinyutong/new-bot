import { createAnthropic } from '@ai-sdk/anthropic'
import { createDeepSeek } from '@ai-sdk/deepseek'
import { createOpenAI } from '@ai-sdk/openai'
import { openaiModelCatalog } from '@ai-sdk/openai/internal'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { APICallError, StreamProviderError, defaultSettingsMiddleware, streamText, wrapLanguageModel } from 'ai'
import { describeError } from '../harness/describeError'
import { protocolMismatch } from '../harness/protocolMismatch'
import type { ModelObject } from '../harness/runModel'
import { sessionHeaders } from '../harness/sessionHeaders'
import { newId } from '../shared/newId'
import type { AccountInput, ModelProtocol } from '../shared/modelServices'
import { strings } from '../shared/strings'

type Endpoint = Pick<AccountInput, 'service' | 'baseURL' | 'apiKey' | 'protocol'>

export function accountModel({ service, baseURL, apiKey, protocol = 'chat' }: Endpoint, model: string): ModelObject {
  // Both native providers read environment credentials if apiKey is undefined.
  const request: typeof fetch = (url, init) => {
    const headers = new Headers(init?.headers)
    if (!apiKey) {
      headers.delete('Authorization')
      headers.delete('x-api-key')
    }
    // With redirect: 'error', fetch hides the 3xx status and the SDK reports an unreachable model.
    return fetch(url, { ...init, headers, redirect: 'manual' })
  }
  const config = { apiKey, baseURL, fetch: request }
  switch (protocol) {
    case 'responses': {
      // The SDK only requests encrypted reasoning for bare model IDs when store is false.
      const isReasoningAlias =
        service === 'custom' &&
        model.startsWith('openai/') &&
        openaiModelCatalog[model.slice('openai/'.length)]?.capabilities?.language?.reasoning?.support === true
      const openai = { store: false, ...(isReasoningAlias && { include: ['reasoning.encrypted_content'] }) }
      return wrapLanguageModel({
        model: createOpenAI(config).responses(model),
        middleware: defaultSettingsMiddleware({ settings: { providerOptions: { openai } } }),
      })
    }
    case 'messages':
      return createAnthropic(config).messages(model)
    case 'chat':
      // DeepSeek's provider adds reasoning_content to every past reply.
      if (service === 'deepseek') return createDeepSeek(config)(model)
      return createOpenAICompatible({ ...config, name: service, includeUsage: true })(model)
    default:
      return protocol satisfies never
  }
}

export async function testModel(endpoint: Endpoint, model: string): Promise<ModelProtocol | null> {
  const words = strings().main.accounts
  const signal = AbortSignal.timeout(30000)
  let replied = false
  try {
    const result = streamText({
      model: accountModel(endpoint, model),
      prompt: words.testPrompt,
      headers: sessionHeaders(newId('test-')),
      maxRetries: 0,
      abortSignal: signal,
      onError: () => {},
    })
    for await (const part of result.fullStream) {
      if (part.type === 'error') throw part.error
      if (part.type === 'text-delta' && part.text.trim()) replied = true
      if (part.type === 'finish' && part.finishReason === 'stop' && replied) return null
    }
  } catch (error) {
    const suggestion = protocolMismatch(error)
    if (endpoint.service === 'custom' && suggestion && suggestion !== (endpoint.protocol ?? 'chat')) return suggestion
    if (APICallError.isInstance(error) || StreamProviderError.isInstance(error))
      throw new Error(describeError(error).message)
  }
  throw new Error(signal.aborted ? words.timeout : words.noReply)
}
