// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'
import { answerDutyOffer } from './duty'
import { dutyTools } from './dutyTools'
import { createStore, type Store } from './store'

let store: Store

beforeEach(() => {
  store = createStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'duty-tools-')), 'data', 'app.db'))
  store.syncRoster([{ id: 'writer', name: '公众号运营' }])
  vi.setSystemTime(new Date('2026-12-07T12:00:00+08:00'))
  return () => vi.useRealTimers()
})

const tools = (isOkrOn: boolean) => dutyTools({ botId: 'writer', store, emit: vi.fn(), isOkrOn })
const OPTIONS = { toolCallId: 't', messages: [], context: {} }
const DUTY = {
  purpose: '让公众号每周稳定更新',
  responsibilities: [{ when: '每周二', what: '交一篇成稿', how: '先给用户审' }],
  outOfScope: [],
  changes: [], // the tool's input schema fills this in; a direct call does not parse
}
const OBJECTIVES = [
  { name: '公众号每周稳定更新', keyResults: [{ text: '每周 2 篇成稿', window: '每周', source: '我自己数' }] },
]

async function propose(okr: { start?: string; end?: string }) {
  const offer = await tools(true).propose_duty?.execute?.({ ...DUTY, okr: { ...okr, objectives: OBJECTIVES } }, OPTIONS)
  store.append('writer', { kind: 'tool', name: 'propose_duty', input: {}, output: offer })
  return offer
}

it('gives report_progress only while OKR mode is on', () => {
  expect(Object.keys(tools(false))).toEqual(['propose_duty'])
  expect(Object.keys(tools(true))).toEqual(['propose_duty', 'report_progress'])
})

it('sets an OKR for the quarter it is drafted in when no dates are given', async () => {
  expect((await propose({})).plan.okr.cycle).toEqual({ start: '2026-10-01', end: '2026-12-31' })
})

it('takes a month or any span from two weeks to half a year, and refuses one outside it', async () => {
  expect((await propose({ start: '2026-12-01', end: '2026-12-31' })).plan.okr.cycle.end).toBe('2026-12-31')
  await expect(propose({ start: '2026-12-01', end: '2026-12-10' })).rejects.toThrow('14 天到 184 天')
  await expect(propose({ start: '2026-12-31', end: '2026-12-01' })).rejects.toThrow('end 不能早于 start')
  await expect(propose({ start: '2026-12-01' })).rejects.toThrow('一起填')
  await expect(propose({ start: '2026-10-01', end: '2026-11-30' })).rejects.toThrow('已经过去了')
})

it('keeps the cycle of an OKR still under way when a change gives no dates', async () => {
  answerDutyOffer(
    store,
    vi.fn(),
    'writer',
    (await propose({ start: '2026-12-01', end: '2026-12-31' })).offer,
    true,
    false,
  )
  expect((await propose({})).plan.okr.cycle).toEqual({ start: '2026-12-01', end: '2026-12-31' })
})

it('appends a report to a key result, the latest last', async () => {
  const offer = await propose({})
  answerDutyOffer(store, vi.fn(), 'writer', offer.offer, true, false)
  const objectiveId = store.get().bots.writer.duty.okr?.objectives[0]?.id
  const report = { objectiveId, keyResult: 1, ratio: 0.5, verdict: 'atRisk' }
  await tools(true).report_progress?.execute?.({ ...report, text: '本周 1/2', note: '周四断更' }, OPTIONS)
  await tools(true).report_progress?.execute?.({ ...report, text: '本周 2/2', ratio: 1, verdict: 'onTrack' }, OPTIONS)
  const [first, second] = store.get().bots.writer.duty.okr?.objectives[0]?.keyResults[0]?.reports ?? []
  expect([first?.text, first?.note, second?.text, second?.verdict]).toEqual([
    '本周 1/2',
    '周四断更',
    '本周 2/2',
    'onTrack',
  ])
})

it('refuses a report once the OKR has ended', async () => {
  answerDutyOffer(store, vi.fn(), 'writer', (await propose({})).offer, true, false)
  const objectiveId = store.get().bots.writer.duty.okr?.objectives[0]?.id
  vi.setSystemTime(new Date('2027-01-02T12:00:00+08:00'))
  const report = { objectiveId, keyResult: 1, text: '本周 2/2', ratio: 1, verdict: 'met' }
  await expect(tools(true).report_progress?.execute?.(report, OPTIONS)).rejects.toThrow('已经到期')
})
