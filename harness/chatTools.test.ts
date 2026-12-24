// @vitest-environment node
import { expect, it, vi } from 'vitest'
import { DEFAULT_LIMITS } from '../shared/limits'
import { chatTools } from './chatTools'
import { applyFlowChange } from './flowChange'
import { createStore } from './store'

const RELEASE = { id: 'f1', name: '发版', when: '发版时', steps: ['发布'], notes: [] }
const OPTIONS = { toolCallId: 'call', messages: [], context: {} }

function setup() {
  const store = createStore(':memory:')
  store.syncRoster([
    { id: 'chief', name: '总管' },
    { id: 'publisher', name: '发版专员' },
  ])
  const before = { ...RELEASE, updatedAt: 1 }
  store.updateBot('publisher', { flows: [before] })
  const tools = chatTools({
    botId: 'publisher',
    store,
    emit: vi.fn(),
    limits: DEFAULT_LIMITS,
    models: { accounts: vi.fn(), listModels: vi.fn(), modelOf: vi.fn() },
    tasks: {
      start: vi.fn(),
      stop: vi.fn(),
      amend: vi.fn(),
      startRoutine: vi.fn(),
      checkFollowUps: vi.fn(),
      stopAll: vi.fn(),
      stopDeleted: vi.fn(),
      startWaiting: vi.fn(),
      process: vi.fn(),
    },
    isCurrent: () => true,
    delegated: [],
  })
  return { store, tools, before }
}

it.each(['save_flow', 'delete_flow'] as const)(
  'blocks a stale %s after the user approved another bot’s change',
  async (name) => {
    const { store, tools, before } = setup()
    const saved = store.transaction(() =>
      applyFlowChange(store, {
        id: 'c1',
        from: 'chief',
        to: 'publisher',
        sourceSeq: 1,
        createdAt: 2,
        updatedAt: 2,
        kind: 'flow-change',
        status: 'pending',
        request: '发布后清理 worktree',
        flowName: before.name,
        before,
        after: { ...before, steps: [...before.steps, '清理 worktree'] },
      }),
    )
    await expect(tools[name].execute?.(RELEASE, OPTIONS)).rejects.toThrow('流程有了新版本')
    expect(store.readBotFlows('publisher')).toEqual(saved)
    store.close()
  },
)

it('allows multiple edits of the same flow in a single turn', async () => {
  const { store, tools } = setup()
  await tools.save_flow.execute?.({ ...RELEASE, steps: ['发布', '核对'] }, OPTIONS)
  await tools.save_flow.execute?.({ ...RELEASE, steps: ['发布', '核对', '汇报'] }, OPTIONS)
  expect(store.readBotFlows('publisher')[0].steps).toEqual(['发布', '核对', '汇报'])
  store.close()
})
