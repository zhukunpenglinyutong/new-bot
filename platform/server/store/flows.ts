import { and, desc, eq, inArray } from 'drizzle-orm'
import type { Db } from '../db/db'
import { flowInstall, sharedFlow, sharedFlowVersion } from '../db/schema'
import { iso } from '../httputil'
import type { SharedFlow, SharedFlowVersion } from '../../../shared/platform/sharedFlow'
import { SharedFlowStatus } from '../../../shared/platform/sharedFlow'
import { ModelChoice } from '../../../shared/modelServices'
import { checked } from './checked'
import { z } from 'zod'

/** 共享流程库：内容按版本不可变，更新 = 新版本；审核开着时新流程/新版本先落 pending。 */

type FlowRow = typeof sharedFlow.$inferSelect
type VersionRow = typeof sharedFlowVersion.$inferSelect

export const toSharedFlow = (
  row: Pick<FlowRow, 'id' | 'authorUserId' | 'name' | 'when' | 'dependencyNote' | 'status'>,
  installCount: number,
  latestVersion: number,
  latestPublishedAt: Date,
): SharedFlow => ({
  id: row.id,
  authorUserId: row.authorUserId,
  name: row.name,
  when: row.when,
  dependencyNote: row.dependencyNote ?? undefined,
  latestVersion,
  latestPublishedAt: iso(latestPublishedAt),
  installCount,
  status: checked(SharedFlowStatus, row.status, '流程状态'),
  authorName: '',
})

export const toVersion = (row: VersionRow): SharedFlowVersion => ({
  flowId: row.flowId,
  version: row.version,
  steps: checked(z.array(z.string()), row.steps, '流程步骤'),
  notes: checked(z.array(z.string()), row.notes, '流程注意'),
  model: ModelChoice.optional()
    .catch(undefined)
    .parse(row.model ?? undefined),
  publishedAt: iso(row.publishedAt),
  reviewerName: row.reviewerName ?? undefined,
})

export async function flowById(db: Db, id: string) {
  const [row] = await db.select().from(sharedFlow).where(eq(sharedFlow.id, id))
  return row
}

export async function versionsOf(db: Db, flowId: string) {
  const rows = await db
    .select()
    .from(sharedFlowVersion)
    .where(eq(sharedFlowVersion.flowId, flowId))
    .orderBy(desc(sharedFlowVersion.version))
  return rows.map(toVersion)
}

export async function installCount(db: Db, flowId: string) {
  const rows = await db.select().from(flowInstall).where(eq(flowInstall.flowId, flowId))
  return rows.length
}

/** 用户看流程库时的最新版：审核开着时只到最近一个过审的版本，pending 的等管理员。 */
export function visibleVersion(versions: SharedFlowVersion[], withReview: boolean) {
  if (!withReview) return versions[0]
  return versions.find((version) => version.reviewerName !== undefined || !isPending(version)) ?? versions[0]
}

const isPending = (version: SharedFlowVersion) => version.reviewerName === undefined

/** 列表：作者名调用方补（来自 user 表），避免每行一次 join。 */
export async function flowsOfOrg(db: Db, orgId: string, statuses?: SharedFlowStatus[]) {
  const rows = await db
    .select()
    .from(sharedFlow)
    .where(
      statuses?.length
        ? and(eq(sharedFlow.orgId, orgId), inArray(sharedFlow.status, statuses))
        : eq(sharedFlow.orgId, orgId),
    )
    .orderBy(desc(sharedFlow.createdAt))
  return rows
}

export async function createFlow(
  db: Db,
  fields: {
    id: string
    orgId: string
    authorUserId: string
    name: string
    when: string
    dependencyNote?: string | null
    status: SharedFlowStatus
  },
) {
  const [row] = await db.insert(sharedFlow).values(fields).returning()
  return row
}

export async function createVersion(
  db: Db,
  fields: { id: string; flowId: string; version: number; steps: string[]; notes: string[]; model?: unknown },
) {
  const [row] = await db.insert(sharedFlowVersion).values(fields).returning()
  return row
}

export async function approveVersion(db: Db, id: string, reviewer: { userId: string; name: string }) {
  const [row] = await db
    .update(sharedFlowVersion)
    .set({ reviewerUserId: reviewer.userId, reviewerName: reviewer.name, approvedAt: new Date() })
    .where(eq(sharedFlowVersion.id, id))
    .returning()
  return row
}

export async function setFlowStatus(db: Db, id: string, status: SharedFlowStatus) {
  const [row] = await db.update(sharedFlow).set({ status }).where(eq(sharedFlow.id, id)).returning()
  return row
}

/** 安装登记：一行「谁、哪个 bot、装的哪个版本」，卸载删行；更新通知看版本差。 */
export async function installFlow(
  db: Db,
  fields: { id: string; orgId: string; flowId: string; userId: string; localBotId: string; version: number },
) {
  // (flow, user, bot) 上有唯一索引：并发安装走 upsert，不再靠先查后写
  const [row] = await db
    .insert(flowInstall)
    .values(fields)
    .onConflictDoUpdate({
      target: [flowInstall.flowId, flowInstall.userId, flowInstall.localBotId],
      set: { version: fields.version, installedAt: new Date() },
    })
    .returning()
  return row
}

export async function uninstallFlow(db: Db, flowId: string, userId: string, localBotId: string) {
  await db
    .delete(flowInstall)
    .where(and(eq(flowInstall.flowId, flowId), eq(flowInstall.userId, userId), eq(flowInstall.localBotId, localBotId)))
}

export async function installsOfUser(db: Db, userId: string) {
  return db.select().from(flowInstall).where(eq(flowInstall.userId, userId))
}

export async function installsOfFlow(db: Db, flowId: string) {
  return db.select().from(flowInstall).where(eq(flowInstall.flowId, flowId))
}

/** 待审的那一版（审核开着时最新发布的）：原行带 id，审批要用。 */
export async function pendingVersionRow(db: Db, flowId: string) {
  const rows = await db
    .select()
    .from(sharedFlowVersion)
    .where(and(eq(sharedFlowVersion.flowId, flowId)))
    .orderBy(desc(sharedFlowVersion.version))
  return rows.find((row) => row.reviewerUserId === null && row.approvedAt === null)
}

export function nextVersion(versions: { version: number }[]) {
  return versions.reduce((max, version) => Math.max(max, version.version), 0) + 1
}
