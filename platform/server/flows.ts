import { Hono } from 'hono'
import type { Db } from './db/db'
import type { Bus } from './bus'
import { HttpError, parseBody } from './httputil'
import { authenticate } from './auth'
import {
  createFlow,
  createVersion,
  flowById,
  flowsOfOrg,
  installCount,
  installFlow,
  installsOfFlow,
  installsOfUser,
  nextVersion,
  setFlowStatus,
  toSharedFlow,
  uninstallFlow,
  versionsOf,
  visibleVersion,
} from './store/flows'
import { recordAudit } from './store/audit'
import { usersOfOrg } from './store/users'
import { flowSummaries, userIdsOfOrg } from './domain'
import { FlowInstallInput, FlowVersionInput, SharedFlowInput } from '../../shared/platform/requests'
import { FlowInstall, SharedFlowDetail } from '../../shared/platform/sharedFlow'
import { newId } from '../../shared/newId'

/** 共享流程库：发布、版本（不可变）、安装登记、更新通知、下架。审核开关在组织设置里。 */

export function flowRoutes(db: Db, bus: Bus) {
  return new Hono()
    .post('/v1/flows', async (c) => {
      const auth = await authenticate(db, c)
      const input = await parseBody(c, SharedFlowInput)
      const status = auth.org.settings.flowReview ? 'pending' : 'approved'
      const flow = await createFlow(db, {
        id: newId('sf'),
        orgId: auth.orgId,
        authorUserId: auth.userId,
        name: input.name,
        when: input.when,
        dependencyNote: input.dependencyNote,
        status,
      })
      await createVersion(db, {
        id: newId('sfv'),
        flowId: flow.id,
        version: 1,
        steps: input.steps,
        notes: input.notes,
        model: input.model ?? null,
      })
      await recordAudit(db, {
        orgId: auth.orgId,
        actorUserId: auth.userId,
        actorName: auth.user.name,
        action: 'flow.published',
        target: flow.id,
        detail: { name: input.name, version: 1, review: auth.org.settings.flowReview },
      })
      const orgIds = await userIdsOfOrg(db, auth.orgId)
      if (status === 'approved') {
        const summary = await summaryOf(db, flow.id, auth.user.name)
        await bus.broadcast(auth.orgId, orgIds, { kind: 'flow.published', flow: summary })
      } else {
        bus.pushConsole(orgIds, {
          kind: 'flow.pending',
          flowId: flow.id,
          name: flow.name,
          authorName: auth.user.name,
        })
      }
      return c.json(await detailOf(db, auth, flow.id))
    })
    .get('/v1/flows', async (c) => {
      const auth = await authenticate(db, c)
      const needle = (c.req.query('q') ?? '').toLowerCase()
      const mineOnly = c.req.query('mine') === '1'
      const rows = await flowsOfOrg(db, auth.orgId)
      const accounts = await usersOfOrg(db, auth.orgId)
      const names = new Map(accounts.map((row) => [row.id, row.name]))
      const summaries = await flowSummaries(db, rows, auth.org.settings, names, auth.userId)
      const visible = summaries.filter(
        (flow) =>
          (mineOnly
            ? flow.authorUserId === auth.userId
            : flow.status === 'approved' || flow.authorUserId === auth.userId) &&
          (!needle || `${flow.authorName}/${flow.name}`.toLowerCase().includes(needle)),
      )
      return c.json({ flows: visible })
    })
    .get('/v1/flows/:id', async (c) => {
      const auth = await authenticate(db, c)
      return c.json(await detailOf(db, auth, c.req.param('id')))
    })
    .post('/v1/flows/:id/versions', async (c) => {
      const auth = await authenticate(db, c)
      const input = await parseBody(c, FlowVersionInput)
      const flow = await flowById(db, c.req.param('id'))
      if (!flow || flow.orgId !== auth.orgId) throw new HttpError(404, '查无此流程')
      if (flow.authorUserId !== auth.userId) throw new HttpError(403, '只有作者能发新版本')
      if (flow.status === 'retired') throw new HttpError(409, '流程已下架：先重新发布')
      // 并发发版都读到同一个 max 时，输家会撞版本的唯一索引：换个号重试，而不是 500
      let version = nextVersion(await versionsOf(db, flow.id))
      for (;;) {
        try {
          await createVersion(db, {
            id: newId('sfv'),
            flowId: flow.id,
            version,
            steps: input.steps,
            notes: input.notes,
            model: input.model ?? null,
          })
          break
        } catch (error) {
          if (!isUniqueViolation(error)) throw error
          version = nextVersion(await versionsOf(db, flow.id))
        }
      }
      const review = auth.org.settings.flowReview
      const orgIds = await userIdsOfOrg(db, auth.orgId)
      if (review) {
        await setFlowStatus(db, flow.id, 'pending')
        bus.pushConsole(orgIds, { kind: 'flow.pending', flowId: flow.id, name: flow.name, authorName: auth.user.name })
      } else {
        await setFlowStatus(db, flow.id, 'approved')
        await notifyUpdate(db, bus, auth, flow.id, version)
      }
      await recordAudit(db, {
        orgId: auth.orgId,
        actorUserId: auth.userId,
        actorName: auth.user.name,
        action: 'flow.version-published',
        target: flow.id,
        detail: { version, review },
      })
      return c.json(await detailOf(db, auth, flow.id))
    })
    .post('/v1/flows/:id/installations', async (c) => {
      const auth = await authenticate(db, c)
      const input = await parseBody(c, FlowInstallInput)
      const flow = await flowById(db, c.req.param('id'))
      if (!flow || flow.orgId !== auth.orgId || flow.status === 'retired')
        throw new HttpError(404, '查无此流程，或已下架')
      // 审核开着时新版本在 pending，但最近一个过审版本仍可装（旧版本不锁）
      const versions = await versionsOf(db, flow.id)
      const requested = versions.find((version) => version.version === input.version)
      if (!requested) throw new HttpError(404, '查无此版本')
      if (auth.org.settings.flowReview && requested.reviewerName === undefined)
        throw new HttpError(409, '那个版本还没过审')
      await installFlow(db, {
        id: newId('fi'),
        orgId: auth.orgId,
        flowId: flow.id,
        userId: auth.userId,
        localBotId: input.localBotId,
        version: input.version,
      })
      await recordAudit(db, {
        orgId: auth.orgId,
        actorUserId: auth.userId,
        actorName: auth.user.name,
        action: 'flow.installed',
        target: flow.id,
        detail: { localBotId: input.localBotId, version: input.version },
      })
      return c.json(await detailOf(db, auth, flow.id))
    })
    .delete('/v1/flows/:id/installations', async (c) => {
      const auth = await authenticate(db, c)
      const localBotId = FlowInstall.shape.localBotId.safeParse(c.req.query('localBotId'))
      if (!localBotId.success) throw new HttpError(400, 'localBotId 不合法')
      const flow = await flowById(db, c.req.param('id'))
      if (!flow) throw new HttpError(404, '查无此流程')
      await uninstallFlow(db, flow.id, auth.userId, localBotId.data)
      return c.json(await detailOf(db, auth, flow.id))
    })
    .post('/v1/flows/:id/retire', async (c) => {
      const auth = await authenticate(db, c)
      const flow = await flowById(db, c.req.param('id'))
      if (!flow || flow.orgId !== auth.orgId) throw new HttpError(404, '查无此流程')
      if (flow.authorUserId !== auth.userId && auth.role !== 'admin') throw new HttpError(403, '只有作者或管理员能下架')
      await setFlowStatus(db, flow.id, 'retired')
      await recordAudit(db, {
        orgId: auth.orgId,
        actorUserId: auth.userId,
        actorName: auth.user.name,
        action: 'flow.retired',
        target: flow.id,
      })
      return c.json(await detailOf(db, auth, flow.id))
    })
}

