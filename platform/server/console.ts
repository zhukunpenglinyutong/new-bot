import { Hono } from 'hono'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from './db/db'
import type { Bus } from './bus'
import { authenticate, requireAdmin } from './auth'
import { HttpError, intParam, iso, parseBody } from './httputil'
import { applicationsOf, saveOrgSettings, theOrg, usersOfOrg } from './store/users'
import { admitUser, rejectApplication } from './admission'
import { recordAudit, auditUntil, toAuditRow } from './store/audit'
import {
  approveVersion,
  flowById,
  installCount,
  pendingVersionRow,
  setFlowStatus,
  toSharedFlow,
  toVersion,
} from './store/flows'
import { usageOfDays, toUsagePoint } from './store/usage'
import { weeklyReports } from './store/weekly'
import { cardsOfOrg, toBotCard } from './store/cards'
import { fullDelegation } from './store/delegations'
import { delegation } from './db/schema'
import { NoticeInput } from '../../shared/platform/requests'
import { OrgSettings } from '../../shared/platform/org'
import { userIdsOfOrg } from './domain'

/** 控制台 API（/console/api/…）：管理员凭许可登录，页面与管理 bot 走同一套接口与审计。 */

export function consoleRoutes(db: Db, bus: Bus) {
  return (
    new Hono()
      .get('/console/api/session', async (c) => {
        const auth = await authenticate(db, c)
        const org = await theOrg(db)
        return c.json({
          userId: auth.userId,
          name: auth.user.name,
          role: auth.role,
          org: org && { id: org.id, name: org.name, settings: org.settings },
        })
      })
      .get('/console/api/applications', async (c) => {
        const auth = await authenticate(db, c)
        requireAdmin(auth)
        const raw = c.req.query('status')
        const status = raw === 'pending' || raw === 'approved' || raw === 'rejected' ? raw : undefined
        return c.json({ applications: await applicationsOf(db, auth.orgId, status) })
      })
      /** 批准/拒绝准入：批准即建用户、铺名片；许可等申请人拿设备码来轮询。 */
      .post('/console/api/applications/:id/decision', async (c) => {
        const auth = await authenticate(db, c)
        requireAdmin(auth)
        const { approve, reason } = await parseBody(
          c,
          z.object({ approve: z.boolean(), reason: z.string().max(200).optional() }),
        )
        const application = await applicationsOf(db, auth.orgId).then((rows) =>
          rows.find((row) => row.id === c.req.param('id')),
        )
        if (!application) throw new HttpError(404, '查无此申请')
        if (application.status !== 'pending') throw new HttpError(409, '这份申请已经处理过了')
        const admin = { userId: auth.userId, name: auth.user.name }
        const orgIds = await userIdsOfOrg(db, auth.orgId)
        if (approve) {
          const created = await admitUser(db, auth.orgId, application.id, application.username, application.bots, admin)
          await recordAudit(db, {
            orgId: auth.orgId,
            actorUserId: admin.userId,
            actorName: admin.name,
            action: 'admission.approved',
            target: application.id,
            detail: { username: application.username, userId: created.id },
          })
          bus.pushConsole(orgIds, { kind: 'application.decided', id: application.id, approved: true })
          bus.pushConsole(orgIds, { kind: 'user.changed', userId: created.id, name: created.name, isEnabled: true })
        } else {
          await rejectApplication(db, auth.orgId, application.id, admin, reason ?? '')
          bus.pushConsole(orgIds, { kind: 'application.decided', id: application.id, approved: false })
        }
        return c.json({ ok: true })
      })
      .get('/console/api/org', async (c) => {
        const auth = await authenticate(db, c)
        requireAdmin(auth)
        return c.json(await theOrg(db))
      })
      .put('/console/api/org', async (c) => {
        const auth = await authenticate(db, c)
        requireAdmin(auth)
        const settings = await parseBody(c, OrgSettings)
        await saveOrgSettings(db, auth.orgId, settings)
        await recordAudit(db, {
          orgId: auth.orgId,
          actorUserId: auth.userId,
          actorName: auth.user.name,
          action: 'org.settings-changed',
          detail: settings,
        })
        return c.json({ ok: true })
      })
      .get('/console/api/audit', async (c) => {
        const auth = await authenticate(db, c)
        requireAdmin(auth)
        const before = intParam(c.req.query('before'), Number.MAX_SAFE_INTEGER)
        return c.json({ rows: (await auditUntil(db, auth.orgId, before, 100)).map(toAuditRow) })
      })
      /** 流程审核：批准放行最新待审版本并广播；拒绝把流程标 rejected（作者可再发新版）。 */
      .post('/console/api/flows/:id/decision', async (c) => {
        const auth = await authenticate(db, c)
        requireAdmin(auth)
        const { approve } = await parseBody(c, z.object({ approve: z.boolean() }))
        await decideFlow(db, bus, auth.orgId, { userId: auth.userId, name: auth.user.name }, c.req.param('id'), approve)
        return c.json({ ok: true })
      })
      .get('/console/api/usage', async (c) => {
        const auth = await authenticate(db, c)
        requireAdmin(auth)
        const rows = await usageOfDays(db, auth.orgId, intParam(c.req.query('days'), 30))
        const names = new Map((await usersOfOrg(db, auth.orgId)).map((row) => [row.id, row.name]))
        return c.json({ points: rows.map((row) => toUsagePoint(row, names.get(row.userId) ?? '')) })
      })
      /** 组织周报：最新在前，概览页置顶显示。 */
      .get('/console/api/reports/weekly', async (c) => {
        const auth = await authenticate(db, c)
        requireAdmin(auth)
        return c.json({ reports: await weeklyReports(db, intParam(c.req.query('limit'), 8)) })
      })
      /** 用户与名片：名录总览页（控制台只做减法：启停，不代用户加 bot）。 */
      .get('/console/api/users', async (c) => {
        const auth = await authenticate(db, c)
        requireAdmin(auth)
        const accounts = await usersOfOrg(db, auth.orgId)
        const cards = await cardsOfOrg(db, auth.orgId)
        return c.json({
          users: accounts.map((account) => ({
            userId: account.id,
            name: account.name,
            role: account.role,
            status: account.status,
            createdAt: iso(account.createdAt),
            cards: cards.filter((card) => card.userId === account.id).map((card) => toBotCard(card, account.name)),
          })),
        })
      })
      /** 委派台账：全平台的记录，按用户/状态筛选；CSV 导出（元器教训：数据可导出是默认能力）。 */
      .get('/console/api/delegations', async (c) => {
        const auth = await authenticate(db, c)
        requireAdmin(auth)
        const status = c.req.query('status') || undefined
        const userId = c.req.query('userId') || undefined
        const rows = status
          ? await db
              .select()
              .from(delegation)
              .where(and(eq(delegation.orgId, auth.orgId), eq(delegation.status, status)))
          : await db.select().from(delegation).where(eq(delegation.orgId, auth.orgId))
        const filtered = userId ? rows.filter((row) => row.fromUserId === userId || row.toUserId === userId) : rows
        const accounts = await usersOfOrg(db, auth.orgId)
        const names = new Map(accounts.map((row) => [row.id, row.name]))
        const ledger = await Promise.all(
          filtered
            .toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
            .map(async (row) => ({
              ...(await fullDelegation(db, row)),
              fromUserName: names.get(row.fromUserId) ?? row.fromUserName,
            })),
        )
        return c.json({ delegations: ledger })
      })
      .get('/console/api/delegations/export.csv', async (c) => {
        const auth = await authenticate(db, c)
        requireAdmin(auth)
        const rows = await db.select().from(delegation).where(eq(delegation.orgId, auth.orgId))
        const accounts = await usersOfOrg(db, auth.orgId)
        const names = new Map(accounts.map((row) => [row.id, row.name]))
        const head =
          'id,fromUserId,fromUserName,toUserId,toBotId,title,status,rejectReason,failureReason,createdAt,completedAt'
        const body = rows.map((row) =>
          [
            row.id,
            row.fromUserId,
            names.get(row.fromUserId) ?? '',
            row.toUserId,
            row.toBotId ?? '',
            csv(row.title),
            row.status,
            csv(row.rejectReason ?? ''),
            csv(row.failureReason ?? ''),
            iso(row.createdAt),
            row.completedAt ? iso(row.completedAt) : '',
          ].join(','),
        )
        return c.body(`\uFEFF${head}\n${body.join('\n')}`, 200, { 'content-type': 'text/csv; charset=utf-8' })
      })
      /** 部署健康：连接数、离线队列深度（pending 数）、平台版本。 */
      /** 全库导出：流程库 JSON，元器停服的教训——数据可导出是默认能力。 */
      .get('/console/api/flows-export.json', async (c) => {
        const auth = await authenticate(db, c)
        requireAdmin(auth)
        const { flowsOfOrg, versionsOf } = await import('./store/flows')
        const rows = await flowsOfOrg(db, auth.orgId)
        const library = []
        for (const row of rows) library.push({ ...row, versions: await versionsOf(db, row.id) })
        return c.body(JSON.stringify({ org: auth.orgId, exportedAt: iso(), flows: library }, null, 2), 200, {
          'content-type': 'application/json; charset=utf-8',
          'content-disposition': `attachment; filename="flows-export.json"`,
        })
      })
      .get('/console/api/health', async (c) => {
        const auth = await authenticate(db, c)
        requireAdmin(auth)
        const pending = await db
          .select()
          .from(delegation)
          .where(and(eq(delegation.orgId, auth.orgId), eq(delegation.status, 'pending')))
        return c.json({
          version: PLATFORM_VERSION,
          connections: bus.onlineUserIds().length,
          pendingDelegations: pending.length,
          at: iso(),
        })
      })
      /** 组织公告：广播 org.notice，进每个人的岛。 */
      .post('/console/api/notices', async (c) => {
        const auth = await authenticate(db, c)
        requireAdmin(auth)
        const input = await parseBody(c, NoticeInput)
        await bus.broadcast(auth.orgId, await userIdsOfOrg(db, auth.orgId), {
          kind: 'org.notice',
          title: input.title,
          text: input.text,
          at: iso(),
        })
        await recordAudit(db, {
          orgId: auth.orgId,
          actorUserId: auth.userId,
          actorName: auth.user.name,
          action: 'org.notice',
          target: input.title,
          detail: { text: input.text },
        })
        return c.json({ ok: true })
      })
      /** 管理端 SSE：许可头鉴权，页面用 fetch 流式读取（EventSource 设不了自定义头）。 */
      .get('/console/api/events', async (c) => {
        const auth = await authenticate(db, c)
        requireAdmin(auth)
        const encoder = new TextEncoder()
        let heartbeat: ReturnType<typeof setInterval> | undefined
        let live: (envelope: { event: unknown }) => void = () => {}
        const stream = new ReadableStream({
          start(controller) {
            const write = (text: string) => controller.enqueue(encoder.encode(text))
            write('retry: 3000\n\n')
            live = (envelope) => write(`event: console\ndata: ${JSON.stringify(envelope.event)}\n\n`)
            bus.openConsole(auth.userId, live)
            heartbeat = setInterval(() => write('event: ping\ndata: {}\n\n'), 15_000)
          },
          cancel() {
            clearInterval(heartbeat)
            bus.closeConsole(auth.userId, live)
          },
        })
        return c.body(stream, 200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-store',
          'x-accel-buffering': 'no',
        })
      })
  )
}

