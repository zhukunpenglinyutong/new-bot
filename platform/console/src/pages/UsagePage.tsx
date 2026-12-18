import { useEffect, useMemo, useState } from 'react'
import { strings } from '../../../../shared/strings'
import { api } from '../api'
import { BarChart, Card, Chip, dayKey, dayLabels, Empty, Stat, UserAvatar } from '../parts'

interface Point {
  day: string
  userId: string
  userName: string
  botId: string | null
  model: string
  input: number
  cached: number
  output: number
  runs: number
}

/** 用量报表：自愿上报的汇总。上面 KPI 与 30 天柱图，下面按成员或模型聚合的明细表。 */
export function UsagePage({ revision }: { revision: number }) {
  const words = strings().console.usage
  const [points, setPoints] = useState<Point[]>([])
  const [by, setBy] = useState<'user' | 'model'>('user')

  useEffect(() => {
    void revision // the SSE bump is the dependency itself: every bump (and the mount) refetches
    void api
      .usage(30)
      .then(setPoints)
      .catch(() => undefined)
    // revision 变了（SSE）就重拉
  }, [revision])

  const rows = useMemo(() => {
    const sums = new Map<string, Point & { key: string }>()
    for (const point of points) {
      const key = by === 'user' ? point.userName : point.model
      const sum = sums.get(key) ?? { ...point, input: 0, cached: 0, output: 0, runs: 0, key }
      sum.input += point.input
      sum.cached += point.cached
      sum.output += point.output
      sum.runs += point.runs
      sums.set(key, sum)
    }
    return [...sums.values()].toSorted((a, b) => b.output - a.output)
  }, [points, by])

  const totals = useMemo(
    () =>
      points.reduce(
        (sums, point) => ({
          input: sums.input + point.input,
          cached: sums.cached + point.cached,
          output: sums.output + point.output,
          runs: sums.runs + point.runs,
        }),
        { input: 0, cached: 0, output: 0, runs: 0 },
      ),
    [points],
  )
  const reporters = new Set(points.map((point) => point.userId)).size

  const chartDays = useMemo(() => {
    const labels = dayLabels(30)
    const byDay = new Map<string, Map<string, number>>()
    for (const point of points) {
      const key = dayKey(point.day)
      const models = byDay.get(key) ?? new Map<string, number>()
      models.set(point.model, (models.get(point.model) ?? 0) + point.input + point.cached + point.output)
      byDay.set(key, models)
    }
    return labels.map((label) => {
      const models = byDay.get(label)
      if (!models) return { label, values: [0] }
      const top = [...models.entries()].toSorted((a, b) => b[1] - a[1]).slice(0, 3)
      const rest =
        [...models.values()].reduce((sum, each) => sum + each, 0) - top.reduce((sum, [, value]) => sum + value, 0)
      return { label, values: [...top.map(([, value]) => value), rest] }
    })
  }, [points])
  const chartMax = Math.max(1, ...chartDays.map((day) => day.values.reduce((sum, each) => sum + each, 0)))

  const fmt = (n: number) =>
    n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)
  const maxOutput = Math.max(1, ...rows.map((row) => row.output))

  return (
    <div className="flex flex-col gap-3.5">
      <div className="grid grid-cols-5 gap-3.5">
        <Stat label={words.statInput} value={fmt(totals.input)} />
        <Stat
          label={words.statCached}
          value={fmt(totals.cached)}
          sub={totals.input > 0 ? `${Math.round((totals.cached / totals.input) * 100)}%` : undefined}
        />
        <Stat label={words.statOutput} value={fmt(totals.output)} />
        <Stat label={words.statRuns} value={totals.runs.toLocaleString()} sub={words.statRunsSub} />
        <Stat label={words.reportedMembers} value={reporters} sub={words.reportedMembersSub} />
      </div>
      <Card className="p-4">
        <div className="flex items-center gap-2.5">
          <p className="text-sm font-semibold">{words.chartTitle}</p>
          <p className="text-xs text-soft">{words.chartSub}</p>
        </div>
        {points.length === 0 ? (
          <Empty text={words.empty} />
        ) : (
          <BarChart
            days={chartDays}
            colors={[
              'var(--color-series-1)',
              'var(--color-series-2)',
              'var(--color-series-3)',
              'var(--color-series-4)',
            ]}
            max={chartMax}
          />
        )}
      </Card>
      <Card>
        <div className="flex items-center gap-2 px-4 pt-3 pb-2">
          <p className="text-sm font-semibold">{words.detail}</p>
          <span className="flex-1" />
          <Chip pressed={by === 'user'} onClick={() => setBy('user')}>
            {words.byUser}
          </Chip>
          <Chip pressed={by === 'model'} onClick={() => setBy('model')}>
            {words.byModel}
          </Chip>
        </div>
        <div className="px-4 pb-4">
          {rows.length === 0 ? (
            <Empty text={words.empty} />
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs text-muted">
                  <th className="py-2 font-medium">{by === 'user' ? words.byUser : words.byModel}</th>
                  <th className="w-[26%] py-2 font-medium">{words.input}</th>
                  <th className="py-2 text-right font-medium">{words.cached}</th>
                  <th className="py-2 text-right font-medium">{words.output}</th>
                  <th className="py-2 text-right font-medium">{words.runs}</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 20).map((row) => (
                  <tr key={row.key} className="border-b border-line last:border-none">
                    <td className="py-2">
                      <span className="flex items-center gap-2.5">
                        {by === 'user' && <UserAvatar name={row.key} size={22} />}
                        <span className="min-w-0">
                          <b className="block truncate font-medium">{row.key}</b>
                          {by === 'user' && row.botId && <small className="text-xs text-muted">{row.botId}</small>}
                        </span>
                      </span>
                    </td>
                    <td className="py-2">
                      <span className="flex items-center gap-2">
                        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-bubble">
                          <span
                            className="block h-full rounded-full bg-accent"
                            style={{ width: `${(row.input / Math.max(1, rows[0].input)) * 100}%` }}
                          />
                        </span>
                        <span className="w-12 text-right text-soft tabular-nums">{fmt(row.input)}</span>
                      </span>
                    </td>
                    <td className="py-2 text-right text-soft tabular-nums">{fmt(row.cached)}</td>
                    <td className="py-2 text-right">
                      <span className="flex items-center justify-end gap-2">
                        <span className="h-1.5 w-16 overflow-hidden rounded-full bg-bubble">
                          <span
                            className="block h-full rounded-full bg-working"
                            style={{ width: `${(row.output / maxOutput) * 100}%` }}
                          />
                        </span>
                        <span className="w-12 text-right text-soft tabular-nums">{fmt(row.output)}</span>
                      </span>
                    </td>
                    <td className="py-2 text-right text-soft tabular-nums">{row.runs.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>
    </div>
  )
}
