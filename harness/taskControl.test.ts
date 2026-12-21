import { describe, expect, it } from 'vitest'
import { MAIN_BOT_ID } from '../shared/bot'
import { taskControl } from './taskControl'
import type { Task } from './types'

const weekly: Task = {
  id: 't1',
  botId: 'assistant',
  requestedBy: 'owner',
  title: '周报',
  status: 'running',
  statusText: '',
  source: { kind: 'chat' },
  createdAt: 1,
}
const daily = { ...weekly, id: 't2', title: '日报' }
const user = (text: string) => ({ kind: 'user' as const, text })

describe('task control', () => {
  it.each(['先停下', '别做了', '等等，先别做了，不要生成文件。', 'Please stop the task.', 'Stop!'])(
    'recognizes a standalone request for the only task in this chat: %s',
    (text) => {
      expect(taskControl('owner', user(text), [weekly])).toMatchObject({ kind: 'stop', taskId: weekly.id })
    },
  )

  it.each(['周报先停下', '停下周报，别再生成文件了', '把「周报」停掉', '周报不用做了', 'Stop 周报'])(
    'matches the whole task title in %s',
    (text) => {
      expect(taskControl('owner', user(text), [weekly, daily])).toMatchObject({ kind: 'stop', taskId: weekly.id })
    },
  )

  it.each([
    '改用哪种方案',
    '改要求：要不要换个版本？',
    '改为英文是不是更好',
    '改成深色模式要多久',
    '更正：你是说不用发布吗？',
    '不要停',
    '别停周报',
    "Don't stop",
    '解释一下“停下”',
  ])('gives the model no direct authority for %s', (text) => {
    expect(taskControl('owner', user(text), [weekly])).toBeUndefined()
  })

  it.each(['改用乙方案', '改成 PDF 格式', '换成英文版', '改要求：只汇总本周', 'Update task: use the new dates'])(
    'binds an explicit update to the original text and revision: %s',
    (text) => {
      expect(taskControl('owner', user(text), [weekly])).toMatchObject({
        kind: 'amend',
        taskId: weekly.id,
        revision: 0,
        text,
      })
    },
  )

  it('does not redirect a restriction to a sibling while a task is stopping', () => {
    const stopping = { ...weekly, isStopRequested: true } as const
    expect(taskControl('owner', user('不要写文件'), [stopping])).toEqual({ kind: 'confirm' })
    expect(taskControl('owner', user('不要写文件'), [stopping, daily])).toEqual({ kind: 'confirm' })
  })

  it('requires confirmation when the visible target or the requesting chat is ambiguous', () => {
    const stop = user('停下周报')
    expect(taskControl('owner', stop, [weekly, { ...daily, title: weekly.title }])).toEqual({ kind: 'confirm' })
    expect(taskControl('assistant', stop, [weekly])).toEqual({ kind: 'confirm' })
    expect(taskControl(MAIN_BOT_ID, stop, [weekly])).toEqual({ kind: 'confirm' })
    expect(taskControl('owner', user('先停下'), [daily, weekly])).toEqual({ kind: 'confirm' })
    expect(taskControl('owner', user('先停下'), [{ ...weekly, source: { kind: 'routine', routineId: 'r' } }])).toEqual({
      kind: 'confirm',
    })
  })

  it('never takes direct instructions from a quoted reply, an attachment or a mini app', () => {
    const stop = user('停下')
    expect(taskControl('owner', { ...stop, quote: { seq: 1, text: '示例' } }, [weekly])).toBeUndefined()
    expect(taskControl('owner', { ...stop, attachments: ['example.txt'] }, [weekly])).toBeUndefined()
    expect(
      taskControl('owner', { ...stop, miniApp: { id: 'a', name: 'A', version: 1, isSentByApp: true } }, [weekly]),
    ).toBeUndefined()
  })
})
