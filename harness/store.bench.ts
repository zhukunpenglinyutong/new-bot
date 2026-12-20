// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, it } from 'vitest'
import { MAIN_BOT_ID } from '../shared/bot'
import { createSkills } from './skills'
import { createStore } from './store'
import type { Task } from './types'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'store-bench-'))
const store = createStore(path.join(dir, 'bench.db'))
const skills = createSkills({ dir: path.join(dir, 'skills'), store, emit: () => {} })
const bots = Array.from({ length: 10 }, (_, index) => (index ? `bot${index}` : MAIN_BOT_ID))
const active: Task = {
  id: 'active',
  botId: MAIN_BOT_ID,
  requestedBy: MAIN_BOT_ID,
  status: 'running',
  source: { kind: 'chat' },
  title: 'Prepare the weekly report',
  statusText: '',
  createdAt: 0,
}

beforeAll(() => {
  store.syncRoster(bots.map((id) => ({ id, name: id })))
  for (const botId of bots) {
    store.updateBot(botId, {
      skills: [
        {
          name: 'reports',
          description: 'Prepare reports',
          source: { kind: 'local', root: dir, path: 'reports' },
          installedAt: 1,
          fileCount: 1,
          scripts: [],
          isUserInvoked: false,
        },
      ],
    })
    for (let index = 1; index <= 1000; index++) {
      const id = `${botId}-${index}`
      store.saveTask({
        ...active,
        id,
        botId,
        requestedBy: index % 5 === 0 ? MAIN_BOT_ID : botId,
        status: 'done',
        createdAt: index,
        endedAt: index + 1,
      })
      store.append(botId, { kind: 'user', text: `Please review report ${index}` })
      const question = index % 100 === 0
      store.append(
        botId,
        question
          ? { kind: 'tool', name: 'ask_user', input: {}, output: { question: 'Proceed?', answers: ['Yes', 'No'] } }
          : { kind: 'tool', name: 'read_history', input: {}, output: 'a'.repeat(1024) },
      )
      store.append(botId, { kind: 'bot', text: `Report ${index} is ready for review.` })
      store.append(id, { kind: 'from-bot', from: botId, text: 'Prepare a report' })
      store.append(
        id,
        index % 20 === 0
          ? {
              kind: 'tool',
              name: 'use_skill',
              input: {},
              output: { used: `${botId}/reports`, instructions: 'b'.repeat(4096) },
            }
          : index % 10 === 0
            ? { kind: 'tool', name: 'write_file', input: {}, output: { written: `report-${index}.md` } }
            : { kind: 'tool', name: 'read_file', input: {}, output: 'c'.repeat(1024) },
      )
    }
  }
  store.saveTask(active)
}, 60_000)

afterAll(() => {
  store.close()
  fs.rmSync(dir, { recursive: true, force: true })
})

const operations: [string, () => void][] = [
  [
    'sidebar decisions for 10 bots',
    () => {
      for (const id of bots) store.decisionCount(id)
    },
  ],
  [
    'sidebar tasks for 10 bots',
    () => {
      for (const id of bots) store.tasksOf(id, 20)
    },
  ],
  ['latest 25 tasks requested by the main bot', () => store.tasksRequestedBy(MAIN_BOT_ID, 25)],
  ['unfinished tasks', () => store.unfinishedTasks()],
  ['skill usage for the main bot panel', () => skills.views(MAIN_BOT_ID)],
  ['update one running task', () => store.saveTask({ ...active, heardAt: Date.now() })],
]

for (const [name, run] of operations)
  it(name, async ({ bench }) => {
    await bench(name, run).run({ time: 350, warmupTime: 75, iterations: 10, warmupIterations: 3 })
  })
