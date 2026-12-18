import { lt } from 'drizzle-orm'
import type { Db } from './db/db'
import type { Bus } from './bus'
import { changeStatus, overdueAcceptances, overdueOpen, setDeadlineReminded, stalePending } from './store/delegations'
import { expireConfirmations } from './store/confirmations'
import { deleteEventsOlderThan } from './store/events'
import { deleteOldWeeklyReports } from './store/weekly'
import { idempotency } from './db/schema'
import { recordAudit } from './store/audit'
import { delegationChanged, userIdsOfOrg } from './domain'
import { maybeReportWeekly } from './reports'
import { theOrg } from './store/users'
import { HttpError } from './httputil'

/** 定时任务：送达超时 expired、验收到期 closed、确认超时、周报、截止提醒、TTL 清理。每分钟跑一遍。 */

const EVENT_TTL_MS = 7 * 24 * 3_600_000
const IDEMPOTENCY_TTL_MS = 24 * 3_600_000
const TICK_MS = 60_000

export function startJobs(db: Db, bus: Bus) {
  const timer = setInterval(() => {
    void tick(db, bus).catch((error) => console.error('platform job failed:', error))
  }, TICK_MS)
  return () => clearInterval(timer)
}

async function tick(db: Db, bus: Bus) {
  const org = await theOrg(db)
  if (!org) return
  const orgIds = await userIdsOfOrg(db, org.id)

  // 送达超时：pending 超过 delegationExpiryHours → expired 终态，通知发起方。
  // 一行输了竞态（接收方刚受理）只跳过这一行，别把整批清扫带停
  for (const row of await stalePending(db, org.id, org.settings.delegationExpiryHours)) {
    try {
      const next = await changeStatus(db, row.id, 'expired')
      if (!next) continue
      await delegationChanged(db, bus, org.id, orgIds, row.id)
      await recordAudit(db, { orgId: org.id, action: 'delegation.expired', target: row.id })
    } catch (error) {
      if (!(error instanceof HttpError) || error.status !== 409) throw error
    }
  }

  // 验收到期：交付后 acceptanceDays 天没人裁决 → closed，两边都知道单子关了
  for (const row of await overdueAcceptances(db, org.id, org.settings.acceptanceDays)) {
    try {
      const next = await changeStatus(db, row.id, 'closed')
      if (!next) continue
      await delegationChanged(db, bus, org.id, orgIds, row.id)
      await recordAudit(db, { orgId: org.id, action: 'delegation.closed', target: row.id, detail: { by: 'auto' } })
    } catch (error) {
      if (!(error instanceof HttpError) || error.status !== 409) throw error
    }
  }

  // 截止提醒：到点未完成的在途委派，给接收方推一次 reminder（发起方任务板标已逾期）
  for (const row of await overdueOpen(db, org.id)) {
    try {
      await setDeadlineReminded(db, row.id)
      if (bus.isOnline(row.toUserId))
        await bus.deliver(row.toUserId, { kind: 'delegation.reminded', id: row.id, fromUserName: '平台' })
      await recordAudit(db, { orgId: org.id, action: 'delegation.deadline-reminded', target: row.id })
    } catch (error) {
      if (!(error instanceof HttpError) || error.status !== 409) throw error
    }
  }

  // 到点没人答的确认置 expired：台账与卡片据此显示「已超时」
  await expireConfirmations(db)
  await maybeReportWeekly(db, bus)

  await deleteEventsOlderThan(db, EVENT_TTL_MS)
  await deleteOldWeeklyReports(db)
  await db.delete(idempotency).where(lt(idempotency.at, new Date(Date.now() - IDEMPOTENCY_TTL_MS)))
}
