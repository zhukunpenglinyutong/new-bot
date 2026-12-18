import { timingSafeEqual } from 'node:crypto'
import { Hono } from 'hono'
import type { Db } from './db/db'
import type { Bus } from './bus'
import { HttpError, clientIp, parseBody } from './httputil'
import { applyRateLimit, pollRateLimit } from './auth'
import { recordAudit } from './store/audit'
import {
  applicationById,
  applicationHash,
  createApplication,
  createUser,
  decideApplication,
  issueLicense,
  revokeLicensesOf,
  setApplicationUser,
  sha256,
  theOrg,
  usersOfOrg,
} from './store/users'
import { createCardsForUser } from './store/cards'
import { ApplyInput, ApplyPoll, type ApplyResponse } from '../../shared/platform/requests'
import type { ExposureItem } from '../../shared/platform/exposure'
import { newId } from '../../shared/newId'

/** 准入：申请 →（开放模式立即发许可 | 审批模式等批准）→ 许可只发给持设备码的一方。 */

export function admissionRoutes(db: Db, bus: Bus) {
  return (
    new Hono()
      .post('/v1/apply', async (c) => {
        const input = await parseBody(c, ApplyInput)
        const org = await theOrg(db)
        if (!org) throw new HttpError(503, '平台尚未初始化')
        applyRateLimit(clientIp(c))
        const accounts = await usersOfOrg(db, org.id)
        if (accounts.some((account) => account.name === input.platformUsername))
          throw new HttpError(409, `用户名「${input.platformUsername}」已在平台上，换一个或找管理员`)
        const application = await createApplication(db, {
          id: newId('a'),
          orgId: org.id,
          username: input.platformUsername,
          bots: input.bots,
          deviceCode: input.deviceCode,
          sourceIp: clientIp(c),
        })
        await recordAudit(db, {
          orgId: org.id,
          action: 'admission.applied',
          target: application.id,
          detail: { username: application.username, bots: input.bots.length, sourceIp: application.sourceIp },
        })
        bus.pushConsole(
          (await usersOfOrg(db, org.id)).map((row) => row.id),
          {
            kind: 'application.created',
            id: application.id,
            username: application.username,
            bots: input.bots.length,
            sourceIp: application.sourceIp,
            createdAt: application.createdAt,
          },
        )
        if (org.settings.admitMode === 'approval')
          return c.json({ kind: 'pending', applicationId: application.id } satisfies ApplyResponse, 202)
        // 开放模式：填完即发许可
        const user_ = await admitUser(db, org.id, application.id, application.username, input.bots)
        const issued = await issueLicense(db, user_.id, '')
        return c.json({ kind: 'license', license: issued.token, userId: user_.id } satisfies ApplyResponse)
      })
      // 轮询：凭「申请 id + 设备码」双因子；批准且设备码匹配才拿到许可
      .get('/v1/apply/:id', async (c) => {
        pollRateLimit(clientIp(c))
        const row = await applicationHash(db, c.req.param('id'))
        const given = Buffer.from(sha256(c.req.header('x-device-code') ?? ''), 'hex')
        const stored = Buffer.from(row?.deviceCodeHash ?? '', 'hex')
        if (!row || given.length !== stored.length || !timingSafeEqual(given, stored))
          throw new HttpError(404, '查无此申请，或设备码不匹配')
        const application = await applicationById(db, row.id)
        if (!application) throw new HttpError(404, '查无此申请')
        if (application.status === 'rejected') return c.json({ status: 'rejected' } satisfies ApplyPoll)
        if (application.status === 'pending') return c.json({ status: 'pending' } satisfies ApplyPoll)
        // 重发即轮换：先把同一用户旧的准入许可作废，网络再抖也不会攒下一把长期有效的 token
        await revokeLicensesOf(db, application.userId ?? '')
        const issued = await issueLicense(db, application.userId ?? '', '准入轮询')
        return c.json({
          status: 'approved',
          license: issued.token,
          userId: application.userId ?? '',
        } satisfies ApplyPoll)
      })
  )
}

/** 建用户、按清单铺名片、把申请记为已批准。开放与审批两条路共用的那一步。 */
export async function admitUser(
  db: Db,
  orgId: string,
  applicationId: string,
  username: string,
  bots: ExposureItem[],
  decidedBy?: { userId: string; name: string },
) {
  // 先占住申请（pending → approved 原子迁移）：输掉的并发请求在这里 409，建不出第二个同名用户
  const decided = await decideApplication(db, applicationId, 'approved', {
    userId: decidedBy?.userId ?? '',
  })
  if (!decided) throw new HttpError(409, '这份申请已经处理过了')
  const created = await createUser(db, { id: newId('u'), orgId, name: username, role: 'user' })
  await createCardsForUser(db, orgId, created.id, bots, '')
  await setApplicationUser(db, applicationId, created.id)
  return created
}

export async function rejectApplication(
  db: Db,
  orgId: string,
  applicationId: string,
  admin: { userId: string; name: string },
  reason: string,
) {
  const application = await applicationById(db, applicationId)
  if (!application || application.orgId !== orgId) throw new HttpError(404, '查无此申请')
  if (application.status !== 'pending') throw new HttpError(409, '这份申请已经处理过了')
  await decideApplication(db, applicationId, 'rejected', { userId: admin.userId })
  await recordAudit(db, {
    orgId,
    actorUserId: admin.userId,
    actorName: admin.name,
    action: 'admission.rejected',
    target: applicationId,
    detail: { username: application.username, reason },
  })
}
