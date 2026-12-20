// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'
import type { HarnessEvent } from '../shared/bridge'
import type { DutyOffer } from '../shared/duty'
import { answerDutyOffer, dutyRules, dutyText, offerDuty, setReview, welcome } from './duty'
import { createStore, type Store } from './store'

let store: Store
let emit: (event: HarnessEvent) => void

beforeEach(() => {
  store = createStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'duty-')), 'data', 'app.db'))
  store.syncRoster([
    { id: 'chief', name: 'CEO' },
    { id: 'writer', name: '公众号运营' },
  ])
  emit = vi.fn()
})

const POSTS = { text: '每周 2 篇成稿交用户审', window: '每周', source: '我自己数' }
const READS = { text: '平均阅读 1000', window: '到 12/31', source: '用户周一发截图', ask: '每周一发后台截图' }
const Q4 = { start: '2026-10-01', end: '2026-12-31' }
const okrOf = (keyResults = [POSTS], cycle = Q4) => ({
  cycle,
  objectives: [{ name: '公众号每周稳定更新', keyResults }],
})
const plan = (okr?: ReturnType<typeof okrOf>) => ({
  purpose: '让公众号每周稳定更新',
  responsibilities: [{ when: '每周二', what: '交一篇成稿', how: '先给用户审，用户点头才发' }],
  outOfScope: [{ what: '花钱投放', owner: '用户自己' }],
  okr,
})

/** Shows a card in the writer's chat, the way propose_duty records it. */
function propose(offer: DutyOffer, chat = 'writer') {
  store.append(chat, { kind: 'tool', name: 'propose_duty', input: {}, output: { ...offer, note: '' } })
  return offer
}

const agree = (offer: DutyOffer, isReviewOn = false, chat = 'writer') =>
  answerDutyOffer(store, emit, chat, offer.offer, true, isReviewOn)

it('makes the agreed card the next version of the duty', () => {
  const offer = propose(offerDuty(store, 'writer', plan(), [], false))
  expect(agree(offer)).toEqual({ kind: 'duty-answer', offer: offer.offer, botId: 'writer', isAccepted: true })
  const { duty } = store.get().bots.writer
  const { purpose, responsibilities, outOfScope } = plan()
  expect(duty).toMatchObject({ version: 1, purpose, responsibilities, outOfScope })
  expect(emit).toHaveBeenCalledWith({ kind: 'duty', botId: 'writer', duty })
})

it('leaves the duty as it was when the card is turned down', () => {
  const offer = propose(offerDuty(store, 'writer', plan(), [], true))
  expect(answerDutyOffer(store, emit, 'writer', offer.offer, false, true)).toMatchObject({ isAccepted: false })
  expect(store.get().bots.writer.duty.version).toBe(0)
  expect(store.get().bots.writer.routines).toEqual([])
})

it('keeps the OKR the duty has when a card proposes none, and leaves it off the card', () => {
  agree(propose(offerDuty(store, 'writer', plan(okrOf()), [], false)))
  const { okr } = store.get().bots.writer.duty
  const offer = offerDuty(store, 'writer', plan(), [], false)
  expect(offer.plan.okr).toBeUndefined()
  agree(propose(offer))
  expect(store.get().bots.writer.duty).toMatchObject({ version: 2, okr })
})

it('keeps the id of an objective a new card names the same, and the reports of key results it words the same', () => {
  agree(propose(offerDuty(store, 'writer', plan(okrOf()), [], false)))
  const { duty } = store.get().bots.writer
  const [objective] = duty.okr?.objectives ?? []
  const report = { text: '本周 1/2', ratio: 0.5, verdict: 'onTrack' as const, at: 1 }
  const reported = { ...objective, keyResults: [{ ...POSTS, reports: [report] }] }
  store.updateBot('writer', { duty: { ...duty, okr: { cycle: Q4, objectives: [reported] } } })
  const next = offerDuty(store, 'writer', plan(okrOf([POSTS, READS])), [], false)
  expect(next.plan.okr?.objectives[0]?.id).toBe(objective?.id)
  agree(propose(next))
  expect(store.get().bots.writer.duty.okr?.objectives[0]?.keyResults).toEqual([
    { ...POSTS, reports: [report] },
    { ...READS, reports: [] },
  ])
})

