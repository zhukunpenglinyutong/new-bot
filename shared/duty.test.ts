import { afterEach, describe, expect, it } from 'vitest'
import { Duty, isDutyRequest, okrRatio } from './duty'
import { setLanguage } from './language'
import { quarterOf } from './okrCycle'
import { strings } from './strings'

describe('isDutyRequest', () => {
  afterEach(() => setLanguage('zh'))

  it('recognizes the standalone planning request in the selected language', () => {
    const chinese = strings().bot.duty.planStarter
    expect(isDutyRequest(chinese, [], null, null)).toBe(true)
    setLanguage('en')
    expect(isDutyRequest(chinese, [], null, null)).toBe(false)
    expect(isDutyRequest(strings().bot.duty.planStarter, undefined, undefined, undefined)).toBe(true)
  })

  it('leaves messages with attachments, quotes or mini apps in ordinary chat', () => {
    const text = strings().bot.duty.planStarter
    expect(isDutyRequest(text, ['file'], null, null)).toBe(false)
    expect(isDutyRequest(text, [], 1, null)).toBe(false)
    expect(isDutyRequest(text, [], null, 'app')).toBe(false)
  })
})

describe('Duty', () => {
  it('reads a duty saved before OKR mode: its objectives become this quarter’s OKR, each key result keeping its progress', () => {
    const progress = { text: '本周 1/2', ratio: 0.5, verdict: 'onTrack', at: 1 }
    const old = {
      purpose: '让发版不出意外',
      objectives: [
        { id: 'o1', name: '发版稳', keyResults: [{ text: '零回滚', window: '每版', source: '我看', progress }] },
      ],
      outOfScope: ['写新功能：归开发'],
      version: 2,
      reviewRoutineId: 'r1',
    }
    expect(Duty.parse(old)).toEqual({
      purpose: '让发版不出意外',
      responsibilities: [],
      outOfScope: [{ what: '写新功能：归开发', owner: '' }],
      okr: {
        cycle: quarterOf(Date.now()),
        objectives: [
          {
            id: 'o1',
            name: '发版稳',
            keyResults: [{ text: '零回滚', window: '每版', source: '我看', reports: [progress] }],
          },
        ],
      },
      version: 2,
      reviewRoutineId: 'r1',
    })
  })

  it('reads a duty saved before OKR mode with no objectives as one with no OKR', () => {
    expect(Duty.parse({ purpose: '管发版', objectives: [], outOfScope: [], version: 0 }).okr).toBeUndefined()
  })
})

describe('okrRatio', () => {
  it('averages the last report of every key result, one never reported counting as 0', () => {
    const report = (ratio: number) => ({ text: '', ratio, verdict: 'onTrack' as const, at: 0 })
    const keyResult = (ratios: number[]) => ({ text: '', window: '', source: '', reports: ratios.map(report) })
    const okr = {
      cycle: { start: '2026-10-01', end: '2026-12-31' },
      objectives: [{ id: 'o1', name: '', keyResults: [keyResult([0.2, 0.8]), keyResult([])] }],
    }
    expect(okrRatio(okr)).toBe(0.4)
  })
})