/** 流程审核的决定：批准把 pending 的最新版放行并广播；拒绝把流程标 rejected（作者可再发新版）。 */
async function decideFlow(
  db: Db,
  bus: Bus,
  orgId: string,
  admin: { userId: string; name: string },
  flowId: string,
  approve: boolean,
  reason?: string,
) {
  const flow = await flowById(db, flowId)
  if (!flow || flow.orgId !== orgId) throw new HttpError(404, '查无此流程')
  const pendingRow = await pendingVersionRow(db, flowId)
  if (!pendingRow) throw new HttpError(409, '没有待审的版本')
  const pending = toVersion(pendingRow)
  const author = (await usersOfOrg(db, orgId)).find((row) => row.id === flow.authorUserId)
  const orgIds = await userIdsOfOrg(db, orgId)
  if (approve) {
    await approveVersion(db, pendingRow.id, admin)
    await setFlowStatus(db, flowId, 'approved')
    await bus.broadcast(orgId, orgIds, {
      kind: 'flow.published',
      flow: {
        ...toSharedFlow(flow, await installCount(db, flowId), pending.version, new Date(pending.publishedAt)),
        authorName: author?.name ?? '',
      },
    })
  } else {
    await setFlowStatus(db, flowId, 'rejected')
  }
  bus.pushConsole(orgIds, { kind: 'flow.decided', flowId, approved: approve })
  await recordAudit(db, {
    orgId,
    actorUserId: admin.userId,
    actorName: admin.name,
    action: approve ? 'flow.approved' : 'flow.rejected',
    target: flowId,
    detail: { version: pending.version, reason },
  })
}

// CSV 公式注入：Excel/LibreOffice 会把 = 开头的格子当公式执行，前缀一个撇让它保持文本
const csv = (value: string) => {
  const safe = /^[%'=+\-@[\t\r]/.test(value) ? `'${value}` : value
  return `"${safe.replaceAll('"', '""')}"`
}
const PLATFORM_VERSION = '1.0.0'
