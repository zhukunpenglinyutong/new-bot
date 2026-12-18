import type { UsageRun } from '../harness/types'
import { USAGE_ROWS_MAX } from '../shared/platform/requests'
import { calendarDate, calendarDay } from '../shared/timezone'

/** 自愿用量上报（默认关）：一天一次，只发按天/bot/模型的汇总，明细不出本机。 */

const DAY_MS = 24 * 3_600_000
// the same thirty days the settings usage page shows: every report sends each day's running total again, and the platform keeps the larger of what it has and what arrives
const USAGE_REPORT_DAYS = 30

export interface UsageRow {
  day: string
  botId: string
  model: string
  input: number
  cached: number
  output: number
  runs: number
}

/** Folds calls into ledger rows: one row per day on the app calendar, per bot and model, holding that day's running total so far. */
export function usageRowsOf(runs: UsageRun[], now: number): UsageRow[] {
  const firstDay = calendarDay(now) - USAGE_REPORT_DAYS + 1
  const folded = new Map<string, UsageRow>()
  for (const run of runs) {
    const day = calendarDate(run.at)
    if (calendarDay(run.at) < firstDay) continue
    const key = `${day}|${run.botId}|${run.model}`
    const row = folded.get(key) ?? { day, botId: run.botId, model: run.model, input: 0, cached: 0, output: 0, runs: 0 }
    row.input += run.input
    row.cached += run.cached
    row.output += run.output
    row.runs += 1
    folded.set(key, row)
  }
  return [...folded.values()]
}

/** A report still counts every call from here on: the day before the oldest day in the window, a day of margin for the calendar. */
export const usageReportSince = (now: number) => (calendarDay(now) - USAGE_REPORT_DAYS) * DAY_MS

export function createUsageReporter(options: { rows: () => UsageRow[]; send: (rows: UsageRow[]) => Promise<void> }) {
  let timer: ReturnType<typeof setInterval> | null = null
  const report = async () => {
    const rows = options.rows()
    try {
      // the platform takes at most USAGE_ROWS_MAX rows a request: a longer report goes out in several, each holding whole days' totals, so any of them may be sent again
      for (let at = 0; at < rows.length; at += USAGE_ROWS_MAX) await options.send(rows.slice(at, at + USAGE_ROWS_MAX))
    } catch {
      /* 上报失败下次再试 */
    }
  }
  const stop = () => {
    if (timer) clearInterval(timer)
    timer = null
  }
  return {
    start: () => {
      stop()
      timer = setInterval(() => void report(), DAY_MS)
      void report()
    },
    stop,
  }
}
