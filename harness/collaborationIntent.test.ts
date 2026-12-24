// @vitest-environment node
import { expect, it } from 'vitest'
import { collaborationIntent, namedRecipients } from './collaborationIntent'
import { createStore } from './store'

function team() {
  const store = createStore(':memory:')
  store.syncRoster([
    { id: 'chief', name: '问题专员' },
    { id: 'release', name: 'CCGUI 发版专员' },
    { id: 'assistant', name: 'Release helper' },
  ])
  const state = store.get()
  store.close()
  return state
}

const intent = (text: string) =>
  collaborationIntent('chief', [
    {
      text,
      answers: [],
      recipients: namedRecipients(team(), 'chief', text),
      source: { sourceSeq: 1 },
      seq: 1,
      isCancelled: false,
    },
  ])

it('matches a full recipient name despite widths, letter case and missing spaces', () => {
  expect(namedRecipients(team(), 'chief', '更新ｃｃＧＵＩ发版专员的流程')).toEqual(['release'])
})

it('resolves overlapping names to the full name and prefers explicit mentions', () => {
  const state = team()
  const bots = { ...state.bots, assistant: { ...state.bots.assistant, name: '发版专员' } }
  const roster = { ...state, bots }
  expect(namedRecipients(roster, 'chief', '更新CCGUI发版专员的流程')).toEqual(['release'])
  expect(namedRecipients(roster, 'chief', '请 @CCGUI 发版专员 更新流程，发版专员的先不动')).toEqual(['release'])
})

it('does not address a second bot through an @ inside the chosen name', () => {
  const state = team()
  const bots = { ...state.bots, assistant: { ...state.bots.assistant, name: '助手 @CCGUI 发版专员' } }
  expect(namedRecipients({ ...state, bots }, 'chief', '请 @助手 @CCGUI 发版专员 更新流程')).toEqual(['assistant'])
})

it.each([
  '让 CCGUI 发版专员现在帮我核对一次',
  '以后让 CCGUI 发版专员每天提醒我喝水',
  '暂时不用改 CCGUI 发版专员的流程',
  '我刚让 CCGUI 发版专员更新流程，有做吗？',
  '查一下 v1.0.3 发布后的工单处理情况',
  '解释一下 CCGUI 发版专员更新流程的原理',
  '昨天 v1.0.3 发布后，检查更新一直失败，帮我排查一下',
  '请总结昨天 v1.0.2 发布后收到的用户反馈',
  '请排查 v1.0.2 发布后出现的异常',
  'Summarize what happened after example/project v1.0.3 was published.',
  'After example/project v1.0.3 was published, what problems did users report last week.',
])('does not override ordinary chat or one-off requests such as %s', (text) => {
  expect(intent(text)).toBeUndefined()
})

it.each([
  '以后每次发版都让 CCGUI 发版专员关单',
  'From now on, assign issue closing after each release to Release helper and update both flows.',
])('treats a new recurring assignment as a flow change for %s', (text) => {
  expect(intent(text)).toMatchObject({ flow: true, followUp: false })
})

it('includes the sender when the user moves work out of their existing flow', () => {
  expect(intent('流程也要更新一下，后续如果发版之后，关单交给CCGUI发版专员，不是咱们要做的事情')).toMatchObject({
    flow: true,
    both: true,
    followUp: false,
  })
})

it('keeps both obligations when a version and a permanent change are requested together', () => {
  expect(intent('更新双方流程，今后由 CCGUI 发版专员负责收尾。等 v1.0.3 发布后清理本次的临时目录')).toMatchObject({
    flow: true,
    both: true,
    followUp: true,
  })
})

it('keeps an independent check now separate from the named recipient’s future work', () => {
  const request = intent('现在核对清单，等 v1.0.3 发布后让 CCGUI 发版专员关单')
  expect(request?.blocksTask('chief', '核对清单')).toBe(false)
  expect(request?.blocksTask('release', '关单')).toBe(true)
})

it.each([
  'example/project v1.0.3 发布后关闭工单 #47',
  'example/project v1.0.3 发布后删除临时文件',
  'example/project v1.0.3 发布后立即清理临时目录',
  '等 example/project v1.0 发布后删除临时目录',
  '等 example/project 正式发布 v1.0.3 后，让 CCGUI 发版专员核对 #47',
  'example/project 正式发布 v1.0.3 后，让 CCGUI 发版专员核对 #47',
  '等 example/project 正式发布后，让 CCGUI 发版专员核对 #47',
  'Once example/project is published, have Release helper check #47.',
  '等 v1.0.3 在 GitHub 正式发布后再帮我发公告',
  'After example/project v1.0.3 is published, have Release helper check issue #47.',
  'Once example/project releases v1.0.3, ask Release helper to check issue #47.',
])('requires a follow-up for %s', (text) => {
  expect(intent(text)).toMatchObject({ followUp: true })
})

it('allows the current bot to start a separate prerequisite even without naming a recipient', () => {
  const request = intent('现在先核对清单，等 v1.0.3 正式发布后再清理临时目录')
  expect(request?.blocksTask('chief', '核对清单')).toBe(false)
  expect(request?.blocksTask('chief', '清理临时目录')).toBe(true)
  expect(request?.blocksTask('release', '核对清单')).toBe(true)
})

it('does not read immediacy after a condition as a request to work now', () => {
  const request = intent('等 v1.0.3 正式发布后立即让 CCGUI 发版专员核对 #47')
  expect(request?.blocksTask('chief', '核对 #47')).toBe(true)
  expect(request?.blocksTask('release', '核对 #47')).toBe(true)
})

it('allows an explicit prerequisite of a task condition', () => {
  const request = intent('先跑测试，等任务完成后通知我')
  expect(request?.blocksTask('chief', '跑测试')).toBe(false)
  expect(request?.blocksTask('chief', '通知我')).toBe(true)
})

it('does not turn a check into the action it was asked to evaluate', () => {
  const request = intent('先检查能否清理目录，等 example/project 正式发布 v1.0.3 后再清理目录')
  expect(request?.blocksTask('chief', '检查能否清理目录')).toBe(false)
  expect(request?.blocksTask('chief', '清理目录')).toBe(true)
})

it('keeps a restriction in the immediate instruction', () => {
  const request = intent('现在先核对清单，不要动文件，等 example/project 正式发布 v1.0.3 后再清理目录')
  expect(request?.blocksTask('chief', '核对清单，不要动文件')).toBe(false)
  expect(request?.blocksTask('chief', '核对清单')).toBe(true)
})

it('accepts a version at the end of an English sentence', () => {
  expect(intent('Have Release helper check #47 once example/project releases v1.0.3.')).toMatchObject({
    followUp: true,
  })
})
