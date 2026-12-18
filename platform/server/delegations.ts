import { Hono } from 'hono'
import type { Db } from './db/db'
import type { Bus } from './bus'
import { and, eq } from 'drizzle-orm'
import { HttpError, parseBody, withIdempotency } from './httputil'
import { authenticate, delegationRateLimit } from './auth'
import { delegationAttachment } from './db/schema'
import {
  addAttachment,
  addDelivery,
  delegationsOf,
  deleteDeliveryRoundsFrom,
  fullDelegation,
  setDeadlineReminded,
  setExecutor,
} from './store/delegations'
import { answerDelegationConfirmation, askConfirmation } from './delegationConfirmations'
import { approveDelegation, closeDelegation, reworkDelegation, relayDelegation } from './delegationVerdict'
import { filesByIds } from './store/files'
import { cardById } from './store/cards'
import { recordAudit } from './store/audit'
import { userIdsOfOrg } from './domain'
import { changeWith, deliverDelegation, fullOf } from './deliver'
import {
  DelegationConfirmationAnswerInput,
  DelegationConfirmationInput,
  DelegationInput,
  DelegationRelayInput,
  DelegationResultInput,
  DelegationReworkInput,
  DelegationStatusInput,
} from '../../shared/platform/requests'
import { DELEGATION_ATTACHMENTS_MAX, isDelegationOpen, type DelegationStatus } from '../../shared/platform/delegation'

/** 委派路由：创建、状态回传、结论、验收/退回/关单、转派、执行中确认、撤回、催办、任务板。 */

const REMIND_INTERVAL_MS = 3_600_000

