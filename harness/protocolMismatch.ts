import { APICallError, RetryError, StreamProviderError } from 'ai'
import { z } from 'zod'
import { MODEL_PROTOCOLS, ModelProtocol, splitModelAddress } from '../shared/modelServices'

export function protocolMismatch(error: unknown): ModelProtocol | undefined {
  const call = RetryError.isInstance(error) ? error.lastError : error
  if (!APICallError.isInstance(call) && !StreamProviderError.isInstance(call)) return
  if (!isEndpointStatus(call.statusCode)) return
  const { message } = APICallError.isInstance(call) ? serviceError(call) : call
  const directive =
    /\b(?:use|switch to|only supports?|requires?|only (?:available|supported) on)\s+(?:the\s+)?|(?:仅支持|只支持|改用|请使用|必须使用)\s*/i.exec(
      message,
    )
  if (!directive || /(?:not|don't|never|can't)\s*$/i.test(message.slice(0, directive.index))) return
  const target = message
    .slice(directive.index + directive[0].length)
    .replace(/^(?:(?:OpenAI|Anthropic)\s+)?['"`]?/i, '')
  if (/\bor\b|或/i.test(target)) return
  const protocol = ModelProtocol.options.find((key) => {
    const { path, name } = MODEL_PROTOCOLS[key]
    const route = new RegExp(`^(?:/?v1)?${path}(?![\\w/-])`, 'i')
    const named = new RegExp(`^${name}\\s*(?:API|endpoint|protocol|instead|协议|接口|[.。]?$)`, 'i')
    return route.test(target) || named.test(target)
  })
  if (!APICallError.isInstance(call) || protocol !== splitModelAddress(call.url)?.protocol) return protocol
}

export const isEndpointStatus = (status: number | undefined) =>
  status !== undefined && [400, 404, 405, 422, 501].includes(status)

const ErrorDetail = z.object({
  message: z.string().optional(),
  code: z.union([z.string(), z.number()]).nullish(),
  type: z.string().optional(),
})
const ErrorBody = ErrorDetail.extend({
  error: z.union([ErrorDetail, z.string()]).optional(),
  response: z.object({ error: ErrorDetail }).optional(),
})

export function serviceError(call: APICallError) {
  let data = call.data
  if (!data && call.responseBody) {
    try {
      data = JSON.parse(call.responseBody)
    } catch {
      // A relay can also send a plain text error.
      data = { message: call.responseBody }
    }
  }
  const body = ErrorBody.safeParse(data).data
  const detail = typeof body?.error === 'string' ? { message: body.error } : (body?.error ?? body?.response?.error)
  const message = [body?.message, detail?.message].filter(Boolean).join('\n') || call.message
  return { message, code: detail?.code ?? detail?.type ?? body?.code ?? body?.type }
}
