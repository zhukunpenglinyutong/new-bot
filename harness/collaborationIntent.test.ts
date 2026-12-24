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

const intent = (text: string) => collaborationIntent(team(), 'chief', [{ kind: 'user', text, at: 1, seq: 1 }])

it('matches a full recipient name despite widths, letter case and missing spaces', () => {
  expect(namedRecipients(team(), 'chief', '更新ｃｃＧＵＩ发版专员的流程')).toEqual(['release'])
})

it.each([
  '让 CCGUI 发版专员现在帮我核对一次',
  '以后让 CCGUI 发版专员每天提醒我喝水',
  '暂时不用改 CCGUI 发版专员的流程',
  '我刚让 CCGUI 发版专员更新流程，有做吗？',
  '查一下 v1.0.3 发布后的工单处理情况',
  '解释一下 CCGUI 发版专员更新流程的原理',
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
  expect(request?.blocksTask('chief')).toBe(false)
  expect(request?.blocksTask('release')).toBe(true)
})