export function delegationRoutes(db: Db, bus: Bus) {
  const remindedAt = new Map<string, number>() // per delegation: the last nudge, one per hour
  return (
    new Hono()
      .post('/v1/delegations', async (c) => {
        const auth = await authenticate(db, c)
        delegationRateLimit(auth.userId)
        const input = await parseBody(c, DelegationInput)
        const { replayed, result } = await withIdempotency(db, auth.userId, c.req.header('idempotency-key'), () =>
          deliverDelegation(db, bus, auth, input),
        )
        return c.json(result, replayed ? 200 : 202)
      })
      /** 任务板：box 给一侧，不给就两侧都回；status 可选筛选。 */
      .get('/v1/delegations', async (c) => {
        const auth = await authenticate(db, c)
        const status = c.req.query('status') || undefined
        const asked = c.req.query('box')
        const box = asked === 'received' || asked === 'sent' ? asked : undefined
        const withStatus = async (each: 'sent' | 'received') =>
          Promise.all(
            (await delegationsOf(db, auth.orgId, auth.userId, each, filterOf(status))).map((row) =>
              fullDelegation(db, row),
            ),
          )
        return c.json({
          sent: box === 'received' ? [] : await withStatus('sent'),
          received: box === 'sent' ? [] : await withStatus('received'),
        })
      })
      .get('/v1/delegations/:id', async (c) => {
        const auth = await authenticate(db, c)
        const full = await fullOf(db, c.req.param('id'))
        if (!full || (full.fromUserId !== auth.userId && full.toUserId !== auth.userId))
          throw new HttpError(404, '查无此委派')
        return c.json(full)
      })
      /** 接收方写的状态更新：受理 / 进度（同状态只改进度文案）/ 改派 / 拒绝 / 失败（含中止）。 */
      .post('/v1/delegations/:id/status', async (c) => {
        const auth = await authenticate(db, c)
        const input = await parseBody(c, DelegationStatusInput)
        const existing = await fullOf(db, c.req.param('id'))
        if (!existing) throw new HttpError(404, '查无此委派')
        if (existing.toUserId !== auth.userId) throw new HttpError(403, '只有接收方能更新状态')
        const orgIds = await userIdsOfOrg(db, auth.orgId)
        const executor: ExecutorPatch =
          input.status === 'running' && input.executorBotId
            ? await executorPatch(db, input.executorBotId, existing.toUserId)
            : {}
        const reason =
          input.status === 'rejected'
            ? { rejectReason: input.rejectReason ?? '' }
            : input.status === 'failed'
              ? { failureReason: input.failureReason ?? '' }
              : {}
        const status = input.statusText !== undefined ? { statusText: input.statusText } : {}
        await changeWith(db, bus, auth.orgId, orgIds, existing.id, input.status, { ...status, ...executor, ...reason })
        if (executor.executorBotId && executor.executorBotName)
          await setExecutor(db, existing.id, executor.executorBotId, executor.executorBotName)
        // 进度类更新（同状态）只刷任务板，不进台账：一轮 set_status 会有很多次
        if (existing.status !== input.status)
          await recordAudit(db, {
            orgId: auth.orgId,
            actorUserId: auth.userId,
            actorName: auth.user.name,
            action: `delegation.${input.status}`,
            target: existing.id,
            detail: { statusText: input.statusText, executorBotId: input.executorBotId },
          })
        return c.json(await fullOf(db, existing.id))
      })
      /** 结论 + 结果附件清单：交付一轮（completed，等发起方验收，不再是终态）。 */
      .post('/v1/delegations/:id/result', async (c) => {
        const auth = await authenticate(db, c)
        const input = await parseBody(c, DelegationResultInput)
        const maxFiles = Math.min(auth.org.settings.filesPerDelegation, DELEGATION_ATTACHMENTS_MAX)
        if (input.resultAttachmentIds.length > maxFiles) throw new HttpError(413, `结果附件最多 ${maxFiles} 个`)
        const existing = await fullOf(db, c.req.param('id'))
        if (!existing) throw new HttpError(404, '查无此委派')
        if (existing.toUserId !== auth.userId) throw new HttpError(403, '只有接收方能交结论')
        const orgIds = await userIdsOfOrg(db, auth.orgId)
        // 附件先全部校验再写：迁移成功、挂附件半路失败会留下「completed 但附件不全」的结论
        const ids = [...new Set(input.resultAttachmentIds)]
        const attachments = []
        for (const requested of ids) {
          const [row] = (await filesByIds(db, [requested])).filter((file) => file.uploaderUserId === auth.userId)
          if (!row) throw new HttpError(403, `结果附件不存在或不是你上传的：${requested}`)
          attachments.push(row)
        }
        // 状态迁移放在校验后：迁移被拒（已终态）不留孤儿附件；at-least-once 的重试靠先删后插幂等
        await changeWith(db, bus, auth.orgId, orgIds, existing.id, 'completed', { resultText: input.resultText })
        await db
          .delete(delegationAttachment)
          .where(and(eq(delegationAttachment.delegationId, existing.id), eq(delegationAttachment.direction, 'result')))
        const files = attachments.map(({ id, name, size, type }) => ({ fileId: id, name, size, type }))
        for (const row of attachments)
          await addAttachment(db, {
            delegationId: existing.id,
            fileId: row.id,
            name: row.name,
            size: row.size,
            type: row.type,
            direction: 'result',
          })
        // 交付轮次：第 reworkCount + 1 轮；重试的重交靠先删后插保持一轮一条
        const round = (existing.reworkCount ?? 0) + 1
        await deleteDeliveryRoundsFrom(db, existing.id, round)
        await addDelivery(db, { delegationId: existing.id, round, resultText: input.resultText, attachments: files })
        await recordAudit(db, {
          orgId: auth.orgId,
          actorUserId: auth.userId,
          actorName: auth.user.name,
          action: 'delegation.completed',
          target: existing.id,
          detail: { round, chars: input.resultText.length, attachments: input.resultAttachmentIds.length },
        })
        return c.json(await fullOf(db, existing.id))
      })
      /** 发起方验收：completed → approved，终态。 */
      .post('/v1/delegations/:id/approve', async (c) => {
        const auth = await authenticate(db, c)
        return c.json(await approveDelegation(db, bus, auth, c.req.param('id')))
      })
      /** 发起方退回：completed → pending，带上必填说明；接收方按原单再跑一轮。 */
      .post('/v1/delegations/:id/rework', async (c) => {
        const auth = await authenticate(db, c)
        const { note } = await parseBody(c, DelegationReworkInput)
        return c.json(await reworkDelegation(db, bus, auth, c.req.param('id'), note))
      })
      /** 发起方关单：completed → closed，终态；验收窗口过了也由定时任务走到这里。 */
      .post('/v1/delegations/:id/close', async (c) => {
        const auth = await authenticate(db, c)
        return c.json(await closeDelegation(db, bus, auth, c.req.param('id')))
      })
      /** 接收方转派：改投另一个人，回到 pending；每单一次，开工之前。 */
      .post('/v1/delegations/:id/relay', async (c) => {
        const auth = await authenticate(db, c)
        const input = await parseBody(c, DelegationRelayInput)
        return c.json(await relayDelegation(db, bus, auth, c.req.param('id'), input.toUserId, input.toBotId))
      })
      /** 执行中确认：接收方问，发起方答。 */
      .post('/v1/delegations/:id/confirmations', async (c) => {
        const auth = await authenticate(db, c)
        const input = await parseBody(c, DelegationConfirmationInput)
        return c.json(await askConfirmation(db, bus, auth, c.req.param('id'), input))
      })
      .post('/v1/delegations/:id/confirmations/:confirmationId/answer', async (c) => {
        const auth = await authenticate(db, c)
        const { answer } = await parseBody(c, DelegationConfirmationAnswerInput)
        return c.json(
          await answerDelegationConfirmation(db, bus, auth, c.req.param('id'), c.req.param('confirmationId'), answer),
        )
      })
      /** 发起方撤回：只受理前（pending），离线排队期就是它的窗口。 */
      .post('/v1/delegations/:id/cancel', async (c) => {
        const auth = await authenticate(db, c)
        const existing = await fullOf(db, c.req.param('id'))
        if (!existing) throw new HttpError(404, '查无此委派')
        if (existing.fromUserId !== auth.userId) throw new HttpError(403, '只有发起方能撤回')
        const orgIds = await userIdsOfOrg(db, auth.orgId)
        await changeWith(db, bus, auth.orgId, orgIds, existing.id, 'canceled')
        await recordAudit(db, {
          orgId: auth.orgId,
          actorUserId: auth.userId,
          actorName: auth.user.name,
          action: 'delegation.canceled',
          target: existing.id,
        })
        return c.json(await fullOf(db, existing.id))
      })
      /** 发起方催办：每委派每小时一次，向接收方推 reminder 事件。 */
      .post('/v1/delegations/:id/remind', async (c) => {
        const auth = await authenticate(db, c)
        const existing = await fullOf(db, c.req.param('id'))
        if (!existing) throw new HttpError(404, '查无此委派')
        if (existing.fromUserId !== auth.userId) throw new HttpError(403, '只有发起方能催办')
        if (!isDelegationOpen(existing.status)) throw new HttpError(409, '委派已结束，不用催了')
        const last = remindedAt.get(existing.id) ?? 0
        if (Date.now() - last < REMIND_INTERVAL_MS) throw new HttpError(429, '催办太频繁：每单每小时一次')
        if (remindedAt.size > 10_000)
          for (const [stale, at] of remindedAt) if (Date.now() - at > REMIND_INTERVAL_MS) remindedAt.delete(stale)
        remindedAt.set(existing.id, Date.now())
        await bus.deliver(existing.toUserId, {
          kind: 'delegation.reminded',
          id: existing.id,
          fromUserName: auth.user.name,
        })
        await recordAudit(db, {
          orgId: auth.orgId,
          actorUserId: auth.userId,
          actorName: auth.user.name,
          action: 'delegation.reminded',
          target: existing.id,
        })
        return c.json({ ok: true })
      })
      /** 定时任务把到期委派标成已提醒，发通知与限速都在 jobs.ts。 */
      .post('/v1/delegations/:id/deadline-reminded', async (c) => {
        const auth = await authenticate(db, c)
        const existing = await fullOf(db, c.req.param('id'))
        if (!existing) throw new HttpError(404, '查无此委派')
        if (existing.fromUserId !== auth.userId && existing.toUserId !== auth.userId)
          throw new HttpError(404, '查无此委派')
        await setDeadlineReminded(db, existing.id)
        return c.json({ ok: true })
      })
  )
}

interface ExecutorPatch {
  executorBotId?: string
  executorBotName?: string
}

const executorPatch = async (db: Db, executorBotId: string, executorUserId: string): Promise<ExecutorPatch> => {
  const card = await cardById(db, executorBotId)
  // 执行者必须是接收方自己的 bot：改派写的是「实际执行」，不能指到别人名下
  if (!card || card.userId !== executorUserId) throw new HttpError(404, '执行者的名片不存在')
  return { executorBotId, executorBotName: card.name }
}

const DELEGATION_STATUSES: readonly DelegationStatus[] = [
  'pending',
  'accepted',
  'running',
  'completed',
  'approved',
  'closed',
  'failed',
  'rejected',
  'canceled',
  'expired',
]
const filterOf = (status: string | undefined): DelegationStatus | undefined =>
  DELEGATION_STATUSES.find((each) => each === status)
