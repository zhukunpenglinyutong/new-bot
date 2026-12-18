import type { HeadersInit } from 'undici-types'
import { z } from 'zod'
import { Delegation, DelegationConfirmation } from '../shared/platform/delegation'
import { DirectoryView } from '../shared/platform/directory'
import { PlatformEvent } from '../shared/platform/events'
import { MeView } from '../shared/platform/org'
import {
  CardInput,
  DelegationConfirmationInput,
  DelegationInput,
  DelegationResultInput,
  DelegationStatusInput,
  FlowInstallInput,
  FlowVersionInput,
  SharedFlowInput,
} from '../shared/platform/requests'
import { SharedFlow, SharedFlowDetail } from '../shared/platform/sharedFlow'
import { BoardViewSchema, type BoardView } from '../shared/platform/view'
import { strings } from '../shared/strings'
import { newId } from '../shared/newId'
import type { PlatformSaved } from './platformStore'

/** 平台 REST 客户端：许可头、版本头、幂等键、JSON/multipart。426 与 401 由调用方翻译成可读状态。 */

/** 网络响应进门先过 schema：失败与上传响应的字段都从这里认。 */
const ErrorBody = z.object({ message: z.string().optional() })
const FileUploaded = z.object({ fileId: z.string().optional(), message: z.string().optional() })

export class PlatformHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

interface ClientOptions {
  serverUrl: () => string
  saved: () => PlatformSaved | null
  clientVersion: string
}

