import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import postgres from 'postgres'
import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Hono } from 'hono'
import { createApp } from './http'
import { createBus } from './bus'
import { createDb, type Db } from './db/db'
import { createOrg, createUser, issueLicense } from './store/users'
import { cardsOfUser, upsertCard } from './store/cards'
import { changeStatus, createDelegation, delegationById, overdueAcceptances, stalePending } from './store/delegations'
import { eventsAfter } from './store/events'
import { delegationConfirmation } from './db/schema'
import { addUsageRows, usageOfDaysRange } from './store/usage'
import { buildWeeklyReport, maybeReportWeekly, reportedWeekOf } from './reports'
import { Delegation, DelegationConfirmation } from '../../shared/platform/delegation'
import { WeeklyReport } from '../../shared/platform/report'

// 验收/退回/关单/转派/确认/周报的集成测试：连真 PostgreSQL。
// 库不可达时整组跳过：npm run check 不依赖本机有数据库；库用 PLATFORM_TEST_DATABASE_URL 换。

const DATABASE_URL =
  process.env.PLATFORM_TEST_DATABASE_URL ?? 'postgres://postgres:newbot@localhost:5433/new_bot_platform_test'

const canConnect = await postgres(DATABASE_URL, { max: 1, connect_timeout: 2, idle_timeout: 2 })`select 1`
  .then(() => true)
  .catch(() => false)

