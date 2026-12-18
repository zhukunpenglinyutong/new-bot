import type { Db } from './db/db'
import type { Bus } from './bus'
import { HttpError } from './httputil'
import { addAttachment, changeStatus, createDelegation, delegationById, fullDelegation } from './store/delegations'
import { filesByIds } from './store/files'
import { userById } from './store/users'
import { recordAudit } from './store/audit'
import { delegationChanged, resolveTarget, userIdsOfOrg } from './domain'
import { newId } from '../../shared/newId'
import type { DelegationInput } from '../../shared/platform/requests'
import { DELEGATION_ATTACHMENTS_MAX, type Delegation } from '../../shared/platform/delegation'
import type { Auth } from './auth'

/** 委派的创建与送达校验：目标无效就地 rejected（原因可读），有效就 pending + 推给接收方。 */

export async function deliverDelegation(db: Db, bus: Bus, auth: Auth, input: DelegationInput): Promise<Delegation> {
  const maxFiles = Math.min(auth.org.settings.filesPerDelegation, DELEGATION_ATTACHMENTS_MAX)
  if (input.attachmentIds.length > maxFiles) throw new HttpError(413, `附件最多 ${maxFiles} 个`)
  const orgIds = await userIdsOfOrg(db, auth.orgId)
  const receiver = await userById(db, input.toUserId)
  // 停用的用户登录不了：放进它的信箱只会躺到过期，就地拒绝并告诉发起方
  if (!receiver || receiver.orgId !== auth.orgId || receiver.status === 'disabled')
    throw new HttpError(404, '平台上没有这个用户')
  const target = await resolveTarget(db, input.toUserId, input.toBotId)
  const id = newId('d')
  await createDelegation(db, {
    id,
    orgId: auth.orgId,
    fromUserId: auth.userId,
    fromUserName: auth.user.name,
    toUserId: input.toUserId,
    toBotId: target.ok ? target.card.id : (input.toBotId ?? null),
    title: input.title,
    instruction: input.instruction,
    deadlineAt: input.deadlineAt ? new Date(input.deadlineAt) : null,
    status: 'pending',
  })
  await attachFiles(db, auth.orgId, id, input.attachmentIds, auth.userId)
  if (!target.ok) {
    await changeWith(db, bus, auth.orgId, orgIds, id, 'rejected', { rejectReason: target.reason })
    await recordAudit(db, {
      orgId: auth.orgId,
      actorUserId: auth.userId,
      actorName: auth.user.name,
      action: 'delegation.rejected-system',
      target: id,
      detail: { reason: target.reason },
    })
    const rejectedFull = await fullOf(db, id)
    if (!rejectedFull) throw new HttpError(500, '委派刚创建却查不到')
    return rejectedFull
  }
  await recordAudit(db, {
    orgId: auth.orgId,
    actorUserId: auth.userId,
    actorName: auth.user.name,
    action: 'delegation.created',
    target: id,
    detail: { title: input.title, toUserId: input.toUserId, toBotId: target.card.id },
  })
  const full = await fullOf(db, id)
  if (!full) throw new HttpError(500, '委派刚创建却查不到')
  if (bus.isOnline(input.toUserId)) await bus.deliver(input.toUserId, { kind: 'delegation.assigned', delegation: full })
  return full
}

async function attachFiles(db: Db, orgId: string, delegationId: string, ids: string[], uploaderUserId: string) {
  const rows = await filesByIds(db, ids)
  for (const requested of [...new Set(ids)]) {
    const row = rows.find((file) => file.id === requested)
    if (!row) throw new HttpError(404, `附件不存在或已清理：${requested}`)
    if (row.orgId !== orgId || row.uploaderUserId !== uploaderUserId)
      throw new HttpError(403, '只能附带你自己上传的文件')
    await addAttachment(db, {
      delegationId,
      fileId: row.id,
      name: row.name,
      size: row.size,
      type: row.type,
      direction: 'request',
    })
  }
}

/** 接收方写的状态更新走这里：守状态机、回填执行者、广播双方。 */
export async function changeWith(
  db: Db,
  bus: Bus,
  orgId: string,
  orgIds: string[],
  delegationId: string,
  to: Parameters<typeof changeStatus>[2],
  patch: Parameters<typeof changeStatus>[3] = {},
) {
  const next = await changeStatus(db, delegationId, to, patch)
  if (next) await delegationChanged(db, bus, orgId, orgIds, delegationId)
  return next
}

export async function fullOf(db: Db, id: string) {
  const row = await delegationById(db, id)
  return row ? ((await fullDelegation(db, row)) satisfies Delegation) : undefined
}