it('starts every key result afresh in a new cycle', () => {
  agree(propose(offerDuty(store, 'writer', plan(okrOf()), [], false)))
  const { duty } = store.get().bots.writer
  const report = { text: '本周 2/2', ratio: 1, verdict: 'met' as const, at: 1 }
  const objectives = (duty.okr?.objectives ?? []).map((objective) => ({
    ...objective,
    keyResults: [{ ...POSTS, reports: [report] }],
  }))
  store.updateBot('writer', { duty: { ...duty, okr: { cycle: Q4, objectives } } })
  agree(
    propose(offerDuty(store, 'writer', plan(okrOf([POSTS], { start: '2027-01-01', end: '2027-03-31' })), [], false)),
  )
  expect(store.get().bots.writer.duty.okr?.objectives[0]?.keyResults[0]?.reports).toEqual([])
})

it('refuses a card a newer one for the same bot replaced', () => {
  const older = propose(offerDuty(store, 'writer', plan(), [], false))
  propose(offerDuty(store, 'writer', plan(), [], false))
  expect(() => agree(older)).toThrow('替代')
})

it('only accepts the last card in chat order for each bot even when the clock goes backwards', () => {
  const older = offerDuty(store, 'writer', plan(), [], false)
  const latest = offerDuty(store, 'writer', { ...plan(), purpose: '新版职责' }, [], false)
  const other = offerDuty(store, 'chief', plan(), [], false)
  const clock = vi.spyOn(Date, 'now').mockReturnValueOnce(3000).mockReturnValueOnce(2000).mockReturnValueOnce(1000)
  for (const card of [older, latest, other]) propose(card, 'chief')
  clock.mockRestore()
  expect(store.decisions('chief').map(({ seq }) => seq)).toEqual([2, 3])
  expect(() => agree(older, false, 'chief')).toThrow('替代')
  expect(emit).not.toHaveBeenCalled()
  store.append('chief', agree(latest, false, 'chief'))
  expect(store.get().bots.writer.duty).toMatchObject({ version: 1, purpose: '新版职责' })
  expect(store.decisions('chief').map(({ seq }) => seq)).toEqual([3])
})

it('rejects a stale click on an ignored duty card until the user undoes the ignore', () => {
  const card = propose(offerDuty(store, 'writer', plan(okrOf()), [], true))
  store.append('writer', { kind: 'ask-ignored', ask: 1 })
  expect(() => agree(card, true)).toThrow('不等你决定')
  expect(store.get().bots.writer).toMatchObject({ duty: { version: 0 }, routines: [] })
  expect(emit).not.toHaveBeenCalled()
  store.unignoreAsk('writer', 1)
  store.append('writer', agree(card, true))
  expect(store.get().bots.writer.duty.version).toBe(1)
  expect(store.get().bots.writer.routines).toHaveLength(1)
  expect(store.decisions('writer')).toEqual([])
})

it('refuses a card answered already', () => {
  const offer = propose(offerDuty(store, 'writer', plan(), [], false))
  store.append('writer', agree(offer))
  expect(() => agree(offer)).toThrow('答复过')
})

it('refuses a card made before another version was agreed in another chat', () => {
  const fromWriter = propose(offerDuty(store, 'writer', plan(), [], false))
  agree(propose(offerDuty(store, 'writer', plan(), [], false), 'chief'), false, 'chief')
  expect(store.decisionCount('writer')).toBe(0)
  expect(() => agree(fromWriter)).toThrow('作废')
})

it('makes the weekly review a Monday 9:00 routine the first time it is turned on, and pauses it after', () => {
  agree(propose(offerDuty(store, 'writer', plan(), [], true)), true)
  const [routine] = store.get().bots.writer.routines
  expect(routine).toMatchObject({ cron: '0 9 * * 1', isEnabled: true })
  expect(store.get().bots.writer.duty.reviewRoutineId).toBe(routine?.id)
  setReview(store, emit, 'writer', false)
  setReview(store, emit, 'writer', true)
  setReview(store, emit, 'writer', false)
  expect(store.get().bots.writer.routines).toEqual([{ ...routine, isEnabled: false, enabledAt: expect.any(Number) }])
})

