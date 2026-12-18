import { and, asc, desc, eq, gte, inArray, isNull, lt } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../db/db'
import { delegation, delegationAttachment, delegationDelivery } from '../db/schema'
import { HttpError, iso } from '../httputil'
import { newId } from '../../../shared/newId'
import { checked } from './checked'
import {
  canTransitionDelegation,
  DelegationAttachment,
  DelegationConfirmation,
  DelegationDelivery,
  isDelegationFinal,
  isProgressPatch,
  type Delegation,
  DelegationStatus,
} from '../../../shared/platform/delegation'
import { confirmationsOf } from './confirmations'

/** 委派状态机：终态不可变、非法迁移拒绝，都守在这里。同状态只放行进度文案。 */

export type DelegationRow = typeof delegation.$inferSelect

const isoOrNull = (value: Date | null) => (value ? iso(value) : undefined)

const relayFromShape = z.object({ userId: z.string(), userName: z.string() })
const deliveryVerdict = z.enum(['awaiting', 'approved', 'reworked', 'closed'])

function toDelegation(
  row: DelegationRow,
  attachments: DelegationAttachment[],
  resultAttachments: DelegationAttachment[],
  deliveries: DelegationDelivery[],
  confirmations: DelegationConfirmation[],
): Delegation {
  const status = checked(DelegationStatus, row.status, '委派状态')
  const relayFrom = row.relayFrom ? checked(relayFromShape, row.relayFrom, '委派转派来源') : undefined
  return {
    id: row.id,
    orgId: row.orgId,
    fromUserId: row.fromUserId,
    fromUserName: row.fromUserName,
    fromBotName: row.fromBotName ?? undefined,
    toUserId: row.toUserId,
    toBotId: row.toBotId ?? undefined,
    executorBotId: row.executorBotId ?? undefined,
    executorBotName: row.executorBotName ?? undefined,
    title: row.title,
    instruction: row.instruction,
    attachments: attachments.map((file) => checked(DelegationAttachment, file, '委派附件')),
    resultAttachments: resultAttachments.length ? resultAttachments : undefined,
    deadlineAt: isoOrNull(row.deadlineAt),
    status,
    statusText: row.statusText ?? undefined,
    resultText: row.resultText ?? undefined,
    rejectReason: row.rejectReason ?? undefined,
    failureReason: row.failureReason ?? undefined,
    createdAt: iso(row.createdAt),
    dispatchedAt: isoOrNull(row.dispatchedAt),
    acceptedAt: isoOrNull(row.acceptedAt),
    completedAt: isoOrNull(row.completedAt),
    reworkCount: row.reworkCount > 0 ? row.reworkCount : undefined,
    ...(relayFrom ? { relayFrom } : {}),
    deliveries: deliveries.length ? deliveries : undefined,
    confirmations: confirmations.length ? confirmations : undefined,
  }
}

export async function delegationById(db: Db, id: string) {
  const [row] = await db.select().from(delegation).where(eq(delegation.id, id))
  return row
}

async function attachmentsOf(db: Db, delegationId: string, direction: 'request' | 'result') {
  const rows = await db
    .select()
    .from(delegationAttachment)
    .where(and(eq(delegationAttachment.delegationId, delegationId), eq(delegationAttachment.direction, direction)))
  return rows.map(({ fileId, name, size, type }) => ({ fileId, name, size, type }))
}

/** 交付时间线，第一轮在前；裁决留在每一轮上。 */
async function deliveriesOf(db: Db, delegationId: string): Promise<DelegationDelivery[]> {
  const rows = await db
    .select()
    .from(delegationDelivery)
    .where(eq(delegationDelivery.delegationId, delegationId))
    .orderBy(asc(delegationDelivery.round))
  return rows.map((row) => ({
    round: row.round,
    resultText: row.resultText,
    attachments: checked(z.array(DelegationAttachment), row.attachments, '交付附件'),
    verdict: checked(deliveryVerdict, row.verdict, '交付裁决'),
    reworkNote: row.reworkNote ?? undefined,
    at: iso(row.at),
  }))
}

export async function fullDelegation(db: Db, row: DelegationRow): Promise<Delegation> {
  const [attachments, resultAttachments, deliveries, confirmations] = await Promise.all([
    attachmentsOf(db, row.id, 'request'),
    attachmentsOf(db, row.id, 'result'),
    deliveriesOf(db, row.id),
    confirmationsOf(db, row.id),
  ])
  return toDelegation(row, attachments, resultAttachments, deliveries, confirmations)
}

