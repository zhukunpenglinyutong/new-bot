import type { Db } from './db/db'
import type { Bus } from './bus'
import { HttpError } from './httputil'
import { changeWith, fullOf } from './deliver'
import { delegationChanged, resolveTarget, userIdsOfOrg } from './domain'
import {
  delegationById,
  deliveryRoundOf,
  fullDelegation,
  relayDelegationTo,
  verdictDelivery,
  type DelegationRow,
} from './store/delegations'
import { recordAudit } from './store/audit'
import { theOrg, userById } from './store/users'
import type { Auth } from './auth'
import type { Delegation, DelegationStatus } from '../../shared/platform/delegation'

const reworkText = (round: number) => `返工 · 第 ${round} 轮`

/** 验收、退回、关单、转派：同一批函数，同一份审计。
 * 谁能点：验收/退回/关单只认发起方，转派只认当前接收方。 */

export async function approveDelegation(db: Db, bus: Bus, auth: Auth, id: string): Promise<Delegation> {
  const { round } = await senderDelivery(db, auth, id)
  await verdictDelivery(db, id, round, 'approved')
  await broadcast(db, bus, auth.orgId, id, 'approved')
  await recordAudit(db, {
    orgId: auth.orgId,
    actorUserId: auth.userId,
    actorName: auth.user.name,
    action: 'delegation.approved',
    target: id,
    detail: { round },
  })
  return fullNow(db, id)
}

export async function reworkDelegation(db: Db, bus: Bus, auth: Auth, id: string, note: string): Promise<Delegation> {
  const { full, round } = await senderDelivery(db, auth, id)
  const maxReworks = (await orgSettingsOf(db, auth)).maxReworks
  if ((full.reworkCount ?? 0) >= maxReworks)
    throw new HttpError(409, `这单已经退回过 ${maxReworks} 次，不能再退回了：只能验收或关闭`)
  await verdictDelivery(db, id, round, 'reworked', note)
  const nextRound = (full.reworkCount ?? 0) + 1
  await broadcast(db, bus, auth.orgId, id, 'pending', {
    reworkCount: nextRound,
    statusText: reworkText(nextRound),
    dispatchedAt: new Date(),
    executorBotId: null,
    executorBotName: null,
  })
  await recordAudit(db, {
    orgId: auth.orgId,
    actorUserId: auth.userId,
    actorName: auth.user.name,
    action: 'delegation.reworked',
    target: id,
    detail: { round, note },
  })
  const next = await fullNow(db, id)
  await bus.deliver(full.toUserId, { kind: 'delegation.reworked', delegation: next })
  return next
}

export async function closeDelegation(db: Db, bus: Bus, auth: Auth, id: string): Promise<Delegation> {
  const { round } = await senderDelivery(db, auth, id)
  await verdictDelivery(db, id, round, 'closed')
  await broadcast(db, bus, auth.orgId, id, 'closed')
  await recordAudit(db, {
    orgId: auth.orgId,
    actorUserId: auth.userId,
    actorName: auth.user.name,
    action: 'delegation.closed',
    target: id,
    detail: { round },
  })
  return fullNow(db, id)
}

export async function relayDelegation(
  db: Db,
  bus: Bus,
  auth: Auth,
  id: string,
  toUserId: string,
  toBotId?: string,
): Promise<Delegation> {
  const full = await ownDelegation(db, auth, id, 'toUserId', '只有接收方能转派')
  if (full.status !== 'pending' && full.status !== 'accepted')
    throw new HttpError(409, '开工之前才能转派：这单已经开始了')
  if (full.relayFrom) throw new HttpError(409, '这单已经转过一次了，不能再转')
  if (toUserId === auth.userId) throw new HttpError(400, '转给自己没有意义')
  const receiver = await userById(db, toUserId)
  if (!receiver || receiver.orgId !== auth.orgId || receiver.status === 'disabled')
    throw new HttpError(404, '平台上没有这个用户')
  const target = await resolveTarget(db, toUserId, toBotId)
  if (!target.ok) throw new HttpError(400, target.reason)
  const next = await relayDelegationTo(db, id, {
    toUserId,
    toBotId: target.card.id,
    relayFrom: { userId: auth.userId, userName: auth.user.name },
  })
  if (!next) throw new HttpError(409, '这单刚刚被撤回或过期了，转派没有写进去，刷新后重试')
  await recordAudit(db, {
    orgId: auth.orgId,
    actorUserId: auth.userId,
    actorName: auth.user.name,
    action: 'delegation.relayed',
    target: id,
    detail: { toUserId, toBotId: target.card.id },
  })
  const orgIds = await userIdsOfOrg(db, auth.orgId)
  await delegationChanged(db, bus, auth.orgId, orgIds, id)
  const relayed = await fullNow(db, id)
  for (const userId of [...new Set([full.fromUserId, auth.userId])])
    await bus.deliver(userId, { kind: 'delegation.relayed', delegation: relayed })
  if (bus.isOnline(toUserId)) await bus.deliver(toUserId, { kind: 'delegation.assigned', delegation: relayed })
  return relayed
}

/** 发起方要裁决的一单：必须已交付；round 是等着裁决的那一轮。 */
const senderDelivery = async (db: Db, auth: Auth, id: string) => {
  const full = await ownDelegation(db, auth, id, 'fromUserId', '只有发起方能裁决')
  if (full.status !== 'completed') throw new HttpError(409, '这单还没有交付：等对方交付后才能验收、退回或关闭')
  return { full, round: (await deliveryRoundOf(db, id)) ?? 1 }
}

/** 改完后的回读：刚写进库的单查不到是服务内部的错，不该当 404 给出去。 */
const fullNow = async (db: Db, id: string): Promise<Delegation> => {
  const full = await fullOf(db, id)
  if (!full) throw new HttpError(500, '委派刚改完却查不到')
  return full
}

const ownDelegation = async (
  db: Db,
  auth: Auth,
  id: string,
  side: 'fromUserId' | 'toUserId',
  forbidden: string,
): Promise<Delegation> => {
  const row = await delegationById(db, id)
  if (!row || row.orgId !== auth.orgId) throw new HttpError(404, '查无此委派')
  const full = await fullDelegation(db, row)
  // 不是参与者的当它不存在（与 GET /:id 一致）；是参与者但不在这一侧的才说「不能」
  if (full.fromUserId !== auth.userId && full.toUserId !== auth.userId) throw new HttpError(404, '查无此委派')
  if (full[side] !== auth.userId) throw new HttpError(403, forbidden)
  return full
}

/** 状态迁移 + 双方广播；退回多带一份重新派发的字段。 */
const broadcast = async (
  db: Db,
  bus: Bus,
  orgId: string,
  id: string,
  to: DelegationStatus,
  patch: Partial<DelegationRow> = {},
) => changeWith(db, bus, orgId, await userIdsOfOrg(db, orgId), id, to, patch)

async function orgSettingsOf(db: Db, auth: Auth) {
  const org = await theOrg(db)
  if (!org || org.id !== auth.orgId) throw new HttpError(500, '组织不存在')
  return org.settings
}
