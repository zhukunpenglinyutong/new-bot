import { z } from 'zod'
import { ConsoleEvent } from '../../../shared/platform/consoleEvents'
import { ExposureItem } from '../../../shared/platform/exposure'
import { OrgSettings } from '../../../shared/platform/org'
import { BotCard } from '../../../shared/platform/botCard'
import { Delegation } from '../../../shared/platform/delegation'
import { ApplicationRow } from '../../server/store/users'
import { WeeklyReport } from '../../../shared/platform/report'

/** 控制台到平台 API 的通路：许可放 sessionStorage，进门的响应都过一遍 schema，失效即回登录页。 */

const KEY = 'new-bot-console-license'

export const savedLicense = () => sessionStorage.getItem(KEY)

export const saveLicense = (license: string) => sessionStorage.setItem(KEY, license)
export const forgetLicense = () => sessionStorage.removeItem(KEY)

export const Session = z.object({
  userId: z.string(),
  name: z.string(),
  role: z.enum(['admin', 'user']),
  org: z.object({ id: z.string(), name: z.string(), settings: OrgSettings }),
})
export type Session = z.infer<typeof Session>

const ApplicationRowParser = z.object({
  id: z.string(),
  orgId: z.string(),
  username: z.string(),
  bots: z.array(ExposureItem),
  sourceIp: z.string(),
  status: z.enum(['pending', 'approved', 'rejected']),
  userId: z.string().nullable(),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  createdAt: z.string(),
})

const AuditRowParser = z.object({
  seq: z.number(),
  actorName: z.string(),
  action: z.string(),
  target: z.string(),
  detail: z.unknown(),
  at: z.string(),
})

const UserRowParser = z.object({
  userId: z.string(),
  name: z.string(),
  role: z.enum(['admin', 'user']),
  status: z.enum(['active', 'disabled']),
  createdAt: z.string(),
  cards: z.array(BotCard),
})
export type UserRow = z.infer<typeof UserRowParser>

const DelegationRowParser = Delegation
export type DelegationRow = Delegation

const UsagePointParser = z.object({
  day: z.string(),
  userId: z.string(),
  userName: z.string(),
  botId: z.string().nullable(),
  model: z.string(),
  input: z.number(),
  cached: z.number(),
  output: z.number(),
  runs: z.number(),
})

const HealthParser = z.object({
  version: z.string(),
  connections: z.number(),
  pendingDelegations: z.number(),
  at: z.string(),
})

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

async function call(path: string, init?: RequestInit): Promise<unknown> {
  const license = savedLicense()
  const response = await fetch(path, {
    ...init,
    headers: {
      'content-type': 'application/json',
      'x-client-version': '1.0.0',
      ...(license ? { authorization: `Bearer ${license}` } : {}),
      ...init?.headers,
    },
  })
  if (response.status === 401) {
    const hadLicense = savedLicense() !== null
    forgetLicense()
    // 只有「登录过但失效」才刷新回登录页；没登录时的 401 交给调用方，刷新会造成死循环
    if (hadLicense) location.reload()
    throw new ApiError(401, '登录已失效')
  }
  const body = await response.json().catch(() => ({}))
  if (!response.ok)
    throw new ApiError(
      response.status,
      typeof body === 'object' && body !== null && 'message' in body
        ? String(body.message)
        : `请求失败（${response.status}）`,
    )
  return body
}

export const api = {
  get: (path: string) => call(path),
  post: (path: string, body?: unknown) =>
    call(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }),
  put: (path: string, body: unknown) => call(path, { method: 'PUT', body: JSON.stringify(body) }),
  session: async (): Promise<Session> => Session.parse(await call('/console/api/session')),
  applications: async (status?: string): Promise<ApplicationRow[]> => {
    const view = z
      .object({ applications: z.array(ApplicationRowParser) })
      .parse(await call(`/console/api/applications${status ? `?status=${status}` : ''}`))
    return view.applications
  },
  users: async () => z.object({ users: z.array(UserRowParser) }).parse(await call('/console/api/users')).users,
  audit: async (before?: number) =>
    z
      .object({ rows: z.array(AuditRowParser) })
      .parse(await call(`/console/api/audit${before ? `?before=${before}` : ''}`)).rows,
  delegations: async (status?: string) =>
    z
      .object({ delegations: z.array(DelegationRowParser) })
      .parse(await call(`/console/api/delegations${status ? `?status=${status}` : ''}`)).delegations,
  weeklyReports: async () =>
    z.object({ reports: z.array(WeeklyReport) }).parse(await call('/console/api/reports/weekly')).reports,
  usage: async (days: number) =>
    z.object({ points: z.array(UsagePointParser) }).parse(await call(`/console/api/usage?days=${days}`)).points,
  health: async (): Promise<z.infer<typeof HealthParser>> => HealthParser.parse(await call('/console/api/health')),
  org: async () =>
    z.object({ id: z.string(), name: z.string(), settings: OrgSettings }).parse(await call('/console/api/org')),
  /** 管理端 SSE：EventSource 设不了自定义头，用 fetch 流式读取。 */
  events: (onEvent: (event: z.infer<typeof ConsoleEvent>) => void) => {
    const license = savedLicense()
    const controller = new AbortController()
    void (async () => {
      let buffer = ''
      const response = await fetch('/console/api/events', {
        signal: controller.signal,
        headers: license ? { authorization: `Bearer ${license}` } : {},
      })
      if (!response.body) return
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const chunks = buffer.split('\n\n')
        buffer = chunks.pop() ?? ''
        for (const chunk of chunks) {
          const payload = chunk
            .split('\n')
            .find((line) => line.startsWith('data:'))
            ?.slice(5)
            .trim()
          // the server's 15-second heartbeat is `data: {}` and carries no event; parsed as one it throws, and the stream would stop for good at that frame
          if (!payload || payload === '{}') continue
          onEvent(ConsoleEvent.parse(JSON.parse(payload)))
        }
      }
    })().catch(() => undefined) // 流断了就算了：页面上的动作都自己拉全量
    return () => controller.abort()
  },
}
