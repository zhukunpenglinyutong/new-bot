import { describe, expect, it } from 'vitest'
import { MAIN_BOT, newBotId, secretary } from '../../shared/bot'
import { Guide, GUIDE_TASKS, minutesLeft, nextTask, taskBotOf, tookLabel, withDone, withSeenTab } from './guideState'

const STARTED = Date.UTC(2026, 11, 7)
const fresh: Guide = { startedAt: STARTED, done: [], seenTabs: [], isGraduated: false, hasOpenedRepository: false }

describe('Guide', () => {
  it('starts a guide with nothing done when nothing was stored', () => {
    const guide = Guide.parse(undefined)
    expect(guide).toMatchObject({ done: [], seenTabs: [], isGraduated: false })
    expect(guide.startedAt).toBeGreaterThan(0)
  })

  it('keeps visits to the remaining tabs when upgrading from the separate mini apps tab', () => {
    expect(Guide.parse({ ...fresh, seenTabs: ['feed', 'miniApps', 'abilities'] }).seenTabs).toEqual([
      'feed',
      'abilities',
    ])
  })

  it('keeps credit for changing the theme when it is replaced by visiting usage', () => {
    const guide = Guide.parse({ ...fresh, done: ['hello', 'theme', 'panel'] })
    expect(guide.done).toEqual(['hello', 'usage', 'panel'])
  })

  it('counts the old and new task together only once', () => {
    expect(Guide.parse({ ...fresh, done: ['theme', 'usage'] }).done).toEqual(['usage'])
  })

  it('keeps what was done when another field is stale', () => {
    expect(Guide.parse({ startedAt: STARTED, done: ['hello'], seenTabs: 'feed', isGraduated: false })).toEqual({
      ...fresh,
      done: ['hello'],
    })
  })
})

describe('withDone', () => {
  it('adds a task once, in the order they were done', () => {
    const guide = withDone(withDone(withDone(fresh, 'hire'), 'hello'), 'hire')
    expect(guide.done).toEqual(['hire', 'hello'])
  })
})

describe('withSeenTab', () => {
  it('finishes the panel task once all four tabs were seen', () => {
    const guide = withSeenTab(withSeenTab(withSeenTab(fresh, 'feed'), 'abilities'), 'library')
    expect(guide.done).toEqual([])
    expect(withSeenTab(guide, 'custom').done).toEqual(['panel'])
  })

  it('counts a tab seen twice once', () => {
    expect(withSeenTab(withSeenTab(fresh, 'feed'), 'feed').seenTabs).toEqual(['feed'])
  })
})

describe('nextTask', () => {
  it('is the first task in the list not done yet, whatever order they were done in', () => {
    expect(nextTask(withDone(withDone(fresh, 'island'), 'hello'))).toBe('hire')
  })

  it('is nothing once all are done', () => {
    expect(nextTask(GUIDE_TASKS.reduce(withDone, fresh))).toBeUndefined()
  })

  it('leaves usage as the last task for a user who had not changed the theme', () => {
    const guide = Guide.parse({ ...fresh, done: ['hello', 'island', 'hire', 'section', 'routine', 'panel'] })
    expect(nextTask(guide)).toBe('usage')
  })
})

describe('minutesLeft', () => {
  it('rounds the seconds of the tasks not done up to whole minutes', () => {
    expect(minutesLeft(fresh)).toBe(3)
    expect(minutesLeft(GUIDE_TASKS.slice(0, 6).reduce(withDone, fresh))).toBe(1)
  })
})

describe('taskBotOf', () => {
  it('is the newest bot made since the guide started', () => {
    const before = { ...secretary(), id: newBotIdAt(STARTED - 1000) }
    const first = { ...secretary(), id: newBotIdAt(STARTED + 1000) }
    const second = { ...secretary(), id: newBotIdAt(STARTED + 2000) }
    expect(taskBotOf(fresh, [MAIN_BOT, before, second, first])).toBe(second.id)
  })

  it('falls back on the secretary, then the main bot', () => {
    expect(taskBotOf(fresh, [MAIN_BOT, secretary()])).toBe('secretary')
    expect(taskBotOf(fresh, [MAIN_BOT])).toBe(MAIN_BOT.id)
  })
})

describe('tookLabel', () => {
  it('says seconds under a minute, minutes and seconds under an hour, then hours, then days', () => {
    expect(tookLabel(42_000)).toBe('42 秒')
    expect(tookLabel(168_000)).toBe('2 分 48 秒')
    expect(tookLabel(2 * 3_600_000 + 5 * 60_000)).toBe('2 小时 5 分')
    expect(tookLabel(3 * 86_400_000 + 1000)).toBe('3 天')
  })
})

function newBotIdAt(at: number) {
  const id = newBotId()
  return `b${at.toString(36)}${id.slice(-4)}`
}
