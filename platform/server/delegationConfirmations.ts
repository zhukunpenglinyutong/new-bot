import type { Db } from './db/db'
import type { Bus } from './bus'
import { HttpError } from './httputil'
import { delegationById, fullDelegation } from './store/delegations'
import { answerConfirmation, confirmationById, confirmationsOf, createConfirmation } from './store/confirmations'
import { recordAudit } from './store/audit'
import { theOrg } from './store/users'
import type { Auth } from './auth'
import type { Delegation, DelegationConfirmation } from '../../shared/platform/delegation'

/** 执行中确认：执行方的 Bot 问发起方一句，答复回到正在跑的任务里。
 * 问答留在委派上，管理员在台账里看得见；工具说明里写明不要用它传密钥。 */

export async function askConfirmation(
  db: Db,
  bus: Bus,
  auth: Auth,
  delegationId: string,
  input: { question: string; options: string[] },
): Promise<DelegationConfirmation> {
  const full = await loadDelegation(db, auth, delegationId)
  if (full.toUserId !== auth.userId) throw new HttpError(403, '只有接收方能问发起方')
  if (full.status !== 'running') throw new HttpError(409, '开工之后才能问发起方')
  const settings = await orgSettingsOf(db, auth)
  const asked = await confirmationsOf(db, delegationId)
  if (asked.length >= settings.asksPerDelegation)
    throw new HttpError(409, `这单已经问过 ${settings.asksPerDelegation} 次，不能再问了：把要问的写进结论`)
  const confirmation = await createConfirmation(db, {
    delegationId,
    question: input.question,
    options: input.options,
    deadlineAt: new Date(Date.now() + settings.askTimeoutMinutes * 60_000),
  })
  await recordAudit(db, {
    orgId: auth.orgId,
    actorUserId: auth.userId,
    actorName: auth.user.name,
    action: 'delegation.questioned',
    target: delegationId,
    detail: { confirmationId: confirmation.id, question: input.question },
  })
  await bus.deliver(full.fromUserId, { kind: 'delegation.questioned', confirmation })
  return confirmation
}

export async function answerDelegationConfirmation(
  db: Db,
  bus: Bus,
  auth: Auth,
  delegationId: string,
  confirmationId: string,
  answer: string,
): Promise<DelegationConfirmation> {
  const full = await loadDelegation(db, auth, delegationId)
  if (full.fromUserId !== auth.userId) throw new HttpError(403, '只有发起方能回答')
  const existing = await confirmationOf(db, delegationId, confirmationId)
  if (existing.status !== 'waiting') throw new HttpError(409, '这条确认已经答过或已超时')
  if (Date.parse(existing.deadlineAt) < Date.now()) throw new HttpError(409, '这条确认已经超时了')
  if (!existing.options.includes(answer)) throw new HttpError(400, '回答要从给出的选项里选')
  const confirmation = await answerConfirmation(db, confirmationId, answer)
  if (!confirmation) throw new HttpError(409, '这条确认刚刚被答过了，刷新后重试')
  await recordAudit(db, {
    orgId: auth.orgId,
    actorUserId: auth.userId,
    actorName: auth.user.name,
    action: 'delegation.answered',
    target: delegationId,
    detail: { confirmationId, answer },
  })
  await bus.deliver(full.toUserId, { kind: 'delegation.answered', confirmation })
  return confirmation
}

const loadDelegation = async (db: Db, auth: Auth, id: string): Promise<Delegation> => {
  const row = await delegationById(db, id)
  if (!row || row.orgId !== auth.orgId) throw new HttpError(404, '查无此委派')
  return fullDelegation(db, row)
}

const confirmationOf = async (db: Db, delegationId: string, confirmationId: string) => {
  const confirmation = await confirmationById(db, confirmationId)
  if (!confirmation || confirmation.delegationId !== delegationId) throw new HttpError(404, '查无此确认')
  return confirmation
}

async function orgSettingsOf(db: Db, auth: Auth) {
  const org = await theOrg(db)
  if (!org || org.id !== auth.orgId) throw new HttpError(500, '组织不存在')
  return org.settings
}