/** fetch 的 headersInit 不一定是 Record：转成键值对再合并。 */
const extraHeadersOf = (init: HeadersInit | undefined): Record<string, string> => {
  if (!init) return {}
  const entries = init instanceof Headers ? [...init.entries()] : Array.isArray(init) ? init : Object.entries(init)
  return Object.fromEntries(entries.filter((entry): entry is [string, string] => entry[1] !== undefined))
}
export function createClient(options: ClientOptions) {
  const headers = (extra: Record<string, string> = {}) => ({
    'content-type': 'application/json',
    'x-client-version': options.clientVersion,
    ...(bearerOf() ? { authorization: `Bearer ${bearerOf()}` } : {}),
    ...extra,
  })
  /** 无请求体的GET与 multipart：content-type 让 fetch 自己定（multipart 的 boundary 不能被抢写）。 */
  const headersNoBody = (extra: Record<string, string> = {}) => ({
    'x-client-version': options.clientVersion,
    ...(bearerOf() ? { authorization: `Bearer ${bearerOf()}` } : {}),
    ...extra,
  })

  /** 许可只在 TLS 下走 headers；还没准入时为空。 */
  const bearerOf = () => options.saved()?.license ?? ''

  async function request(path: string, init: RequestInit & { idempotencyKey?: string } = {}): Promise<unknown> {
    const { idempotencyKey, ...rest } = init
    const response = await fetch(`${options.serverUrl()}${path}`, {
      ...rest,
      headers: headers({
        ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
        ...extraHeadersOf(rest.headers),
      }),
    })
    // 成功响应原样交给调用方的 schema；只有错误响应才用 ErrorBody 取 message（zod 默认会剥掉未知键）。
    const body = await response.json().catch(() => ({}))
    if (response.status === 426) {
      const error = ErrorBody.parse(body)
      throw new PlatformHttpError(426, error.message ?? strings().platform.errors.versionTooLow)
    }
    if (!response.ok) {
      const error = ErrorBody.parse(body)
      throw new PlatformHttpError(
        response.status,
        error.message ?? strings().platform.errors.requestFailed(response.status),
      )
    }
    return body
  }

  return {
    raw: request,
    /** 落库的写操作带幂等键（at-least-once 客户端安全重试）。 */
    post: (path: string, body: unknown, key = newId('idem')) =>
      request(path, { method: 'POST', body: JSON.stringify(body), idempotencyKey: key }),
    put: (path: string, body: unknown) => request(path, { method: 'PUT', body: JSON.stringify(body) }),
    delete: (path: string) => request(path, { method: 'DELETE' }),
    get: (path: string) => request(path),

    async upload(name: string, data: Uint8Array): Promise<{ fileId: string }> {
      const form = new FormData()
      form.append('file', new Blob([data], { type: 'application/octet-stream' }), name)
      const response = await fetch(`${options.serverUrl()}/v1/files`, {
        method: 'POST',
        headers: headersNoBody(), // multipart 的 content-type（含 boundary）必须由 fetch 自己设
        body: form,
      })
      const body = FileUploaded.parse(await response.json().catch(() => ({})))
      if (!response.ok)
        throw new PlatformHttpError(
          response.status,
          body.message ?? strings().platform.errors.requestFailed(response.status),
        )
      if (!body.fileId) throw new PlatformHttpError(response.status, strings().platform.errors.uploadNoFileId)
      return { fileId: body.fileId }
    },

    async download(fileId: string): Promise<Uint8Array> {
      const response = await fetch(`${options.serverUrl()}/v1/files/${encodeURIComponent(fileId)}`, {
        headers: headers(),
      })
      if (!response.ok)
        throw new PlatformHttpError(response.status, strings().platform.errors.downloadFailed(response.status))
      return new Uint8Array(await response.arrayBuffer())
    },

    /** SSE：响应体自己读；断线由 platformLink 的循环负责。 */
    async openEvents(
      cursor: number,
      onEvent: (envelope: { id?: number; event: PlatformEvent }) => void,
      signal: AbortSignal,
      onOpen?: () => void,
    ) {
      const response = await fetch(`${options.serverUrl()}/v1/events?after=${cursor}`, { headers: headers(), signal })
      if (!response.ok || !response.body) {
        const body = ErrorBody.parse(await response.json().catch(() => ({})))
        throw new PlatformHttpError(response.status, body.message ?? strings().platform.errors.eventsFailed)
      }
      onOpen?.()
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) return
        buffer += decoder.decode(value, { stream: true })
        const chunks = buffer.split('\n\n')
        buffer = chunks.pop() ?? ''
        for (const chunk of chunks) {
          const data = chunk.split('\n').filter((line) => line.startsWith('id:') || line.startsWith('data:'))
          const id =
            Number(
              data
                .find((line) => line.startsWith('id:'))
                ?.slice(3)
                .trim() ?? 0,
            ) || undefined
          const payload = data
            .find((line) => line.startsWith('data:'))
            ?.slice(5)
            .trim()
          if (!payload || payload === '{}') continue
          try {
            onEvent({ id, event: PlatformEvent.parse(JSON.parse(payload)) })
          } catch {
            // 一条坏事件跳过即可：下一条好事件的 id 会把 cursor 推过它，重连不会在原地打转
          }
        }
      }
    },

    apply: (input: { platformUsername: string; deviceCode: string; bots: unknown[] }): Promise<unknown> =>
      request('/v1/apply', { method: 'POST', body: JSON.stringify(input) }),
    poll: (applicationId: string, deviceCode: string) =>
      request(`/v1/apply/${encodeURIComponent(applicationId)}`, {
        headers: { 'x-device-code': deviceCode, 'content-type': 'application/json' },
      }),
    me: async () => MeView.parse(await request('/v1/me')),
    directory: async (query = '') => DirectoryView.parse(await request(`/v1/directory${query}`)),
    board: async (): Promise<BoardView> => BoardViewSchema.parse(await request('/v1/delegations')),

    // 响应一律先 await 再 parse：zod 4 的 parseAsync 不会等 Promise，会把 Promise 对象本身当输入去校验
    // （conventions.test.ts 会拦 parseAsync(调用()) 这种写法）
    sendDelegation: async (input: z.infer<typeof DelegationInput>) =>
      Delegation.parse(await request('/v1/delegations', { method: 'POST', body: JSON.stringify(input) })),
    status: (delegationId: string, input: z.infer<typeof DelegationStatusInput>) =>
      request(`/v1/delegations/${encodeURIComponent(delegationId)}/status`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    result: (delegationId: string, input: z.infer<typeof DelegationResultInput>) =>
      request(`/v1/delegations/${encodeURIComponent(delegationId)}/result`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    cancel: async (delegationId: string) =>
      Delegation.parse(
        await request(`/v1/delegations/${encodeURIComponent(delegationId)}/cancel`, { method: 'POST', body: '{}' }),
      ),
    approve: async (delegationId: string) =>
      Delegation.parse(
        await request(`/v1/delegations/${encodeURIComponent(delegationId)}/approve`, { method: 'POST', body: '{}' }),
      ),
    rework: async (delegationId: string, note: string) =>
      Delegation.parse(
        await request(`/v1/delegations/${encodeURIComponent(delegationId)}/rework`, {
          method: 'POST',
          body: JSON.stringify({ note }),
        }),
      ),
    close: async (delegationId: string) =>
      Delegation.parse(
        await request(`/v1/delegations/${encodeURIComponent(delegationId)}/close`, { method: 'POST', body: '{}' }),
      ),
    relay: async (delegationId: string, toUserId: string, toBotId: string | null) =>
      Delegation.parse(
        await request(`/v1/delegations/${encodeURIComponent(delegationId)}/relay`, {
          method: 'POST',
          body: JSON.stringify({ toUserId, ...(toBotId ? { toBotId } : {}) }),
        }),
      ),
    askConfirmation: async (delegationId: string, input: z.infer<typeof DelegationConfirmationInput>) =>
      DelegationConfirmation.parse(
        await request(`/v1/delegations/${encodeURIComponent(delegationId)}/confirmations`, {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      ),
    answerConfirmation: async (delegationId: string, confirmationId: string, answer: string) =>
      DelegationConfirmation.parse(
        await request(
          `/v1/delegations/${encodeURIComponent(delegationId)}/confirmations/${encodeURIComponent(confirmationId)}/answer`,
          { method: 'POST', body: JSON.stringify({ answer }) },
        ),
      ),
    remind: (delegationId: string) =>
      request(`/v1/delegations/${encodeURIComponent(delegationId)}/remind`, { method: 'POST', body: '{}' }),
    putCard: async (localBotId: string, input: z.infer<typeof CardInput>) =>
      MeView.parse(
        await request(`/v1/bots/${encodeURIComponent(localBotId)}/card`, {
          method: 'PUT',
          body: JSON.stringify(input),
        }),
      ),
    deleteCard: async (localBotId: string) =>
      MeView.parse(await request(`/v1/bots/${encodeURIComponent(localBotId)}/card`, { method: 'DELETE' })),
    flows: async (query: string) => z.object({ flows: z.array(SharedFlow) }).parse(await request(`/v1/flows${query}`)),
    flowDetail: async (id: string) => SharedFlowDetail.parse(await request(`/v1/flows/${encodeURIComponent(id)}`)),
    publishFlow: async (input: z.infer<typeof SharedFlowInput>) =>
      SharedFlowDetail.parse(await request('/v1/flows', { method: 'POST', body: JSON.stringify(input) })),
    flowVersion: async (id: string, input: z.infer<typeof FlowVersionInput>) =>
      SharedFlowDetail.parse(
        await request(`/v1/flows/${encodeURIComponent(id)}/versions`, { method: 'POST', body: JSON.stringify(input) }),
      ),
    installFlow: async (id: string, input: z.infer<typeof FlowInstallInput>) =>
      SharedFlowDetail.parse(
        await request(`/v1/flows/${encodeURIComponent(id)}/installations`, {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      ),
    uninstallFlow: async (id: string, localBotId: string) =>
      SharedFlowDetail.parse(
        await request(
          `/v1/flows/${encodeURIComponent(id)}/installations?localBotId=${encodeURIComponent(localBotId)}`,
          {
            method: 'DELETE',
          },
        ),
      ),
    usage: (rows: unknown) => request('/v1/usage', { method: 'POST', body: JSON.stringify({ rows }) }),
    adminGet: (path: string) => request(path),
    adminPost: (path: string, body: Record<string, unknown>) =>
      request(path, { method: 'POST', body: JSON.stringify(body) }),
  }
}

export type PlatformClient = ReturnType<typeof createClient>
