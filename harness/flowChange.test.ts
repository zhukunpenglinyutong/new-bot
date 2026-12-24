// @vitest-environment node
import { MockLanguageModelV4 } from 'ai/test'
import { expect, it, vi } from 'vitest'
import type { FlowChange } from '../shared/collaboration'
import { dutyOf } from '../shared/duty'
import type { Flow } from '../shared/flow'
import { applyFlowChange, prepareFlowChange } from './flowChange'
import { runModel } from './runModel'
import { createStore } from './store'

const original: Flow = {
  id: 'release',
  name: '正式发版',
  when: '发布正式版本',
  steps: ['核对产物', '关闭已解决的 issue'],
  notes: ['发布失败则停止'],
  updatedAt: 1,
  model: { accountId: 'private-account', model: 'release-model' },
}
const other = { ...original, id: 'other', name: '另一份流程' }
const draft = { id: original.id, steps: [...original.steps, '清理对应的 worktree'], notes: original.notes }
const change: FlowChange = {
  id: 'c1',
  kind: 'flow-change',
  from: 'chief',
  to: 'publisher',
  sourceSeq: 1,
  createdAt: 2,
  updatedAt: 2,
  status: 'pending',
  flowName: original.name,
  request: '补充发版后清理步骤',
}
const proposal = { ...change, before: original, after: { ...original, ...draft } }

function setup(text = JSON.stringify(draft)) {
  const store = createStore(':memory:')
  store.syncRoster([
    { id: 'chief', name: '问题专员' },
    { id: 'publisher', name: '发版专员' },
  ])
  store.updateBot('chief', { flows: [original] })
  store.updateBot('publisher', {
    flows: [original, other],
    duty: dutyOf('负责发布桌面应用'),
    customPrompt: '私密指令',
  })
  const sourceText = '今后发版专员每次发版后都要清理 worktree。'
  store.append('chief', { kind: 'user', text: sourceText })
  const provider = new MockLanguageModelV4({
    modelId: 'publisher-model',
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
  const model = runModel(provider, undefined, { accounts: () => [], listModels: async () => [], modelOf: () => null })
  const options = {
    store,
    change,
    sourceText,
    model,
    runId: change.id,
    silenceSeconds: 30,
    abortSignal: new AbortController().signal,
  }
  return { store, provider, options }
}

it('drafts a change with the recipient’s model without updating either flow before confirmation', async () => {
  const { store, provider, options } = setup()
  store.append('chief', { kind: 'user', text: '无关聊天' })
  store.append('publisher', { kind: 'user', text: '私人消息' })
  const result = await prepareFlowChange(options)
  expect(result).toEqual({ before: original, after: proposal.after })
  expect(store.get().bots.publisher.flows).toEqual([original, other])
  expect(store.get().bots.chief.flows).toEqual([original])
  const prompt = JSON.stringify(provider.doGenerateCalls[0].prompt)
  expect(prompt).toContain(options.sourceText)
  expect(prompt).toContain('负责发布桌面应用')
  expect(prompt).toContain('核对产物')
  expect(prompt).not.toMatch(/另一份流程|私密指令|private-account|无关聊天|私人消息/)
  expect(store.usageRuns(0)).toMatchObject([{ botId: 'publisher', model: 'publisher-model', input: 6, output: 3 }])
  store.close()
})

it('allows a descriptive flow name when the recipient identifies a single existing flow', async () => {
  const { store, options } = setup()
  const result = await prepareFlowChange({ ...options, change: { ...change, flowName: '发布操作' } })
  expect(result.before).toEqual(original)
  store.close()
})

it.each([
  'bad response',
  'null',
  JSON.stringify({ ...draft, id: 'missing' }),
  JSON.stringify({ ...draft, id: other.id }),
  JSON.stringify({ ...draft, model: { accountId: 'b', model: 'other' } }),
  JSON.stringify({ ...draft, steps: [] }),
  JSON.stringify({ ...draft, steps: original.steps }),
])('refuses an unusable or unchanged draft (%s)', async (text) => {
  const { store, options } = setup(text)
  await expect(prepareFlowChange(options)).rejects.toThrow()
  expect(store.get().bots.publisher.flows).toEqual([original, other])
  store.close()
})

it.each([[], [original, { ...other, name: original.name }]])(
  'does not ask the model to create a flow or guess between identical names',
  async (...flows) => {
    const { store, provider, options } = setup()
    store.updateBot('publisher', { flows })
    await expect(prepareFlowChange(options)).rejects.toThrow()
    expect(provider.doGenerateCalls).toHaveLength(0)
    store.close()
  },
)

it('writes the approved steps to the recipient only and verifies the persisted flow', () => {
  const { store } = setup()
  const saved = applyFlowChange(store, proposal)
  expect(saved[0].updatedAt).toBeGreaterThan(original.updatedAt)
  expect(saved).toEqual([{ ...proposal.after, updatedAt: saved[0].updatedAt }, other])
  expect(store.readBotFlows('publisher')).toEqual(saved)
  expect(store.readBotFlows('chief')).toEqual([original])
  expect(() => applyFlowChange(store, proposal)).toThrow()
  store.close()
})

it.each([
  { ...original, updatedAt: 2 },
  { ...original, notes: ['中途修改过'] },
  { ...original, model: undefined },
])('does not overwrite an intervening flow edit', (current) => {
  const { store } = setup()
  store.updateBot('publisher', { flows: [current] })
  expect(() => applyFlowChange(store, proposal)).toThrow()
  expect(store.get().bots.publisher.flows).toEqual([current])
  store.close()
})

it('rejects a change that exceeds the shared flow size limit', () => {
  const { store } = setup()
  const full = { ...other, steps: ['x'.repeat(20000)] }
  store.updateBot('publisher', { flows: [original, full] })
  expect(() => applyFlowChange(store, proposal)).toThrow()
  expect(store.get().bots.publisher.flows).toEqual([original, full])
  store.close()
})

it('rejects an obsolete draft when the flow changed during the model call', async () => {
  const { store, options } = setup()
  const draft = prepareFlowChange(options)
  store.updateBot('publisher', { flows: [{ ...original, updatedAt: 3 }] })
  await expect(draft).rejects.toThrow()
  store.close()
})

it('rejects an invalid saved draft before changing the target flow', () => {
  const { store } = setup()
  expect(() => applyFlowChange(store, { ...proposal, after: { ...proposal.after, steps: [] } })).toThrow()
  expect(store.get().bots.publisher.flows).toEqual([original, other])
  store.close()
})

it('fails if reading the saved flow returns different content', () => {
  const { store } = setup()
  vi.spyOn(store, 'readBotFlows').mockReturnValue([original, other])
  expect(() => applyFlowChange(store, proposal)).toThrow()
  store.close()
})
