import { and, gte, lte } from 'drizzle-orm'
import type { Db } from './db/db'
import type { Bus } from './bus'
import { delegationConfirmation } from './db/schema'
import { delegationsOfOrg } from './store/delegations'
import { saveWeeklyReport } from './store/weekly'
import { usageOfDaysRange } from './store/usage'
import { recordAudit } from './store/audit'
import { theOrg, usersOfOrg } from './store/users'
import { checked } from './store/checked'
import { DelegationStatus, isDelegationFinal } from '../../shared/platform/delegation'
import type { WeeklyReport } from '../../shared/platform/report'

/** 组织周报：每周一 09:00（北京时间）后由定时任务补出上一周的汇总，推 report.weekly 给管理员。
 * 指标全部现算，不另存中间状态；周界按 Asia/Shanghai（固定 UTC+8），与应用一致。 */

const BEIJING_OFFSET_MS = 8 * 3_600_000
const DAY_MS = 24 * 3_600_000

/** 到点就出上一周的周报：出了一回就返回 true，一周一份。 */
export async function maybeReportWeekly(db: Db, bus: Bus, now = Date.now()): Promise<boolean> {
  const org = await theOrg(db)
  if (!org) return false
  const weekOf = reportedWeekOf(now)
  if (now < weekDueAt(weekOf)) return false
  const report = await buildWeeklyReport(db, org.id, weekOf)
  const fresh = await saveWeeklyReport(db, report)
  if (!fresh) return false
  const admins = (await usersOfOrg(db, org.id)).filter((user) => user.role === 'admin').map((user) => user.id)
  if (admins.length) await bus.broadcast(org.id, admins, { kind: 'report.weekly', report })
  await recordAudit(db, { orgId: org.id, action: 'report.weekly', target: weekOf })
  return true
}

/** 这份周报覆盖哪一周：`now` 所在这周的上一周，以北京的周一为界，YYYY-MM-DD。 */
export const reportedWeekOf = (now: number) => mondayOf(now - 7 * DAY_MS)

/** 周一 09:00（北京）的时刻，UTC epoch。 */
const weekDueAt = (weekOf: string) => Date.parse(`${weekOf}T01:00:00Z`)

const mondayOf = (now: number) => {
  const local = new Date(now + BEIJING_OFFSET_MS)
  const sinceMonday = (local.getUTCDay() + 6) % 7
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - sinceMonday * DAY_MS)
    .toISOString()
    .slice(0, 10)
}

export async function buildWeeklyReport(db: Db, orgId: string, weekOf: string): Promise<WeeklyReport> {
  const start = Date.parse(`${weekOf}T00:00:00Z`) - BEIJING_OFFSET_MS
  const end = start + 7 * DAY_MS
  const [accounts, delegations, confirmations, usage] = await Promise.all([
    usersOfOrg(db, orgId),
    delegationsOfOrg(db, orgId),
    db
      .select()
      .from(delegationConfirmation)
      .where(
        and(
          gte(delegationConfirmation.createdAt, new Date(start)),
          lte(delegationConfirmation.createdAt, new Date(end)),
        ),
      ),
    usageOfDaysRange(db, orgId, weekOf, 7),
  ])
  const inRange = delegations.filter((row) => row.createdAt.getTime() >= start && row.createdAt.getTime() < end)
  const delivered = inRange.filter((row) => ['completed', 'approved', 'closed'].includes(row.status))
  const approved = inRange.filter((row) => row.status === 'approved')
  const concluded = inRange.filter(
    (row): row is typeof row & { completedAt: Date } =>
      row.completedAt !== null && isDelegationFinal(checkedStatus(row.status)),
  )
  const byStatus: Partial<Record<DelegationStatus, number>> = {}
  for (const row of inRange) {
    const status = checkedStatus(row.status)
    byStatus[status] = (byStatus[status] ?? 0) + 1
  }
  const answered = confirmations.filter((row): row is typeof row & { answeredAt: Date } => row.answeredAt !== null)
  const tokensByUser = new Map<string, number>()
  for (const row of usage)
    tokensByUser.set(row.userId, (tokensByUser.get(row.userId) ?? 0) + row.input + row.cached + row.output)
  const nameOf = (userId: string) => accounts.find((account) => account.id === userId)?.name ?? userId
  return {
    weekOf,
    createdAt: new Date().toISOString(),
    created: inRange.length,
    byStatus,
    byUser: accounts.map((account) => ({
      userId: account.id,
      name: account.name,
      sent: inRange.filter((row) => row.fromUserId === account.id).length,
      received: inRange.filter((row) => row.toUserId === account.id).length,
      done: inRange.filter((row) => row.toUserId === account.id && row.status === 'approved').length,
    })),
    medianHours: median(concluded.map((row) => (row.completedAt.getTime() - row.createdAt.getTime()) / 3_600_000)),
    reworkRate: share(delivered.filter((row) => row.reworkCount > 0).length, delivered.length),
    firstPassRate: share(approved.filter((row) => row.reworkCount === 0).length, approved.length),
    confirmationsAsked: confirmations.length,
    medianAnswerMinutes: median(answered.map((row) => (row.answeredAt.getTime() - row.createdAt.getTime()) / 60_000)),
    relays: inRange.filter((row) => row.relayFrom !== null).length,
    topUsage: [...tokensByUser.entries()]
      .map(([userId, tokens]) => ({ userId, name: nameOf(userId), tokens }))
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, 10),
  }
}

const checkedStatus = (status: string) => checked(DelegationStatus, status, '委派状态')

const share = (part: number, whole: number) => (whole === 0 ? 0 : Math.round((part / whole) * 1000) / 10)

const median = (values: number[]) => {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return Math.round((sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2) * 10) / 10
}
