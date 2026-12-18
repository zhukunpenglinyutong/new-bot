// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { CHAT_TEXT_KINDS } from '../shared/chatSearch'
import { DEFAULT_LIMITS } from '../shared/limits'
import { createSkills } from './skills'
import { createStore } from './store'
import { createTaskRunner, RECENT_TASKS, taskViews } from './tasks'
import { createWorkspace } from './workspace'

it('keeps every active task reachable in a long queue, newest first and only for its own bot', () => {
  const store = createStore(':memory:')
  const task = {
    botId: 'secretary',
    requestedBy: 'chief',
    source: { kind: 'chat' },
    status: 'waiting',
    title: '查日程',
    statusText: '',
    createdAt: 0,
  } as const
  store.saveTask({ ...task, id: 'done', status: 'done' })
  store.saveTask({ ...task, id: 'other', botId: 'chief' })
  const ids = Array.from({ length: RECENT_TASKS + 2 }, (_, index) => `task-${index}`)
  ids.forEach((id, index) => store.saveTask({ ...task, id, createdAt: index, status: index ? 'waiting' : 'running' }))
  expect(taskViews(store, 'secretary').map(({ id }) => id)).toEqual(ids.toReversed())
  store.close()
})

it('saves a task before appending to its transcript so task runs stay out of chat search', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tasks-order-'))
  const store = createStore(path.join(dir, 'app.db'))
  store.syncRoster([{ id: 'chief', name: 'CEO' }])
  const runner = createTaskRunner({
    store,
    workspace: createWorkspace(path.join(dir, 'library')),
    getModel: () => null,
    models: { accounts: () => [], listModels: async () => [], modelOf: () => null },
    searchKey: () => null,
    mcp: { configured: () => [], toolbox: async () => ({ servers: [], tools: {} }) },
    codingAgents: { installed: () => [], found: async () => [], run: async () => ({ text: '', sessionId: null }) },
    cliTools: { rules: async () => [] },
    skills: createSkills({ dir: path.join(dir, 'skills'), store, emit: () => {} }),
    emit: () => {},
    deliver: () => {},
    limits: () => ({ ...DEFAULT_LIMITS, runningTasks: 0 }),
    isOkrOn: () => false,
    platform: null,
  })

  const started = runner.start({
    botId: 'chief',
    requestedBy: 'chief',
    source: { kind: 'chat' },
    title: '后台调研',
    brief: '仅在任务里出现的秘密关键词',
  })
  expect(store.range(started.id, 1, 1)).toHaveLength(1)
  expect(store.search.hits({ query: '秘密关键词', kinds: CHAT_TEXT_KINDS, limit: 10 }).rows).toEqual([])
  runner.stopAll()
  store.close()
})
