import { useEffect, useState } from 'react'
import { z } from 'zod'
import { SharedFlow } from '../../../../shared/platform/sharedFlow'
import type { Delegation } from '../../../../shared/platform/delegation'
import { isDelegationOpen } from '../../../../shared/platform/delegation'
import type { WeeklyReport } from '../../../../shared/platform/report'
import { strings } from '../../../../shared/strings'
import { api, type UserRow } from '../api'
import { BarChart, Card, Dot, dayKey, dayLabels, Empty, Pill, StatusPill, Stat, timeOf, UserAvatar } from '../parts'

interface Props {
  revision: number
  onOpen: (page: 'members' | 'delegations' | 'flows') => void
}

/** 总览：组织周报置顶，下面是 KPI、近 30 天柱图、待你处理（准入 + 流程）、最近委派、活跃成员。数字全部现算自接口。 */
export function OverviewPage({ revision, onOpen }: Props) {
  const words = strings().console.overview
  const [users, setUsers] = useState<UserRow[]>([])
  const [delegations, setDelegations] = useState<Delegation[]>([])
  const [pendingApplications, setPendingApplications] = useState<
    { id: string; username: string; bots: number; sourceIp: string; createdAt: string }[]
  >([])
  const [pendingFlows, setPendingFlows] = useState<z.infer<typeof SharedFlow>[]>([])
  const [usageRuns, setUsageRuns] = useState<{ userName: string; runs: number }[]>([])
  const [weekly, setWeekly] = useState<WeeklyReport | null>(null)
  useEffect(() => {
    void revision // the SSE bump is the dependency itself: every bump (and the mount) refetches
    void api
      .users()
      .then(setUsers)
      .catch(() => undefined)
    void api
      .weeklyReports()
      .then((reports) => setWeekly(reports[0] ?? null))
      .catch(() => undefined)
    void api
      .delegations()
      .then(setDelegations)
      .catch(() => undefined)
    void api
      .applications('pending')
      .then((rows) =>
        setPendingApplications(
          rows.map(({ id, username, bots, sourceIp, createdAt }) => ({
            id,
            username,
            bots: bots.length,
            sourceIp,
            createdAt,
          })),
        ),
      )
      .catch(() => undefined)
    void api
      .get('/v1/flows')
      .then((view) =>
        setPendingFlows(
          z
            .object({ flows: z.array(SharedFlow) })
            .parse(view)
            .flows.filter((flow) => flow.status === 'pending'),
        ),
      )
      .catch(() => undefined)
    void api
      .usage(30)
      .then((points) => {
        const sums = new Map<string, number>()
        for (const point of points) sums.set(point.userName, (sums.get(point.userName) ?? 0) + point.runs)
        setUsageRuns(
          [...sums.entries()]
            .map(([userName, runs]) => ({ userName, runs }))
            .toSorted((a, b) => b.runs - a.runs)
            .slice(0, 5),
        )
      })
      .catch(() => undefined)
    // revision 变了（SSE 事件）就全量重拉；页面本身无写操作
  }, [revision])

  const open = delegations.filter((row) => isDelegationOpen(row.status))
  const overdue = open.filter((row) => row.deadlineAt !== undefined && Date.parse(row.deadlineAt) < Date.now()).length
  const weekAgo = Date.now() - 7 * 86_400_000
  const doneWeek = delegations.filter(
    (row) => row.completedAt !== undefined && Date.parse(row.completedAt) >= weekAgo,
  ).length
  const onlineMembers = users.filter((user) => user.cards.some((card) => card.isOnline)).length
  const inboxCount = pendingApplications.length + pendingFlows.length
  const recent = delegations.slice(0, 6)
  const maxRuns = Math.max(1, ...usageRuns.map((entry) => entry.runs))

  return (
    <div className="flex flex-col gap-3.5">
      {weekly && <WeeklyCard report={weekly} />}
      <div className="grid grid-cols-2 gap-3.5 min-md:grid-cols-4">
        <Stat label={words.onlineMembers} value={words.of(onlineMembers, users.length)} />
        <Stat
          label={words.runningDelegations}
          value={open.filter((row) => row.status === 'running' || row.status === 'accepted').length}
          sub={
            <>
              {words.pendingPending(open.filter((row) => row.status === 'pending').length)}
              {overdue > 0 && (
                <>
                  {' '}
                  · <span className="text-danger-ink">{words.overdue(overdue)}</span>
                </>
              )}
            </>
          }
        />
        <Card className="p-4">
          <p className="text-sm text-soft">{words.pendingYou}</p>
          <p className="mt-1 text-2xl leading-tight font-semibold tracking-tight">{inboxCount}</p>
          <p className="mt-1 flex items-center gap-2 text-xs">
            <span className="text-soft">
              {words.applicationsAndFlows(pendingApplications.length, pendingFlows.length)}
            </span>
            {inboxCount > 0 && (
              <button
                onClick={() => onOpen(pendingApplications.length > 0 ? 'members' : 'flows')}
                className="inline-flex items-center gap-0.5 font-medium text-accent"
              >
                {words.goHandle} →
              </button>
            )}
          </p>
        </Card>
        <Stat label={words.doneWeek} value={doneWeek} />
      </div>
      <div className="grid grid-cols-1 gap-3.5 min-lg:grid-cols-[1.6fr_1fr]">
        <div className="flex flex-col gap-3.5">
          <Card className="p-4">
            <div className="flex items-center gap-2.5">
              <p className="text-sm font-semibold">{words.chartTitle}</p>
              <p className="text-xs text-soft">{words.chartSub(delegations.length)}</p>
              <span className="flex-1" />
              <div className="flex items-center gap-3 text-xs text-soft">
                <Legend color="var(--color-series-1)" label={words.legendDone} />
                <Legend color="var(--color-series-3)" label={words.legendRunning} />
                <Legend color="var(--color-danger)" label={words.legendFailed} />
              </div>
            </div>
            <DelegationChart delegations={delegations} />
          </Card>
          <Card>
            <div className="flex items-center gap-2.5 px-4 pt-3.5 pb-1">
              <p className="text-sm font-semibold">{words.recent}</p>
              <span className="flex-1" />
              <button onClick={() => onOpen('delegations')} className="text-xs font-medium text-accent">
                {words.viewLedger} →
              </button>
            </div>
            {recent.length === 0 ? (
              <Empty text={strings().console.delegations.empty} />
            ) : (
              recent.map((row) => (
                <div
                  key={row.id}
                  className="flex items-center gap-2.5 border-t border-line px-4 py-2.5 first:border-t-0"
                >
                  <Dot status={row.status} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{row.title}</p>
                    <p className="truncate text-xs text-soft">
                      {row.fromUserName} → {row.executorBotName ?? row.toUserId.slice(0, 8)}
                    </p>
                  </div>
                  <StatusPill status={row.status} />
                  <time className="w-11 text-right text-xs whitespace-nowrap text-muted">
                    {timeOf(row.createdAt).slice(5)}
                  </time>
                </div>
              ))
            )}
          </Card>
        </div>
        <div className="flex flex-col gap-3.5">
          <Card>
            <div className="px-4 pt-3.5 pb-1">
              <p className="text-sm font-semibold">{words.inbox}</p>
              <p className="text-xs text-soft">{words.inboxSub}</p>
            </div>
            {inboxCount === 0 ? (
              <div className="px-4 py-6 pb-4 text-center">
                <p className="text-sm font-medium">{words.inboxEmpty}</p>
                <p className="mt-1 text-xs text-muted">{words.inboxEmptyHint}</p>
              </div>
            ) : (
              <>
                {pendingApplications.map((application) => (
                  <InboxApplication key={application.id} application={application} onDone={() => onOpen('members')} />
                ))}
                {pendingFlows.map((flow) => (
                  <InboxFlow key={flow.id} flow={flow} onDone={() => onOpen('flows')} />
                ))}
              </>
            )}
          </Card>
          <Card>
            <div className="px-4 pt-3.5 pb-1">
              <p className="text-sm font-semibold">{words.activeMembers}</p>
              <p className="text-xs text-soft">{words.activeMembersSub}</p>
            </div>
            <div className="flex flex-col gap-2 px-4 pt-1 pb-4">
              {usageRuns.length === 0 && <p className="py-3 text-xs text-muted">{strings().console.usage.empty}</p>}
              {usageRuns.map((entry) => (
                <div key={entry.userName} className="flex items-center gap-2.5">
                  <UserAvatar name={entry.userName} size={20} />
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-bubble">
                    <span
                      className="block h-full rounded-full bg-accent"
                      style={{ width: `${(entry.runs / maxRuns) * 100}%` }}
                    />
                  </span>
                  <span className="w-8 text-right text-xs text-soft tabular-nums">{entry.runs}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}

const Legend = ({ color, label }: { color: string; label: string }) => (
  <span className="flex items-center gap-1.5">
    <span className="size-2 rounded-xs" style={{ background: color }} />
    {label}
  </span>
)

/** 近 30 天每天一摞：已完成（蓝）、在途（绿）、终态异常（红）。 */
function DelegationChart({ delegations }: { delegations: Delegation[] }) {
  const labels = dayLabels(30)
  const byDay = new Map<string, { done: number; running: number; failed: number }>()
  for (const label of labels) byDay.set(label, { done: 0, running: 0, failed: 0 })
  for (const row of delegations) {
    const bucket = byDay.get(dayKey(row.createdAt))
    if (!bucket) continue
    if (row.status === 'completed') bucket.done += 1
    else if (row.status === 'failed' || row.status === 'rejected' || row.status === 'expired') bucket.failed += 1
    else bucket.running += 1
  }
  const days = labels.map((label) => {
    const bucket = byDay.get(label) ?? { done: 0, running: 0, failed: 0 }
    return { label, values: [bucket.done, bucket.running, bucket.failed] }
  })
  const max = Math.max(4, ...days.map((day) => day.values.reduce((sum, each) => sum + each, 0)))
  return (
    <BarChart
      days={days}
      colors={['var(--color-series-1)', 'var(--color-series-3)', 'var(--color-danger)']}
      max={max}
    />
  )
}

function InboxApplication({
  application,
  onDone,
}: {
  application: { id: string; username: string; bots: number; sourceIp: string; createdAt: string }
  onDone: () => void
}) {
  const words = strings().console.overview
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const decide = async (approve: boolean) => {
    await api.post(`/console/api/applications/${application.id}/decision`, {
      approve,
      reason: approve ? undefined : reason || undefined,
    })
    onDone()
  }
  return (
    <div className="border-t border-line px-4 py-3">
      <div className="flex items-center gap-2.5">
        <UserAvatar name={application.username} size={30} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-sm font-medium">
            {application.username} <Pill tone="quiet">{words.applicationTag}</Pill>
          </p>
          <p className="truncate text-xs text-soft">
            {application.bots} bots · {application.sourceIp} · {timeOf(application.createdAt)}
          </p>
        </div>
        <button
          onClick={() => void decide(true)}
          className="rounded-full bg-ink px-3 py-1 text-sm font-medium text-white"
        >
          {words.approve}
        </button>
        <button
          onClick={() => setRejecting((on) => !on)}
          className="rounded-full bg-surface px-3 py-1 text-sm shadow-ring"
        >
          {words.reject}
        </button>
      </div>
      {rejecting && (
        <div className="mt-2 flex items-center gap-2 pl-10">
          <input
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder={words.rejectReason}
            className="min-w-0 flex-1 rounded-md border border-line bg-canvas px-2.5 py-1.5 text-sm outline-none placeholder:text-muted"
          />
          <button
            onClick={() => void decide(false)}
            className="rounded-full bg-danger px-3 py-1 text-sm font-medium text-white"
          >
            {words.confirmReject}
          </button>
        </div>
      )}
    </div>
  )
}

function InboxFlow({ flow, onDone }: { flow: z.infer<typeof SharedFlow>; onDone: () => void }) {
  const words = strings().console.overview
  const [busy, setBusy] = useState(false)
  const decide = async (approve: boolean) => {
    setBusy(true)
    await api.post(`/console/api/flows/${flow.id}/decision`, { approve })
    onDone()
  }
  return (
    <div className="flex items-center gap-2.5 border-t border-line px-4 py-3">
      <span className="grid size-8 shrink-0 place-items-center rounded-md bg-bubble text-accent">
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3" y="3" width="8" height="8" rx="2" />
          <path d="M7 11v4a2 2 0 0 0 2 2h4" />
          <rect x="13" y="13" width="8" height="8" rx="2" />
        </svg>
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-sm font-medium">
          <span className="truncate">{flow.name}</span>
          <Pill tone="quiet">{words.flowTag(flow.latestVersion)}</Pill>
        </p>
        <p className="truncate text-xs text-soft">
          {words.submittedBy(flow.authorName, timeOf(flow.latestPublishedAt))} ·{' '}
          {strings().console.flows.installs(flow.installCount)}
        </p>
      </div>
      <button
        disabled={busy}
        onClick={() => void decide(true)}
        className="rounded-full bg-ink px-3 py-1 text-sm font-medium text-white"
      >
        {words.pass}
      </button>
      <button
        disabled={busy}
        onClick={() => void decide(false)}
        className="rounded-full bg-surface px-3 py-1 text-sm shadow-ring"
      >
        {words.reject}
      </button>
    </div>
  )
}

/** 周报卡片：最新一份的几个关键数；完整指标在每周的 JSON 里，这里只挑概览要看的。 */
function WeeklyCard({ report }: { report: WeeklyReport }) {
  const words = strings().console.overview
  return (
    <Card className="flex flex-wrap items-center gap-x-5 gap-y-1.5 p-4">
      <div>
        <p className="text-sm font-medium">{words.weeklyTitle}</p>
        <p className="text-xs text-muted">{words.weeklyOf(report.weekOf)}</p>
      </div>
      <span className="text-lg font-semibold tabular-nums">{report.created}</span>
      <span className="text-sm text-soft">{words.weeklyCreated(report.created)}</span>
      <span className="text-sm text-soft">{words.weeklyDone(report.byStatus.approved ?? 0)}</span>
      <span className="text-sm text-soft">{words.weeklyFirstPass(report.firstPassRate)}</span>
      <span className="text-sm text-soft">{words.weeklyRework(report.reworkRate)}</span>
      <span className="text-sm text-soft">{words.weeklyConfirmations(report.confirmationsAsked)}</span>
      <span className="text-sm text-soft">{words.weeklyRelays(report.relays)}</span>
    </Card>
  )
}