describe.skipIf(!canConnect)('delegation verdicts, confirmations and the weekly report (live postgres)', () => {
  const store = createDb(DATABASE_URL)
  const db: Db = store.db
  const bus = createBus(db)
  const app: Hono = createApp(db, bus, 'platform-test-files')

  const alice = 'u-alice' // 发起方
  const bob = 'u-bob' // 接收方
  const carol = 'u-carol' // 转派目标 / 路人
  const tokens: Record<string, string> = {}

  const call = (method: 'GET' | 'POST', path: string, opts: { body?: unknown; as?: string } = {}) =>
    app.request(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(opts.as ? { authorization: `Bearer ${tokens[opts.as]}` } : {}),
      },
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    })

  const bodyOf = async (response: Response) => z.unknown().parse(await response.json())
  const createdOf = async (response: Response) => z.object({ id: z.string() }).parse(await bodyOf(response))

  const deliver = async (as: string, toUserId: string, title = '一份竞品周报') =>
    call('POST', '/v1/delegations', {
      as,
      body: { toUserId, title, instruction: '按模板整理', attachmentIds: [] },
    })

  /** 一路推到 completed：受理 → running → 交付；返回委派 id。 */
  const deliverToCompleted = async (as: string, toUserId: string) => {
    const created = await createdOf(await deliver(as, toUserId))
    await runToCompleted(created.id, toUserId)
    return created.id
  }

  const runToCompleted = async (id: string, receiver: string) => {
    await call('POST', `/v1/delegations/${id}/status`, { as: receiver, body: { status: 'accepted' } })
    await call('POST', `/v1/delegations/${id}/status`, {
      as: receiver,
      body: { status: 'running', statusText: '开工', executorBotId: `${receiver}:scout` },
    })
    await call('POST', `/v1/delegations/${id}/result`, {
      as: receiver,
      body: { resultText: '周报写好了', resultAttachmentIds: [] },
    })
  }

  const eventsSeen = async (userId: string) => {
    const rows = await eventsAfter(db, userId, 0, 500)
    return rows.map((row) => row.event.kind)
  }

  beforeAll(async () => {
    await store.migrate()
    // 清出一张白纸：测试库只归这些测试用
    await db.execute(sql`truncate table delegation_confirmation, delegation_delivery, delegation_attachment,
      delegation, event, audit_log, usage_rollup, idempotency, license, bot_card, application, "user", org,
      weekly_report cascade`)
    await createOrg(db, 'o-test', '测试组织')
    const people: [string, string, 'admin' | 'user'][] = [
      [alice, '张三', 'user'],
      [bob, '李四', 'user'],
      [carol, '王五', 'user'],
      ['u-admin', '管理员', 'admin'],
    ]
    for (const [id, name, role] of people) {
      await createUser(db, { id, orgId: 'o-test', name, role })
      const issued = await issueLicense(db, id, 'test')
      tokens[id] = issued.token
      if (role === 'admin') continue
      await upsertCard(db, 'o-test', `${id}:scout`, id, {
        name,
        shape: 'blob',
        color: '#1E1E22',
        bio: '',
        isDefaultReceiving: true,
        capabilities: { mcpServers: [], hasWebSearch: false, flowNames: [] },
        clientVersion: '1.0.0',
      })
    }
  })

  afterAll(async () => {
    await store.close()
  })

  it('rewrites the progress text of a running delegation instead of refusing it', async () => {
    const created = await createdOf(await deliver(alice, bob))
    await call('POST', `/v1/delegations/${created.id}/status`, { as: bob, body: { status: 'accepted' } })
    const first = await call('POST', `/v1/delegations/${created.id}/status`, {
      as: bob,
      body: { status: 'running', statusText: '开工', executorBotId: `${bob}:scout` },
    })
    expect(first.status).toBe(200)
    const progress = await call('POST', `/v1/delegations/${created.id}/status`, {
      as: bob,
      body: { status: 'running', statusText: '核对第二轮数据' },
    })
    expect(progress.status).toBe(200)
    const full = Delegation.parse(await bodyOf(progress))
    expect(full.status).toBe('running')
    expect(full.statusText).toBe('核对第二轮数据')
    // 结论与原因不能从进度口进来：同状态重写只放行进度文案与执行者（守在 changeStatus）
    await expect(
      changeStatus(db, created.id, 'running', { statusText: '好了', failureReason: '其实失败了' }),
    ).rejects.toMatchObject({ status: 409 })
  })

  it('walks deliver → rework → deliver again → approve, keeping every round on the timeline', async () => {
    const id = await deliverToCompleted(alice, bob)
    // 发起方退回，说明必填
    const blank = await call('POST', `/v1/delegations/${id}/rework`, { as: alice, body: { note: '' } })
    expect(blank.status).toBe(400)
    const reworked = Delegation.parse(
      await bodyOf(
        await call('POST', `/v1/delegations/${id}/rework`, { as: alice, body: { note: '第二段少了数据来源' } }),
      ),
    )
    expect(reworked.status).toBe('pending')
    expect(reworked.reworkCount).toBe(1)
    expect(reworked.statusText).toContain('返工')
    expect(reworked.deliveries?.[0].verdict).toBe('reworked')
    expect(reworked.deliveries?.[0].reworkNote).toBe('第二段少了数据来源')
    // 接收方收到 reworked 事件
    expect(await eventsSeen(bob)).toContain('delegation.reworked')
    // 第二轮交付与验收
    await runToCompleted(id, bob)
    const second = Delegation.parse(await bodyOf(await call('GET', `/v1/delegations/${id}`, { as: alice })))
    expect(second.status).toBe('completed')
    expect(second.deliveries?.map((delivery) => delivery.round)).toEqual([1, 2])
    const approved = Delegation.parse(await bodyOf(await call('POST', `/v1/delegations/${id}/approve`, { as: alice })))
    expect(approved.status).toBe('approved')
    expect(approved.deliveries?.[1].verdict).toBe('approved')
    // 终态不再接受任何迁移
    const again = await call('POST', `/v1/delegations/${id}/rework`, { as: alice, body: { note: '再改一次' } })
    expect(again.status).toBe(409)
    // 路人当它不存在（与 GET 一致）
    const stranger = await call('POST', `/v1/delegations/${id}/approve`, { as: carol })
    expect(stranger.status).toBe(404)
  })

  it('refuses a rework past maxReworks, and lets the sender close instead', async () => {
    const id = await deliverToCompleted(alice, bob)
    for (let round = 0; round < 3; round += 1) {
      const rework = await call('POST', `/v1/delegations/${id}/rework`, {
        as: alice,
        body: { note: `第 ${round + 1} 次` },
      })
      expect(rework.status).toBe(200)
      await runToCompleted(id, bob)
    }
    const fourth = await call('POST', `/v1/delegations/${id}/rework`, { as: alice, body: { note: '第四次' } })
    expect(fourth.status).toBe(409)
    const closed = Delegation.parse(await bodyOf(await call('POST', `/v1/delegations/${id}/close`, { as: alice })))
    expect(closed.status).toBe('closed')
  })

  it('closes a delivery nobody verdicted when the acceptance window runs out', async () => {
    const id = await deliverToCompleted(alice, bob)
    expect(await delegationById(db, id)).toBeDefined()
    // 把交付时间拨回 8 天前：7 天的验收窗口已过
    await db.execute(sql`update delegation set completed_at = now() - interval '8 days' where id = ${id}`)
    const stale = await overdueAcceptances(db, 'o-test', 7)
    expect(stale.map((row) => row.id)).toContain(id)
    // 新鲜的不在名单里
    const fresh = await deliverToCompleted(alice, bob)
    expect(stale.map((row) => row.id)).not.toContain(fresh)
  })

  it('relays a delegation to someone else once, and only before work starts', async () => {
    const created = await createdOf(await deliver(alice, bob))
    await call('POST', `/v1/delegations/${created.id}/status`, { as: bob, body: { status: 'accepted' } })
    // 只有接收方能转
    const senderRelay = await call('POST', `/v1/delegations/${created.id}/relay`, {
      as: alice,
      body: { toUserId: carol },
    })
    expect(senderRelay.status).toBe(403)
    const relayed = Delegation.parse(
      await bodyOf(await call('POST', `/v1/delegations/${created.id}/relay`, { as: bob, body: { toUserId: carol } })),
    )
    expect(relayed.status).toBe('pending')
    expect(relayed.toUserId).toBe(carol)
    expect(relayed.relayFrom?.userId).toBe(bob)
    // 每单一次：再转回也不行
    const second = await call('POST', `/v1/delegations/${created.id}/relay`, { as: carol, body: { toUserId: bob } })
    expect(second.status).toBe(409)
    // 发起方与原接收方收到 relayed
    expect(await eventsSeen(alice)).toContain('delegation.relayed')
    expect(await eventsSeen(bob)).toContain('delegation.relayed')
    // 新接收方在线时拿到 assigned；离线就靠任务板对账（和首次派发一样）
    const sink = () => {}
    bus.open(carol, sink)
    const nextDelegation = await createdOf(await deliver(bob, carol))
    await call('POST', `/v1/delegations/${nextDelegation.id}/relay`, { as: carol, body: { toUserId: alice } })
    expect(await eventsSeen(carol)).toContain('delegation.assigned')
    bus.close(carol, sink)
    // 开工之后不能转
    await runToCompleted(created.id, carol)
    const late = await call('POST', `/v1/delegations/${created.id}/relay`, { as: carol, body: { toUserId: bob } })
    expect(late.status).toBe(409)
  })

  it('carries a running confirmation from the receiver to the sender and back', async () => {
    const created = await createdOf(await deliver(alice, bob))
    await call('POST', `/v1/delegations/${created.id}/status`, { as: bob, body: { status: 'accepted' } })
    await call('POST', `/v1/delegations/${created.id}/status`, {
      as: bob,
      body: { status: 'running', statusText: '开工', executorBotId: `${bob}:scout` },
    })
    // 没开工之前不能问
    const other = await createdOf(await deliver(alice, bob))
    const tooEarly = await call('POST', `/v1/delegations/${other.id}/confirmations`, {
      as: bob,
      body: { question: '要连旧数据吗？', options: ['连', '不连'] },
    })
    expect(tooEarly.status).toBe(409)
    // 发起方不能问，只能答
    const wrongSide = await call('POST', `/v1/delegations/${created.id}/confirmations`, {
      as: alice,
      body: { question: '要连旧数据吗？', options: ['连', '不连'] },
    })
    expect(wrongSide.status).toBe(403)
    const asked = DelegationConfirmation.parse(
      await bodyOf(
        await call('POST', `/v1/delegations/${created.id}/confirmations`, {
          as: bob,
          body: { question: '要连旧数据吗？', options: ['连旧数据', '只迁新的'] },
        }),
      ),
    )
    expect(asked.status).toBe('waiting')
    expect(Date.parse(asked.deadlineAt) - Date.now()).toBeGreaterThan(25 * 60_000)
    expect(await eventsSeen(alice)).toContain('delegation.questioned')
    // 只能从选项里选
    const offList = await call('POST', `/v1/delegations/${created.id}/confirmations/${asked.id}/answer`, {
      as: alice,
      body: { answer: '随便' },
    })
    expect(offList.status).toBe(400)
    const answered = DelegationConfirmation.parse(
      await bodyOf(
        await call('POST', `/v1/delegations/${created.id}/confirmations/${asked.id}/answer`, {
          as: alice,
          body: { answer: '连旧数据' },
        }),
      ),
    )
    expect(answered.status).toBe('answered')
    expect(answered.answer).toBe('连旧数据')
    expect(await eventsSeen(bob)).toContain('delegation.answered')
    // 答过再答 → 409
    const twice = await call('POST', `/v1/delegations/${created.id}/confirmations/${asked.id}/answer`, {
      as: alice,
      body: { answer: '只迁新的' },
    })
    expect(twice.status).toBe(409)
    // 超时的不能答
    const lateAsk = DelegationConfirmation.parse(
      await bodyOf(
        await call('POST', `/v1/delegations/${created.id}/confirmations`, {
          as: bob,
          body: { question: '还来得及吗？', options: ['来得及', '来不及'] },
        }),
      ),
    )
    await db
      .update(delegationConfirmation)
      .set({ deadlineAt: new Date(Date.now() - 1000) })
      .where(eq(delegationConfirmation.id, lateAsk.id))
    const expiredAnswer = await call('POST', `/v1/delegations/${created.id}/confirmations/${lateAsk.id}/answer`, {
      as: alice,
      body: { answer: '来得及' },
    })
    expect(expiredAnswer.status).toBe(409)
    // 问够 asksPerDelegation（默认 5）就不许再问
    for (let round = 0; round < 3; round += 1) {
      const more = await call('POST', `/v1/delegations/${created.id}/confirmations`, {
        as: bob,
        body: { question: `第 ${round} 问`, options: ['好', '不好'] },
      })
      expect(more.status).toBe(200)
    }
    const sixth = await call('POST', `/v1/delegations/${created.id}/confirmations`, {
      as: bob,
      body: { question: '第六问', options: ['好', '不好'] },
    })
    expect(sixth.status).toBe(409)
  })

  it('sums the week into a report once, with the metrics the overview shows', async () => {
    const weekOf = reportedWeekOf(Date.now())
    const start = Date.parse(`${weekOf}T00:00:00Z`) - 8 * 3_600_000
    // 上周的一单做成、一单退回过；确认一条已答
    const lastWeek = new Date(start + 3_600_000)
    await createDelegation(db, {
      id: 'd-week-ok',
      orgId: 'o-test',
      fromUserId: alice,
      fromUserName: '张三',
      toUserId: bob,
      title: '上周做成',
      instruction: '做',
      status: 'approved',
      reworkCount: 0,
      createdAt: lastWeek,
      completedAt: new Date(lastWeek.getTime() + 2 * 3_600_000),
    })
    await createDelegation(db, {
      id: 'd-week-rework',
      orgId: 'o-test',
      fromUserId: alice,
      fromUserName: '张三',
      toUserId: bob,
      title: '上周返工',
      instruction: '做',
      status: 'completed',
      reworkCount: 1,
      createdAt: lastWeek,
      completedAt: new Date(lastWeek.getTime() + 5 * 3_600_000),
    })
    await db.insert(delegationConfirmation).values({
      id: 'c-week',
      delegationId: 'd-week-ok',
      question: '连旧数据吗？',
      options: ['连', '不连'],
      answer: '连',
      status: 'answered',
      createdAt: lastWeek,
      answeredAt: new Date(lastWeek.getTime() + 10 * 60_000),
      deadlineAt: new Date(lastWeek.getTime() + 30 * 60_000),
    })
    await addUsageRows(db, 'o-test', bob, {
      rows: [{ day: weekOf, model: 'deepseek-chat', input: 1000, cached: 0, output: 200, runs: 2 }],
    })
    const report = await buildWeeklyReport(db, 'o-test', weekOf)
    expect(report.created).toBe(2)
    expect(report.byStatus.approved).toBe(1)
    expect(report.firstPassRate).toBe(100)
    expect(report.medianHours).toBe(2)
    expect(report.confirmationsAsked).toBe(1)
    expect(report.medianAnswerMinutes).toBe(10)
    expect(report.topUsage[0]).toMatchObject({ userId: bob, tokens: 1200 })
    // 定时任务出一次；第二次不再出（一周一份）
    expect(await maybeReportWeekly(db, bus)).toBe(true)
    expect(await maybeReportWeekly(db, bus)).toBe(false)
    const { reports } = z
      .object({ reports: z.array(WeeklyReport) })
      .parse(await bodyOf(await call('GET', '/console/api/reports/weekly', { as: 'u-admin' })))
    expect(reports.map((row) => row.weekOf)).toContain(weekOf)
  })

  it('expires a pending delegation after this dispatch went stale, not after creation', async () => {
    const created = await createdOf(await deliver(alice, bob))
    await db.execute(
      sql`update delegation set created_at = now() - interval '48 hours', dispatched_at = now() - interval '1 minute' where id = ${created.id}`,
    )
    const stale = await stalePending(db, 'o-test', 24)
    expect(stale.map((row) => row.id)).not.toContain(created.id) // 本轮派发还新鲜：不超时
    await db.execute(sql`update delegation set dispatched_at = now() - interval '48 hours' where id = ${created.id}`)
    const staleNow = await stalePending(db, 'o-test', 24)
    expect(staleNow.map((row) => row.id)).toContain(created.id)
  })

  it('moves the receiving mark onto the card that takes it over, and off the one that had it', async () => {
    const dana = 'u-dana'
    await createUser(db, { id: dana, orgId: 'o-test', name: '赵六', role: 'user' })
    const token = (await issueLicense(db, dana, 'test')).token
    const put = (localBotId: string) =>
      app.request(`/v1/bots/${localBotId}/card`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: localBotId,
          shape: 'blob',
          color: '#1E1E22',
          bio: '',
          isDefaultReceiving: true,
          capabilities: { mcpServers: [], hasWebSearch: false, flowNames: [] },
          clientVersion: '1.0.0',
        }),
      })
    expect((await put('scout')).status).toBe(200)
    expect((await put('chief')).status).toBe(200) // the receiving bot changes: chief takes over
    const flags = Object.fromEntries(
      (await cardsOfUser(db, dana)).map((card) => [card.localBotId, card.isDefaultReceiving]),
    )
    expect(flags).toEqual({ scout: false, chief: true })
  })

  it('keeps the running total of a day as it was last reported, not the sum of every report', async () => {
    const erin = 'u-erin'
    const day = '2026-12-10'
    const report = (input: number, output: number, runs: number) =>
      addUsageRows(db, 'o-test', erin, { rows: [{ day, model: 'deepseek-chat', input, cached: 0, output, runs }] })
    await report(100, 10, 1)
    await report(300, 40, 3) // later the same day: a row is the day's running total
    const [stored] = (await usageOfDaysRange(db, 'o-test', day, 1)).filter((row) => row.userId === erin)
    expect(stored).toMatchObject({ input: 300, output: 40, runs: 3 })
  })
})
