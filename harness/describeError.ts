import { AISDKError, APICallError, RetryError, StreamProviderError } from 'ai'
import { MODEL_PROTOCOLS } from '../shared/modelServices'
import { strings } from '../shared/strings'
import { isEndpointStatus, protocolMismatch } from './protocolMismatch'

export class NoKeyError extends Error {
  constructor() {
    super(strings().harness.modelErrors.noKey)
  }
}

/** A failed turn or task as the user should read it; `no-key` sends them to the settings. */
export function describeError(error: unknown): { message: string; code?: 'no-key' } {
  if (error instanceof NoKeyError) return { message: error.message, code: 'no-key' }
  const call = RetryError.isInstance(error) ? error.lastError : error
  const { modelErrors, modelList } = strings().harness
  if (APICallError.isInstance(call) || StreamProviderError.isInstance(call)) {
    const status = call.statusCode
    if (status === undefined || (status >= 200 && status < 300))
      return {
        message: isUnreachable(call) ? modelErrors.unreachable(new URL(call.url).host) : modelErrors.invalidResponse,
      }
    if (status === 401) return { message: modelErrors.invalidKey, code: 'no-key' }
    if (status === 402) return { message: modelErrors.noBalance }
    if (status === 403) return { message: modelList.noAccess }
    if (status === 429) return { message: modelList.tooManyRequests }
    const suggestion = protocolMismatch(call)
    if (suggestion) return { message: modelErrors.protocolMismatch(MODEL_PROTOCOLS[suggestion].name) }
    if (isEndpointStatus(status)) return { message: modelErrors.checkEndpoint(status) }
    return { message: modelList.httpError(status) }
  }
  if (AISDKError.isInstance(error)) return { message: modelErrors.invalidResponse }
  return { message: error instanceof Error ? error.message : modelErrors.unknown }
}

/** A call that got no answer at all: the server is down, refused the connection or the network is out. */
export function isUnreachable(error: unknown): error is APICallError {
  return (
    APICallError.isInstance(error) &&
    error.statusCode === undefined &&
    error.responseHeaders === undefined &&
    error.responseBody === undefined &&
    error.data === undefined
  )
}