export async function createDelegation(db: Db, fields: typeof delegation.$inferInsert) {
  const [row] = await db
    .insert(delegation)
    .values({ dispatchedAt: new Date(), ...fields })
    .returning()
  return row
}

export async function addAttachment(
  db: Db,
  fields: {
    delegationId: string
    fileId: string
    name: string
    size: number
    type: string
    direction: 'request' | 'result'
  },
) {
  await db.insert(delegationAttachment).values(fields)
}

/** 一轮交付：追加一条 awaiting 的交付；completedAt 从此记这一轮的时间，验收窗口按它算。 */
export async function addDelivery(
  db: Db,
  fields: { delegationId: string; round: number; resultText: string; attachments: DelegationAttachment[] },
) {
  await db.insert(delegationDelivery).values({ id: newId('dl'), verdict: 'awaiting', at: new Date(), ...fields })
}

/** at-least-once 的重试会重交同一轮：先删后插保持一轮一条。 */
export async function deleteDeliveryRoundsFrom(db: Db, delegationId: string, round: number) {
  await db
    .delete(delegationDelivery)
    .where(and(eq(delegationDelivery.delegationId, delegationId), gte(delegationDelivery.round, round)))
}

/** 裁决写回那一轮：approve / rework / close。 */
export async function verdictDelivery(
  db: Db,
  delegationId: string,
  round: number,
  verdict: 'approved' | 'reworked' | 'closed',
  reworkNote?: string,
) {
  await db
    .update(delegationDelivery)
    .set({ verdict, reworkNote: reworkNote ?? null })
    .where(and(eq(delegationDelivery.delegationId, delegationId), eq(delegationDelivery.round, round)))
}

export async function deliveryRoundOf(db: Db, delegationId: string) {
  const [row] = await db
    .select({ round: delegationDelivery.round })
    .from(delegationDelivery)
    .where(eq(delegationDelivery.delegationId, delegationId))
    .orderBy(desc(delegationDelivery.round))
  return row?.round
}

/**
 * The one way a status changes: the transition table guards it, a final status accepts nothing. Returns the row in its
 * next state, or undefined when nothing changed (the same terminal status again is a no-op, not an error).
 * A running → running report is a progress line: only the status text and the executor may be rewritten, anything
 * else — a conclusion, a reason — is refused. The UPDATE carries `WHERE status = from`: two concurrent transitions (a
 * completion racing the expiry job) both pass the table check above, and only the one whose snapshot is still true gets
 * to write — the loser gets a 409.
 */
export async function changeStatus(
  db: Db,
  id: string,
  to: DelegationStatus,
  patch: Partial<typeof delegation.$inferInsert> = {},
): Promise<DelegationRow | undefined> {
  const row = await delegationById(db, id)
  if (!row) throw new HttpError(404, '查无此委派')
  const from = checked(DelegationStatus, row.status, '委派状态')
  // a retried final report, or a replayed delivery for a round already in: keep the first truth
  if (from === to && (isDelegationFinal(from) || from === 'completed')) return undefined
  if (from === to) {
    if (from !== 'running' || !isProgressPatch(patch))
      throw new HttpError(409, `委派已是 ${from} 状态，不能再变成 ${to}`)
    const next = await db
      .update(delegation)
      .set({
        ...(patch.statusText !== undefined ? { statusText: patch.statusText } : {}),
        ...(patch.executorBotId !== undefined ? { executorBotId: patch.executorBotId } : {}),
        ...(patch.executorBotName !== undefined ? { executorBotName: patch.executorBotName } : {}),
      })
      .where(and(eq(delegation.id, id), eq(delegation.status, from)))
      .returning()
    if (!next[0]) throw new HttpError(409, '委派状态刚被并发改成别的结果，刷新后重试')
    return next[0]
  }
  if (!canTransitionDelegation(from, to)) throw new HttpError(409, `委派已是 ${from} 状态，不能再变成 ${to}`)
  const stamps: Partial<typeof delegation.$inferInsert> =
    to === 'accepted'
      ? { acceptedAt: new Date() }
      : to === 'completed' || isDelegationFinal(to)
        ? { completedAt: new Date() } // completed: this round's delivery time, the acceptance window runs from it
        : {}
  const [next] = await db
    .update(delegation)
    .set({ ...patch, ...stamps, status: to })
    .where(and(eq(delegation.id, id), eq(delegation.status, from)))
    .returning()
  if (!next) throw new HttpError(409, `委派状态刚被改成别的结果（${from} → ${to} 没有写进去），刷新后重试`)
  return next
}

