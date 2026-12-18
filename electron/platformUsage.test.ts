// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import type { UsageRun } from '../harness/types'
import { createUsageReporter, type UsageRow, usageReportSince, usageRowsOf } from './platformUsage'

const run = (at: string, botId: string, model: string, input: number): UsageRun => ({
  at: Date.parse(at),
  runId: `r-${at}-${botId}`,
  transcriptId: botId, // a chat's transcript is named after its bot
  botId,
  model,
  input,
  cached: 0,
  output: input / 10,
})

const DAY_MS = 24 * 3_600_000
const LONG_REPORT: UsageRow[] = Array.from({ length: 1_200 }, (_, index) => ({
  day: '2026-12-17',
  botId: `bot-${index}`,
  model: 'deepseek-chat',
  input: 1,
  cached: 0,
  output: 1,
  runs: 1,
}))

afterEach(() => vi.useRealTimers())

it('puts a run on the day of the app calendar, not on the UTC date', () => {
  const beforeMidnightUtc = '2026-12-16T17:00:00.000Z' // 1 am on the 17th in Asia/Shanghai
  const [row] = usageRowsOf(
    [run(beforeMidnightUtc, 'chief', 'deepseek-chat', 100)],
    Date.parse('2026-12-17T04:00:00.000Z'),
  )
  expect(row).toMatchObject({ day: '2026-12-17', input: 100 })
})

it('keeps the bot of a chat run, the same as the bot of a task run', () => {
  const at = '2026-12-17T01:00:00.000Z'
  const rows = usageRowsOf(
    [run(at, 'chief', 'deepseek-chat', 100), run(at, 'scout', 'deepseek-chat', 300)],
    Date.parse(at),
  )
  expect(rows.map(({ botId }) => botId)).toEqual(['chief', 'scout'])
})

it('sums a day into one running total per bot and model, so a day told again is the same day', () => {
  const now = Date.parse('2026-12-17T12:00:00.000Z')
  const morning = [
    run('2026-12-17T01:00:00.000Z', 'chief', 'deepseek-chat', 100),
    run('2026-12-17T02:00:00.000Z', 'chief', 'deepseek-chat', 50),
  ]
  expect(usageRowsOf(morning, now)).toEqual([
    { day: '2026-12-17', botId: 'chief', model: 'deepseek-chat', input: 150, cached: 0, output: 15, runs: 2 },
  ])
  const evening = [...morning, run('2026-12-17T11:00:00.000Z', 'chief', 'deepseek-chat', 25)]
  expect(usageRowsOf(evening, now)).toEqual([
    { day: '2026-12-17', botId: 'chief', model: 'deepseek-chat', input: 175, cached: 0, output: 17.5, runs: 3 },
  ])
})

it('reports the last thirty days and no further back', () => {
  const now = Date.parse('2026-12-30T12:00:00.000Z')
  const inside = run('2026-12-01T02:00:00.000Z', 'chief', 'deepseek-chat', 100) // the 30th day counted back
  const outside = run('2026-11-30T02:00:00.000Z', 'chief', 'deepseek-chat', 100)
  expect(usageRowsOf([outside, inside], now).map((row) => row.day)).toEqual(['2026-12-01'])
  // the fetch starts before the first reported day does on the app calendar; the fold is what leaves the older day out
  expect(usageReportSince(now)).toBe(Date.parse('2026-11-30T00:00:00.000Z'))
  expect(usageReportSince(now)).toBeLessThan(inside.at)
})

it('sends a long report in batches the platform accepts', async () => {
  const send = vi.fn(async (_rows: UsageRow[]) => undefined)
  const reporter = createUsageReporter({ rows: () => LONG_REPORT, send })
  reporter.start()
  await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(3))
  expect(send.mock.calls.map(([batch]) => batch.length)).toEqual([500, 500, 200])
  reporter.stop()
})

it('tries the whole report again the next day after a failed one', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const send = vi.fn(async (_rows: UsageRow[]) => undefined).mockRejectedValueOnce(new Error('offline'))
  const reporter = createUsageReporter({ rows: () => LONG_REPORT, send })
  reporter.start()
  await vi.advanceTimersByTimeAsync(0)
  expect(send).toHaveBeenCalledTimes(1) // the first batch failed, so the rest of that report was not sent
  await vi.advanceTimersByTimeAsync(DAY_MS)
  expect(send.mock.calls.map(([batch]) => batch.length)).toEqual([500, 500, 500, 200])
  reporter.stop()
})