it('greets a new bot by asking what to take care of, quoting the one line it was made with', () => {
  store.updateBot('writer', { duty: { ...store.get().bots.writer.duty, purpose: '运营公众号' } })
  const entry = welcome(store, 'writer')
  expect(entry.kind === 'bot' && entry.text).toContain('「运营公众号」')
  expect(store.history('writer')).toEqual([entry])
})

it('drafts a first duty from prior work and asks only for missing essentials in chat', () => {
  const bot = store.get().bots.writer
  const text = dutyText(bot, true, false)
  expect(text).toContain('search_history')
  expect(text).toContain('read_history')
  expect(text).toContain('直接调用 propose_duty')
  expect(text).toContain('只问一个')
  expect(text).not.toContain('问用户为什么要你')
  expect(dutyText(bot, false, false)).toBe('职责还没和用户定下来。')
})

it('distinguishes a successful duty proposal from a written draft and from an accepted duty', () => {
  const rules = dutyRules(false).join('\n')
  expect(rules).toContain('propose_duty 成功返回')
  expect(rules).toContain('用户点了「定下来」才算')
})

it('lists an agreed duty with what the bot does and whose the rest is, without its OKR while OKR mode is off', () => {
  agree(propose(offerDuty(store, 'writer', plan(okrOf()), [], false)))
  const text = dutyText(store.get().bots.writer, true, false)
  expect(text).toContain('第 1 版')
  expect(text).toContain('- 每周二：交一篇成稿（先给用户审，用户点头才发）')
  expect(text).toContain('不归你管：花钱投放，归用户自己')
  expect(text).not.toContain('OKR')
})

it('lists the OKR with each key result, how far it has come, and whether the review runs, while OKR mode is on', () => {
  vi.setSystemTime(new Date('2026-12-07T12:00:00+08:00'))
  agree(propose(offerDuty(store, 'writer', plan(okrOf()), [], true)), true)
  const text = dutyText(store.get().bots.writer, true, true)
  vi.useRealTimers()
  expect(text).toContain('OKR，2026 Q4（2026-10-01 到 2026-12-31）：')
  expect(text).toContain('  KR1. 每周 2 篇成稿交用户审（每周；数来自：我自己数）—— 还没报过进度')
  expect(text).toContain('每周复盘：开着')
})

it('tells a chat its OKR has ended, with how to set the next one', () => {
  vi.setSystemTime(new Date('2027-01-05T12:00:00+08:00'))
  agree(propose(offerDuty(store, 'writer', plan(okrOf()), [], false)))
  const text = dutyText(store.get().bots.writer, true, true)
  vi.useRealTimers()
  expect(text).toContain('2026 Q4（2026-10-01 到 2026-12-31）的 OKR 已经到期。')
  expect(text).toContain('propose_duty 出卡')
})

it('keeps the reports of an OKR whose end moves, as long as it starts the same day', () => {
  agree(propose(offerDuty(store, 'writer', plan(okrOf()), [], false)))
  const { duty } = store.get().bots.writer
  const report = { text: '本周 2/2', ratio: 1, verdict: 'met' as const, at: 1 }
  const objectives = (duty.okr?.objectives ?? []).map((objective) => ({
    ...objective,
    keyResults: [{ ...POSTS, reports: [report] }],
  }))
  store.updateBot('writer', { duty: { ...duty, okr: { cycle: Q4, objectives } } })
  agree(propose(offerDuty(store, 'writer', plan(okrOf([POSTS], { ...Q4, end: '2027-01-15' })), [], false)))
  expect(store.get().bots.writer.duty.okr?.objectives[0]?.keyResults[0]?.reports).toEqual([report])
})

it('leaves the weekly review as it is when a card is answered while OKR mode is off', () => {
  setReview(store, emit, 'writer', true)
  const offer = propose(offerDuty(store, 'writer', plan(), [], false))
  answerDutyOffer(store, emit, 'writer', offer.offer, true, undefined)
  expect(store.get().bots.writer.routines[0]?.isEnabled).toBe(true)
})

it('asks the chat to fill in what the bot does when an agreed duty has none, as one moved over from objectives', () => {
  store.updateBot('writer', { duty: { ...store.get().bots.writer.duty, purpose: '运营公众号', version: 1 } })
  expect(dutyText(store.get().bots.writer, true, false)).toContain('你负责哪几件事还没写进职责')
  expect(dutyText(store.get().bots.writer, false, false)).not.toContain('还没写进职责')
})
