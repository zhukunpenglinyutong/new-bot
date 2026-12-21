import { afterEach, expect, it, vi } from 'vitest'
import type { HarnessEvent } from '../../shared/bridge'
import { pendingDecisions } from '../../shared/decisions'
import { strings } from '../../shared/strings'
import { createDemoBridge } from './demoBridge'

afterEach(() => vi.useRealTimers())

it('shows a real duty card instead of a text reply when planning finishes', async () => {
  vi.useFakeTimers()
  const bridge = createDemoBridge()
  const sent = bridge.send('repo', strings().bot.duty.planStarter, [], null, null)
  expect((await bridge.history('repo')).at(-1)?.kind).toBe('user')
  await vi.runAllTimersAsync()
  await sent
  expect((await bridge.history('repo')).at(-1)).toMatchObject({ kind: 'tool', name: 'propose_duty' })
})

it('never puts up a card when the user stops planning', async () => {
  vi.useFakeTimers()
  const bridge = createDemoBridge()
  bridge.onEvent((event) => {
    if (event.kind === 'busy' && event.busy) void bridge.stopReply(event.botId, event.runId)
  })
  const sent = bridge.send('repo', strings().bot.duty.planStarter, [], null, null)
  await vi.runAllTimersAsync()
  await sent
  expect((await bridge.history('repo')).at(-1)?.kind).toBe('user')
})

it('agrees to a first duty without adding a weekly review or promising to track key results', async () => {
  vi.useFakeTimers()
  const bridge = createDemoBridge()
  const before = await bridge.panel('repo')
  const sent = bridge.send('repo', strings().bot.duty.planStarter, [], null, null)
  await vi.runAllTimersAsync()
  await sent
  const [{ ask }] = pendingDecisions(await bridge.history('repo'), Date.now())
  if (ask.kind !== 'duty') throw new Error('expected a duty card')
  await bridge.answerDutyOffer('repo', ask.offer.offer, true, ask.offer.isReviewOn)
  const after = await bridge.panel('repo')
  expect(after.duty.version).toBe(1)
  expect(after.duty.reviewRoutineId).toBeUndefined()
  expect(after.routines).toEqual(before.routines)
  expect((await bridge.history('repo')).at(-1)).toMatchObject({
    kind: 'bot',
    text: expect.not.stringContaining('指标'),
  })
})

it('answers a message with the user entry, busy, a fixed reply and idle, in that order', async () => {
  vi.useFakeTimers()
  const bridge = createDemoBridge()
  const events: HarnessEvent[] = []
  bridge.onEvent((event) => events.push(event))

  const sent = bridge.send('ideas', '记一下', [], null, null)
  await vi.runAllTimersAsync()
  await sent

  expect(
    events.flatMap((event): (string | boolean)[] => {
      if (event.kind === 'entry') return [event.entry.kind]
      return event.kind === 'busy' ? [event.busy] : []
    }),
  ).toEqual(['user', true, 'bot', false])
  expect((await bridge.history('ideas')).at(-1)).toMatchObject({ kind: 'bot', text: expect.stringContaining('收到') })
})

it('reports the demo turn to debug mode as it goes, ending once the reply is in', async () => {
  vi.useFakeTimers()
  const bridge = createDemoBridge()
  const traces: HarnessEvent[] = []
  bridge.onEvent((event) => event.kind === 'trace' && traces.push(event))

  const sent = bridge.send('ideas', '记一下', [], null, null)
  await vi.runAllTimersAsync()
  await sent

  expect(traces.at(-1)).toMatchObject({ trace: { id: 'ideas', finishReason: 'stop', steps: [{}, {}] } })
})

it('refreshes the selected bot’s debug context on save, switching models, and clearing before a message is sent', async () => {
  const bridge = createDemoBridge()
  const contexts: HarnessEvent[] = []
  bridge.onEvent((event) => {
    if (event.kind === 'context') contexts.push(event)
  })
  const saved = '用表格比较选项'
  await bridge.setCustomPrompt('repo', saved)
  expect(contexts.at(-1)).toMatchObject({
    botId: 'repo',
    context: { sections: expect.arrayContaining([{ heading: '自定义提示词', text: saved }]) },
  })
  await bridge.setBotModel('repo', 'chat', { accountId: 'deepseek', model: 'deepseek-pro' })
  expect(contexts.at(-1)).toMatchObject({ botId: 'repo', context: { model: 'deepseek-pro' } })
  await bridge.setCustomPrompt('repo', '')
  expect(contexts.at(-1)).toEqual({ kind: 'context', botId: 'repo', context: await bridge.context('repo') })
  expect(JSON.stringify(contexts.at(-1))).not.toContain(saved)
})
