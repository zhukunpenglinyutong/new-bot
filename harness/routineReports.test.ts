// @vitest-environment node
import { expect, it } from 'vitest'
import { createStore } from './store'
import { isUnchangedReport, withRoutineReport } from './routineReports'

const empty = '本轮没有新增 issue，也没有状态变化，属于空轮；按规则不打扰你，明细已写入报告文件。下一轮 16:00。'
const quiet = '本轮没有新增，也没有变化，属于空轮，按规则我不在聊天里发这条汇报。明细已写入报告文件，下一轮在 20:00。'

it.each([
  empty,
  quiet,
  '本轮无变化。',
  '本轮巡检：没有新增 issue，状态无变化。',
  'No changes.',
  'No new issues or status changes. Next check at 20:00.',
])('recognizes a complete no-change report: %s', (text) => expect(isUnchangedReport(text)).toBe(true))

it.each([
  '本轮没有新增 issue，也没有状态变化（属于空轮），按规则不打扰你。另有两轮漏跑，已补查。',
  '本轮无新增 issue、无状态变化。唯一动静是评论已发出。',
  '新增 0 条，无需你决定。建议等 v0.7.1 发布后再复测。',
  '无变化，数据不全。',
  '无变化？',
  'No changes. Failed to reach one repository.',
  '没有新增，但昨天的工单已关闭',
  '下一轮 18:00。',
  '检查完成。',
  '无变化。[报告](app:123)',
  '没有新增 issue',
  '',
])('leaves incomplete or mixed conclusions alone: %s', (text) => expect(isUnchangedReport(text)).toBe(false))

function oldReport(conclusion: string, reply: string) {
  const store = createStore(':memory:')
  store.saveTask({
    id: 't1',
    botId: 'chief',
    requestedBy: 'chief',
    title: '巡检',
    source: { kind: 'routine', routineId: 'r1' },
    status: 'done',
    statusText: '',
    createdAt: 1,
  })
  store.append('chief', { kind: 'task-result', title: '巡检', taskId: 't1', status: 'done', text: conclusion })
  store.append('chief', { kind: 'bot', text: reply })
  const history = store.history('chief')
  const raw = store.range('chief', 1)
  store.close()
  return { history, raw }
}

it('recovers the identity of an old routine from the task without rewriting the transcript', () => {
  const { history, raw } = oldReport(empty, quiet)
  expect(history[1]).toMatchObject({ routineReport: { kind: 'unchanged', routineId: 'r1', taskId: 't1' } })
  expect(raw[1]).not.toHaveProperty('routineReport')
})

it.each([
  ['本轮无变化。两轮漏跑。', empty],
  [empty, '无变化。你批准的评论已发出。'],
  ['无变化。建议下周复测。', quiet],
])('keeps a change in either half of the pair visible', (conclusion, reply) => {
  const { history } = oldReport(conclusion, reply)
  expect(history[1]).not.toHaveProperty('routineReport')
})

it.each([
  { status: 'failed' as const },
  { isClipped: true as const },
  { isRoutine: false },
  { fallbackFrom: 'offline' },
  { isUnchanged: false },
  { text: '本轮无变化。监控曾中断。' },
])('ignores an unchanged label when the task result contradicts it: %o', (fields) => {
  const result = {
    seq: 1,
    at: 1,
    kind: 'task-result' as const,
    status: 'done' as const,
    taskId: 'task',
    title: '巡检',
    text: empty,
    routineId: 'routine',
    isUnchanged: true,
    ...fields,
  }
  const reply = { seq: 2, at: 2, kind: 'bot' as const, text: quiet }
  expect(withRoutineReport('chief', result, reply, () => undefined)).toEqual(reply)
})
