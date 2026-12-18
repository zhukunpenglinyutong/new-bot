import { and, asc, eq, lt } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../db/db'
import { delegationConfirmation } from '../db/schema'
import { iso } from '../httputil'
import { newId } from '../../../shared/newId'
import { checked } from './checked'
import {
  DelegationConfirmation,
  type DelegationConfirmation as Confirmation,
} from '../../../shared/platform/delegation'

/** 执行中确认的存取：问答留在委派上，台账可见。 */

function toConfirmation(row: typeof delegationConfirmation.$inferSelect): Confirmation {
  return checked(
    DelegationConfirmation,
    {
      id: row.id,
      delegationId: row.delegationId,
      question: row.question,
      options: checked(z.array(z.string()), row.options, '确认选项'),
      answer: row.answer ?? undefined,
      status: row.status,
      createdAt: iso(row.createdAt),
      deadlineAt: iso(row.deadlineAt),
    },
    '执行中确认',
  )
}

export async function createConfirmation(
  db: Db,
  fields: { delegationId: string; question: string; options: string[]; deadlineAt: Date },
) {
  const [row] = await db
    .insert(delegationConfirmation)
    .values({ id: newId('c'), status: 'waiting', ...fields })
    .returning()
  return toConfirmation(row)
}

export async function confirmationById(db: Db, id: string) {
  const [row] = await db.select().from(delegationConfirmation).where(eq(delegationConfirmation.id, id))
  return row ? toConfirmation(row) : undefined
}

export async function confirmationsOf(db: Db, delegationId: string) {
  const rows = await db
    .select()
    .from(delegationConfirmation)
    .where(eq(delegationConfirmation.delegationId, delegationId))
    .orderBy(asc(delegationConfirmation.createdAt))
  return rows.map(toConfirmation)
}

export async function answerConfirmation(db: Db, id: string, answer: string) {
  const [row] = await db
    .update(delegationConfirmation)
    .set({ answer, status: 'answered', answeredAt: new Date() })
    .where(and(eq(delegationConfirmation.id, id), eq(delegationConfirmation.status, 'waiting')))
    .returning()
  return row ? toConfirmation(row) : undefined
}

/** 到点没人答的确认置 expired：台账与卡片据此显示「已超时」。 */
export async function expireConfirmations(db: Db) {
  await db
    .update(delegationConfirmation)
    .set({ status: 'expired' })
    .where(and(eq(delegationConfirmation.status, 'waiting'), lt(delegationConfirmation.deadlineAt, new Date())))
}
