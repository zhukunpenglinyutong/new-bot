// @vitest-environment node
import { MockLanguageModelV4 } from 'ai/test'
import { expect, it, vi } from 'vitest'
import { createStore } from './store'
import { createReportReviewer } from './reviewRoutineReports'

function setup(text = '[{"seq":2,"unchanged":true},{"seq":4,"unchanged":false}]') {
  const store = createStore(':memory:')
  store.syncRoster([{ id: 'chief', name: 'CEO' }])
  for (const taskId of ['t1', 't2']) {
    store.saveTask({
      id: taskId,
      botId: 'chief',
      requestedBy: 'chief',
      title: '巡检',
      source: { kind: 'routine', routineId: 'r1' },
      status: 'done',
      statusText: '',
      createdAt: 1,
    })
    store.append('chief', {
      kind: 'task-result',
      title: '巡检',
      taskId,
      status: 'done',
      text: '查了五个仓库，状态无变化。',
    })
    store.append('chief', { kind: 'bot', text: '本轮无变化，已核对五个仓库。' })
  }
  store.append('chief', { kind: 'user', text: '无关的私密消息' })
  const emit = vi.fn()
  const model = new MockLanguageModelV4({
    doGenerate: {
      content: [{ type: 'text', text }],
      finishReason: { unified: 'stop', raw: undefined },
      usage: {
        inputTokens: { total: 6, noCache: 6, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 3, text: 3, reasoning: undefined },
      },
      warnings: [],
    },
  })
  const review = createReportReviewer(
    store,
    () => model,
    () => 30,
    emit,
  )
  return { store, model, review, emit }
}

it('uses just the requested reports once and caches both answers outside the original entries', async () => {
  const { store, model, review, emit } = setup()
  const before = store.range('chief', 1)
  expect(store.history('chief')[1]).toMatchObject({ routineReport: { kind: 'review' } })
  expect(model.doGenerateCalls).toHaveLength(0)
  await review('chief', [2, 4])
  const history = store.history('chief')
  expect(history[1]).toMatchObject({ routineReport: { kind: 'unchanged' } })
  expect(history[3]).toMatchObject({ routineReport: { kind: 'kept' } })
  expect(emit).toHaveBeenCalledWith({
    kind: 'routine-reviews',
    botId: 'chief',
    reviews: [
      { taskId: 't1', replySeq: 2, isUnchanged: true },
      { taskId: 't2', replySeq: 4, isUnchanged: false },
    ],
  })
  expect(JSON.stringify(model.doGenerateCalls[0].prompt)).not.toContain('无关的私密消息')
  expect(store.range('chief', 1)).toEqual(before)
  expect(store.usageRuns(0)).toMatchObject([{ botId: 'chief', input: 6, output: 3 }])
  await expect(review('chief', [2, 4])).rejects.toThrow()
  expect(model.doGenerateCalls).toHaveLength(1)
  store.close()
})

it.each(['not JSON', '[]', '[{"seq":4,"unchanged":true},{"seq":2,"unchanged":true}]'])(
  'keeps all reports visible and retryable when a review is incomplete: %s',
  async (text) => {
    const { store, review, emit } = setup(text)
    await expect(review('chief', [2, 4])).rejects.toThrow()
    expect(store.history('chief')[1]).toMatchObject({ routineReport: { kind: 'review' } })
    expect(emit).not.toHaveBeenCalled()
    store.close()
  },
)

it('never submits deleted replies or ordinary messages for review', async () => {
  const { store, model, review } = setup()
  store.deleteMessages('chief', [2])
  await expect(review('chief', [2, 4])).rejects.toThrow()
  await expect(review('chief', [5])).rejects.toThrow()
  expect(model.doGenerateCalls).toHaveLength(0)
  store.close()
})

it('ignores the whole result if one reply was deleted during the model call', async () => {
  const { store, review, emit } = setup()
  const pending = review('chief', [2, 4])
  store.deleteMessages('chief', [4])
  await expect(pending).rejects.toThrow()
  expect(store.task('t1')).not.toHaveProperty('reportReview')
  expect(emit).not.toHaveBeenCalled()
  store.close()
})

it('charges for one review when a request is repeated before it finishes', async () => {
  const { store, model, review } = setup()
  const pending = review('chief', [2, 4])
  await expect(review('chief', [2, 4])).rejects.toThrow()
  await pending
  expect(model.doGenerateCalls).toHaveLength(1)
  store.close()
})
