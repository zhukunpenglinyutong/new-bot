import type { Context } from 'hono'
import { z } from 'zod'
import type { Db } from './db/db'
import { idempotency } from './db/schema'
import { eq } from 'drizzle-orm'

/** HTTP 层的小工具：错误、限速、幂等、时间格式。 */

/** 带 status 的错误：message 是用户看得懂的原因，一路抛到边界统一转 JSON。 */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

/** UTC ISO 8601 带毫秒（协议约定）。 */
export const iso = (at: Date = new Date()) => at.toISOString()

export const jsonError = (error: unknown) => {
  const status = error instanceof HttpError ? error.status : 500
  // 500 的内部细节（驱动报错、约束名）不给出门：给一句可读的，真实原因留服务端日志
  const message =
    status === 500
      ? '服务内部错误，请重试；持续失败请联系管理员看服务日志'
      : error instanceof Error
        ? error.message
        : String(error)
  if (status === 500 && error instanceof Error) console.error('platform 500:', error.stack ?? error.message)
  return { status, message }
}

/** 进门的 JSON 都当不可信输入：解析失败时第一个 issue 就是给用户看的原因。 */
export async function parseBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> {
  let raw: unknown
  try {
    raw = await c.req.json()
  } catch {
    throw new HttpError(400, '请求体不是合法 JSON')
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? '参数不合法')
  return parsed.data
}

/** 来源 IP：只信最靠外的那一跳（Caddy 追加的最后一个），前面的都是客户端可伪造的。 */
export const clientIp = (c: Context) => {
  const forwarded =
    c.req
      .header('x-forwarded-for')
      ?.split(',')
      .map((hop) => hop.trim())
      .filter(Boolean) ?? []
  return forwarded.at(-1) ?? c.req.header('x-real-ip') ?? 'local'
}

/** 查询参数里的非负整数：NaN/负数/小数一律 400，而不是漏进 SQL 变成 500。 */
export const intParam = (raw: string | undefined, fallback: number): number => {
  if (raw === undefined || raw === '') return fallback
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < 0) throw new HttpError(400, `参数不合法：${raw}`)
  return value
}

/** 固定窗口限速（内存）：准入端点按 IP，业务端点按用户。单实例足够，多实例再换存储。 */
export function rateLimit(windowMs: number, max: number, name: string) {
  const hits = new Map<string, { count: number; resetAt: number }>()
  return (key: string) => {
    const now = Date.now()
    if (hits.size > 10_000) for (const [stale, slot] of hits) if (slot.resetAt < now) hits.delete(stale) // 窗口过了的键清掉，映射不无限长
    const slot = hits.get(key)
    if (!slot || slot.resetAt < now) {
      hits.set(key, { count: 1, resetAt: now + windowMs })
      return
    }
    slot.count += 1
    if (slot.count > max) throw new HttpError(429, `${name}太频繁，稍后再试`)
  }
}

/**
 * 写操作的幂等：同一个 Idempotency-Key 在 24 小时内返回第一次的响应。没有 key 就直接执行。
 * 先占坑再执行：占位行的 body 是空的，表示「第一次还在跑」而不是可重放的结果；
 * 第一次失败就撤掉占位，同 key 的重试才不会被钉死在一个空占位行上。
 */
export async function withIdempotency(
  db: Db,
  userId: string,
  key: string | undefined,
  run: () => Promise<unknown>,
): Promise<{ replayed: boolean; result: unknown }> {
  if (!key) return { replayed: false, result: await run() }
  for (let waited = 0; ; waited += 500) {
    const [existing] = await db.select().from(idempotency).where(eq(idempotency.key, key))
    if (existing) {
      if (existing.userId !== userId) throw new HttpError(409, '幂等键已被其他用户使用')
      if (existing.body) return { replayed: true, result: JSON.parse(existing.body) }
      if (waited >= 30_000) throw new HttpError(409, '同名请求还在处理中，稍后重试')
      await new Promise((resolve) => setTimeout(resolve, 500))
      continue
    }
    const [claimed] = await db
      .insert(idempotency)
      .values({ key, userId, status: 202, body: '' })
      .onConflictDoNothing()
      .returning()
    if (!claimed) continue // 别人刚好占坑：下一圈读它
    let result: unknown
    try {
      result = await run()
    } catch (error) {
      await db.delete(idempotency).where(eq(idempotency.key, key))
      throw error
    }
    await db
      .update(idempotency)
      .set({ status: 200, body: JSON.stringify(result ?? null) })
      .where(eq(idempotency.key, key))
    return { replayed: false, result }
  }
}

/** 比较点分版本号：a 比 b 新（或相等）返回 true。'1.2' 视作 '1.2.0'。 */
export function isVersionAtLeast(actual: string, minimum: string): boolean {
  if (!minimum) return true
  const parts = (value: string) => value.split('.').map((part) => Number.parseInt(part, 10) || 0)
  const [a, b] = [parts(actual), parts(minimum)]
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0)
    if (diff !== 0) return diff > 0
  }
  return true
}