/** Postgres 的唯一索引冲突：23505。 */
const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === '23505'

/** 版本更新广播：只发给装过的人。 */
async function notifyUpdate(
  db: Db,
  bus: Bus,
  auth: { orgId: string; userId: string; user: { name: string } },
  flowId: string,
  version: number,
) {
  const summary = await summaryOf(db, flowId, auth.user.name)
  const audience = [...new Set((await installsOfFlow(db, flowId)).map((install) => install.userId))]
  await bus.broadcast(auth.orgId, audience, { kind: 'flow.updated', flow: summary, toVersion: version })
}

async function summaryOf(db: Db, flowId: string, authorName: string) {
  const flow = await flowById(db, flowId)
  if (!flow) throw new HttpError(404, '查无此流程')
  const versions = await versionsOf(db, flowId)
  const latest = versions[0]
  return {
    ...toSharedFlow(
      flow,
      await installCount(db, flowId),
      latest?.version ?? 1,
      new Date(latest?.publishedAt ?? Date.now()),
    ),
    authorName,
  }
}

async function detailOf(
  db: Db,
  auth: { orgId: string; org: { settings: { flowReview: boolean } }; userId: string },
  flowId: string,
) {
  const flow = await flowById(db, flowId)
  if (!flow || flow.orgId !== auth.orgId) throw new HttpError(404, '查无此流程')
  const all = await versionsOf(db, flowId)
  const versions = all.filter(
    (version) =>
      version.reviewerName !== undefined || !auth.org.settings.flowReview || flow.authorUserId === auth.userId,
  )
  const accounts = await usersOfOrg(db, auth.orgId)
  const author = accounts.find((row) => row.id === flow.authorUserId)
  const myInstalls = (await installsOfUser(db, auth.userId))
    .filter((install) => install.flowId === flowId)
    .map((install) =>
      FlowInstall.parse({
        flowId: install.flowId,
        version: install.version,
        localBotId: install.localBotId,
        installedAt: install.installedAt.toISOString(),
      }),
    )
  const latestVisible = visibleVersion(versions, auth.org.settings.flowReview)
  return SharedFlowDetail.parse({
    flow: {
      ...toSharedFlow(
        flow,
        await installCount(db, flowId),
        latestVisible?.version ?? 1,
        new Date(latestVisible?.publishedAt ?? Date.now()),
      ),
      authorName: author?.name ?? '',
    },
    versions,
    myInstalls,
  })
}