export async function setExecutor(db: Db, id: string, executorBotId: string, executorBotName: string) {
  const [row] = await db
    .update(delegation)
    .set({ executorBotId, executorBotName })
    .where(eq(delegation.id, id))
    .returning()
  return row
}

/**
 * 转派：改投另一个人，回到 pending。不是状态机的一条边，是一次重新派发：
 * 换目标、记来源、刷新派发时间、清掉执行者；WHERE 守住「只在 pending / accepted 时可转」，转过或已终局的一单不再命中。
 */
export async function relayDelegationTo(
  db: Db,
  id: string,
  fields: { toUserId: string; toBotId: string | null; relayFrom: { userId: string; userName: string } },
) {
  const [next] = await db
    .update(delegation)
    .set({
      status: 'pending',
      toUserId: fields.toUserId,
      toBotId: fields.toBotId,
      relayFrom: fields.relayFrom,
      dispatchedAt: new Date(),
      acceptedAt: null,
      statusText: null,
      executorBotId: null,
      executorBotName: null,
    })
    .where(
      and(eq(delegation.id, id), inArray(delegation.status, ['pending', 'accepted']), isNull(delegation.relayFrom)),
    )
    .returning()
  return next
}

export async function setDeadlineReminded(db: Db, id: string) {
  await db.update(delegation).set({ deadlineRemindedAt: new Date() }).where(eq(delegation.id, id))
}

/** 一个信箱的列表：sent 是我发出的，received 是发给我的；status 筛选可选。 */
export async function delegationsOf(
  db: Db,
  orgId: string,
  userId: string,
  box: 'sent' | 'received',
  status?: DelegationStatus,
) {
  const byBox = box === 'sent' ? eq(delegation.fromUserId, userId) : eq(delegation.toUserId, userId)
  const rows = await db
    .select()
    .from(delegation)
    .where(
      status
        ? and(eq(delegation.orgId, orgId), byBox, eq(delegation.status, status))
        : and(eq(delegation.orgId, orgId), byBox),
    )
    .orderBy(desc(delegation.createdAt))
  return rows
}

async function openDelegationsTo(db: Db, userId: string) {
  return db
    .select()
    .from(delegation)
    .where(and(eq(delegation.toUserId, userId), inArray(delegation.status, ['pending', 'accepted', 'running'])))
}

/** 送达超时：本轮派发后 expiryHours 小时仍未受理的 pending，定时任务把它们置 expired。 */
export async function stalePending(db: Db, orgId: string, expiryHours: number) {
  const before = new Date(Date.now() - expiryHours * 3_600_000)
  return db
    .select()
    .from(delegation)
    .where(and(eq(delegation.orgId, orgId), eq(delegation.status, 'pending'), lt(delegation.dispatchedAt, before)))
}

/** 验收到期：交付后 acceptanceDays 天没有任何裁决的，定时任务把它们置 closed。 */
export async function overdueAcceptances(db: Db, orgId: string, acceptanceDays: number) {
  const before = new Date(Date.now() - acceptanceDays * 24 * 3_600_000)
  return db
    .select()
    .from(delegation)
    .where(and(eq(delegation.orgId, orgId), eq(delegation.status, 'completed'), lt(delegation.completedAt, before)))
}

/** 到了截止时间还没完成的：提醒接收方一次，发起方的任务板标「已逾期」。 */
export async function overdueOpen(db: Db, orgId: string) {
  const now = new Date()
  const rows = await db.select().from(delegation).where(eq(delegation.orgId, orgId))
  return rows.filter(
    (row) =>
      row.deadlineAt !== null &&
      row.deadlineAt < now &&
      ['accepted', 'running'].includes(row.status) &&
      row.deadlineRemindedAt === null,
  )
}

/** 接收方被停用/删除 bot 时在途的委派：调用方逐条标 failed（原因可读）。 */
export async function openDelegationIdsTo(db: Db, userId: string, except: string[] = []) {
  const open = await openDelegationsTo(db, userId)
  return open.filter((row) => !except.includes(row.id)).map((row) => row.id)
}

export async function delegationsOfOrg(db: Db, orgId: string) {
  return db.select().from(delegation).where(eq(delegation.orgId, orgId)).orderBy(desc(delegation.createdAt))
}
