import { desc, lt } from 'drizzle-orm'
import type { Db } from '../db/db'
import { weeklyReport } from '../db/schema'
import { checked } from './checked'
import { WeeklyReport, type WeeklyReport as Report } from '../../../shared/platform/report'

/** 组织周报的存取：weekOf 是主键，一份一周；留 53 周。 */

export async function saveWeeklyReport(db: Db, report: Report) {
  const rows = await db
    .insert(weeklyReport)
    .values({ weekOf: report.weekOf, report })
    .onConflictDoNothing({ target: weeklyReport.weekOf })
    .returning()
  return rows.length > 0 // already had one for this week: keep the first
}

/** 控制台概览用：最新在前。 */
export async function weeklyReports(db: Db, limit: number) {
  const rows = await db.select().from(weeklyReport).orderBy(desc(weeklyReport.weekOf)).limit(limit)
  return rows.map((row) => checked(WeeklyReport, row.report, '周报'))
}

const WEEKS_KEPT = 53

export async function deleteOldWeeklyReports(db: Db) {
  const oldest = new Date(Date.now() - WEEKS_KEPT * 7 * 24 * 3_600_000).toISOString().slice(0, 10)
  await db.delete(weeklyReport).where(lt(weeklyReport.weekOf, oldest))
}
