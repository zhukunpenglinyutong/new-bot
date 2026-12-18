import { and, eq, gt, lt } from 'drizzle-orm'
import type { Db } from '../db/db'
import { event } from '../db/schema'
import { PlatformEvent } from '../../../shared/platform/events'
import { checked } from './checked'

/** 事件信箱：先落表（每用户一行，cursor 单调递增），SSE 只是推送通道；离线积压、重连按 cursor 补拉。 */

export async function pushToUser(db: Db, userId: string, event_: PlatformEvent) {
  const [row] = await db
    .insert(event)
    .values({ userId, kind: event_.kind, payload: event_ })
    .returning({ cursor: event.cursor })
  return row.cursor
}

/** 广播给一个 org 的每一个人。userIds 由调用方取好（避免 store 层再依赖 user 表）。 */
export async function pushToUsers(db: Db, userIds: string[], event_: PlatformEvent) {
  if (!userIds.length) return []
  const rows = await db
    .insert(event)
    .values(userIds.map((userId) => ({ userId, kind: event_.kind, payload: event_ })))
    .returning({ userId: event.userId, cursor: event.cursor })
  return rows
}

export async function eventsAfter(db: Db, userId: string, after: number, limit = 500) {
  const rows = await db
    .select()
    .from(event)
    .where(and(eq(event.userId, userId), gt(event.cursor, after)))
    .orderBy(event.cursor)
    .limit(limit)
  return rows.map((row) => ({ id: row.cursor, event: checked(PlatformEvent, row.payload, '事件') }))
}

export async function deleteEventsOlderThan(db: Db, keepMs: number) {
  const cutoff = new Date(Date.now() - keepMs)
  await db.delete(event).where(lt(event.createdAt, cutoff))
}
