import { and, desc, eq, lte } from 'drizzle-orm'
import type { Db } from '../db/db'
import { auditLog } from '../db/schema'
import { iso } from '../httputil'

/** 审计台账：append-only，全链路。actor 是页面或管理 bot 背后的同一个用户——两者不可区分是设计要求。 */

interface AuditInput {
  orgId: string
  actorUserId?: string | null
  actorName?: string
  action: string
  target?: string
  detail?: unknown
}

export function recordAudit(db: Db, input: AuditInput) {
  return db.insert(auditLog).values({
    orgId: input.orgId,
    actorUserId: input.actorUserId ?? null,
    actorName: input.actorName ?? '',
    action: input.action,
    target: input.target ?? '',
    detail: input.detail ?? null,
  })
}

export function auditUntil(db: Db, orgId: string, beforeSeq: number, limit: number) {
  return db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.orgId, orgId), lte(auditLog.seq, beforeSeq)))
    .orderBy(desc(auditLog.seq))
    .limit(limit)
}

interface AuditRow {
  seq: number
  actorName: string
  action: string
  target: string
  detail: unknown
  at: string
}

export const toAuditRow = (row: typeof auditLog.$inferSelect): AuditRow => ({
  seq: row.seq,
  actorName: row.actorName,
  action: row.action,
  target: row.target,
  detail: row.detail,
  at: iso(row.at),
})
