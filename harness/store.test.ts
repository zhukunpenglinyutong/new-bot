// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MAIN_BOT } from '../shared/bot'
import { pendingDecisions } from '../shared/decisions'
import { SidebarState } from '../shared/sidebar'
import { checkDatabase, createStore } from './store'
import type { Task } from './types'
import { dutyOf } from '../shared/duty'

let file: string
beforeEach(() => {
  file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'store-')), 'data', 'app.db')
})

/** Writes straight into the database, the way a hand edit or an older build would. */
function raw(sql: string, ...params: string[]) {
  const db = new DatabaseSync(file)
  db.prepare(sql).run(...params)
  db.close()
}

const texts = (entries: { kind: string }[]) => entries.map((entry) => ('text' in entry ? entry.text : ''))

it('keeps entries in order across a reopen and continues their numbering', () => {
  const store = createStore(file)
  store.append('chief', { kind: 'user', text: 'a' })
  store.close()
  const reopened = createStore(file)
  expect(reopened.append('chief', { kind: 'bot', text: 'b' }).seq).toBe(2)
  expect(texts(reopened.history('chief'))).toEqual(['a', 'b'])
})

it('rolls back a whole turn if removing the queued input fails', () => {
  const store = createStore(file)
  const input = { kind: 'user' as const, text: '改用乙方案' }
  const result = { kind: 'task-result' as const, taskId: 't1', title: '周报', status: 'done' as const, text: '完成' }
  store.queue('chief', 'r1', input)
  store.saveTask(task({ id: 't1', status: 'done' }), result)
  raw("create trigger fail_queue before delete on queued begin select raise(abort, 'disk full'); end")
  expect(() => store.appendTurn('chief', 'r1', [input, result])).toThrow('disk full')
  expect(store.history('chief')).toEqual([])
  expect(store.queuedBatches()).toEqual([{ botId: 'chief', runId: 'r1', inputs: [input] }])
  expect(store.pendingResults()).toEqual([result])
})

it('records the delivered amendment and its task entry together', () => {
  const store = createStore(file)
  const amendments = [{ text: '只检查', isDelivered: false }]
  store.saveTask(task({ id: 't1', status: 'running', amendments }))
  raw("create trigger fail_delivery before insert on tasks begin select raise(abort, 'disk full'); end")
  expect(() => store.deliverAmendment('t1', 0)).toThrow('disk full')
  expect(store.range('t1', 1)).toEqual([])
  expect(store.task('t1')?.amendments).toEqual(amendments)
  raw('drop trigger fail_delivery')
  store.deliverAmendment('t1', 0)
  store.deliverAmendment('t1', 0)
  expect(texts(store.range('t1', 1))).toEqual(['只检查'])
  expect(store.task('t1')?.amendments?.[0].isDelivered).toBe(true)
})

it('leaves the tool audit trail out of the history', () => {
  const store = createStore(file)
  store.append('chief', { kind: 'user', text: 'a' })
  store.append('chief', { kind: 'tool', name: 'fetch_url', output: 'page' })
  store.append('chief', { kind: 'bot', text: 'b' })
  store.append('chief', { kind: 'user', text: 'c' })
  expect(texts(store.history('chief'))).toEqual(['a', 'b', 'c'])
})

it('restores only the fields needed by a delegated or local task card after reopening', () => {
  const store = createStore(file)
  const tool = { kind: 'tool', name: 'start_task' } as const
  const input = { title: '日报', brief: '不在卡片里传递的委托' }
  const first = store.append('chief', { ...tool, input, output: { taskId: 't1', status: 'running' } })
  const second = store.append('chief', { ...tool, input: { ...input, botId: 'secretary' }, output: { taskId: 't2' } })
  store.append('chief', { ...tool, input, output: { error: '没有这个 Bot' } })
  store.close()
  const reopened = createStore(file)
  expect(reopened.history('chief')).toEqual([
    { ...first, input: { title: '日报' }, output: { taskId: 't1' } },
    { ...second, input: { title: '日报', botId: 'secretary' }, output: { taskId: 't2' } },
  ])
  expect(reopened.range('chief', 1, 1)).toEqual([first])
  reopened.close()
})

it('only includes explicit stop and amendment confirmations in the chat, without extra tool data', () => {
  const store = createStore(file)
  const stop = { confirm: true, taskId: 't2', botId: 'secretary', title: '查日程' }
  const amend = { ...stop, text: '改查后天', revision: 1 }
  const request = { kind: 'tool', input: { secret: '隐藏' } } as const
  const first = store.append('chief', { ...request, name: 'stop_task', output: { ...stop, extra: 1 } })
  const second = store.append('chief', { ...request, name: 'amend_task', output: { ...amend, extra: 2 } })
  store.append('chief', { ...request, name: 'stop_task', output: { ...stop, confirm: false } })
  store.append('chief', { ...request, name: 'amend_task', output: { ...amend, revision: undefined } })
  store.append('chief', { ...request, name: 'remember', output: amend })
  expect(store.history('chief')).toEqual([
    { ...first, input: undefined, output: stop },
    { ...second, input: undefined, output: amend },
  ])
})

it('keeps save_flow records in the history, since the level counts the flows saved', () => {
  const store = createStore(file)
  store.append('chief', { kind: 'tool', name: 'fetch_url', output: 'page' })
  store.append('chief', {
    kind: 'tool',
    name: 'save_flow',
    output: { saved: 'f1', isNew: true, mention: '[发版](flow:f1)' },
  })
  expect(store.history('chief').map((entry) => entry.kind === 'tool' && entry.name)).toEqual(['save_flow'])
})

it('reads a stretch of a transcript by seq, tool records included', () => {
  const store = createStore(file)
  store.append('chief', { kind: 'user', text: 'a' })
  store.append('chief', { kind: 'tool', name: 'fetch_url', input: {}, output: 'page' })
  store.append('chief', { kind: 'bot', text: 'b' })
  store.append('chief', { kind: 'user', text: 'c' })
  expect(store.range('chief', 2, 3).map((entry) => entry.kind)).toEqual(['tool', 'bot'])
})

it('finds the last reply of a bot, past later user and tool entries', () => {
  const store = createStore(file)
  expect(store.preview('chief').reply).toBe('')
  store.append('chief', { kind: 'bot', text: '旧' })
  store.append('chief', { kind: 'bot', text: '新' })
  store.append('chief', { kind: 'tool', name: 'set_status' })
  store.append('chief', { kind: 'user', text: '还在吗' })
  expect(store.preview('chief').reply).toBe('新')
})

it('finds when a chat last had an entry of any kind, past the deleted ones', () => {
  const store = createStore(file)
  expect(store.preview('chief').lastAt).toBeNull()
  const tool = store.append('chief', { kind: 'tool', name: 'set_status' })
  store.append('chief', { kind: 'user', text: '还在吗' })
  store.deleteMessages('chief', [2])
  expect(store.preview('chief').lastAt).toBe(tool.at)
})

it('refuses to change the brain of a bot it does not know', () => {
  expect(() => createStore(file).updateBot('ghost', { name: 'x' })).toThrow('未知的 Bot')
})

it('numbers each bot on its own', () => {
  const store = createStore(file)
  store.append('chief', { kind: 'user', text: 'a' })
  expect(store.append('bnew', { kind: 'user', text: 'b' }).seq).toBe(1)
})

it('skips stored entries that are valid JSON but not entries', () => {
  createStore(file).append('chief', { kind: 'user', text: 'a' })
  raw(
    `insert into entries (transcript_id, seq, data) values ('chief', 2, '{"kind":"alien"}'), ('chief', 3, 'not json')`,
  )
  expect(createStore(file).history('chief')).toHaveLength(1)
})

it('reads back a tool entry whose tool returned nothing', () => {
  createStore(file).append('chief', { kind: 'tool', name: 'set_status', input: { text: '核对' }, output: undefined })
  expect(createStore(file).toolEntries('chief', 'set_status')).toMatchObject([{ kind: 'tool', name: 'set_status' }])
})

it('keeps an unreadable state aside instead of overwriting it', () => {
  createStore(file).close()
  raw(`insert into kv (key, value) values ('state', '{"userFacts": [ broken')`)
  createStore(file).syncRoster([{ id: 'chief', name: 'CEO' }])
  const db = new DatabaseSync(file)
  const keys = db
    .prepare('select key from kv')
    .all()
    .map((row) => String(row.key))
  db.close()
  expect(keys.some((key) => key.startsWith('state.corrupt-'))).toBe(true)
})

it('fills in what a stored state leaves out and ignores fields it does not know', () => {
  createStore(file).close()
  raw(
    `insert into kv (key, value) values ('state', ?)`,
    JSON.stringify({ bots: { chief: { id: 'chief', name: 'CEO', mood: 'fine' } }, theme: 'dark' }),
  )
  expect(createStore(file).get()).toEqual({
    userFacts: [],
    bots: {
      chief: {
        id: 'chief',
        name: 'CEO',
        duty: dutyOf(''),
        memories: [],
        summary: '',
        summarizedUpTo: 0,
        routines: [],
        flows: [],
        miniApps: [],
        skills: [],
      },
    },
    roster: [],
    pending: [],
    onboardedAt: null,
  })
})

it('turns the one paragraph a bot saved before duties into the purpose of a duty not agreed yet', () => {
  createStore(file).close()
  raw(
    `insert into kv (key, value) values ('state', ?)`,
    JSON.stringify({ bots: { lead: { id: 'lead', name: '开源负责人', instructions: '管开源治理' } } }),
  )
  expect(createStore(file).get().bots.lead?.duty).toEqual(dutyOf('管开源治理'))
})

it('keeps state changes across a reopen', () => {
  const store = createStore(file)
  store.update((state) => ({ ...state, userFacts: [{ id: 'u1', text: '偏好北京时间', at: 1 }] }))
  store.close()
  expect(createStore(file).get().userFacts).toEqual([{ id: 'u1', text: '偏好北京时间', at: 1 }])
})

it('hands back bots the sidebar missed and keeps them in the roster until it shows them', () => {
  const store = createStore(file)
  store.addBot({ id: 'bnew', name: '周报', shape: 'diamond', color: '#1E1E22' }, '写周报')
  expect(store.syncRoster([{ id: 'chief', name: 'CEO' }]).map((bot) => bot.id)).toEqual(['bnew'])
  expect(store.get().roster).toContain('bnew')
  expect(
    store.syncRoster([
      { id: 'chief', name: 'CEO' },
      { id: 'bnew', name: '周报' },
    ]),
  ).toEqual([])
})

it('has no sidebar until one is saved, then keeps it across a reopen', () => {
  const store = createStore(file)
  expect(store.sidebar()).toBeNull()
  const sidebar = SidebarState.parse({ bots: [MAIN_BOT], sections: [{ id: 's1', name: '工作', collapsed: true }] })
  store.saveSidebar(sidebar)
  store.close()
  expect(createStore(file).sidebar()).toEqual(sidebar)
})

it('syncs the roster with the bots of a saved sidebar', () => {
  const store = createStore(file)
  store.saveSidebar(SidebarState.parse({ bots: [MAIN_BOT] }))
  expect(store.get().roster).toEqual(['chief'])
})

it('backs up into a database that opens with the same data', () => {
  const store = createStore(file)
  store.append('chief', { kind: 'user', text: 'a' })
  const copy = path.join(path.dirname(file), 'copy.db')
  store.backupTo(copy)
  expect(() => checkDatabase(copy)).not.toThrow()
  expect(texts(createStore(copy).history('chief'))).toEqual(['a'])
})

it('refuses a file that is not a New Bot database', () => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, 'hello')
  expect(() => checkDatabase(file)).toThrow('不是 New Bot 的数据')
})

it('refuses a database written by a newer version', () => {
  createStore(file).close()
  raw('pragma user_version = 999')
  expect(() => checkDatabase(file)).toThrow('更新版本')
  expect(() => createStore(file)).toThrow('更新版本')
})

it('reads only the tool entries with the given name, skipping rows that are not JSON', () => {
  const store = createStore(file)
  store.append('chief', { kind: 'user', text: 'write_file' })
  store.append('chief', { kind: 'tool', name: 'read_file', output: 'x' })
  store.append('chief', { kind: 'tool', name: 'write_file', output: { written: 'a.md' } })
  store.close()
  raw('insert into entries (transcript_id, seq, data) values (?, ?, ?)', 'chief', '9', 'not json')
  const reopened = createStore(file)
  expect(reopened.toolEntries('chief', 'write_file').map((entry) => entry.seq)).toEqual([3])
})

const task = (patch: Partial<Task> = {}): Task => ({
  id: 't1',
  botId: 'chief',
  requestedBy: 'chief',
  source: { kind: 'chat' },
  title: '日报',
  status: 'running',
  statusText: '',
  createdAt: 1,
  ...patch,
})

afterEach(() => {
  vi.useRealTimers()
})

it('keeps the entries of a database from before tasks existed, under their bot', () => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`create table entries (bot_id text not null, seq integer not null, data text not null, primary key (bot_id, seq)) strict;
    create table kv (key text primary key, value text not null) strict;
    pragma user_version = 1;`)
  db.prepare('insert into entries (bot_id, seq, data) values (?, ?, ?)').run(
    'chief',
    1,
    JSON.stringify({ kind: 'user', text: '旧消息', seq: 1, at: 1 }),
  )
  db.close()
  const store = createStore(file)
  expect(texts(store.history('chief'))).toEqual(['旧消息'])
  expect(store.append('chief', { kind: 'bot', text: '新回复' }).seq).toBe(2)
})

it('reads a saved task back, with its latest state', () => {
  const store = createStore(file)
  store.saveTask(task())
  store.saveTask(task({ status: 'done', endedAt: 2 }))
  expect(store.task('t1')).toEqual(task({ status: 'done', endedAt: 2 }))
  expect(store.task('t2')).toBeUndefined()
})

it('lists the tasks of one bot, newest first and up to a limit', () => {
  const store = createStore(file)
  store.saveTask(task({ id: 't1', createdAt: 1 }))
  store.saveTask(task({ id: 't2', createdAt: 3 }))
  store.saveTask(task({ id: 't3', createdAt: 2 }))
  store.saveTask(task({ id: 't4', botId: 'secretary', createdAt: 4 }))
  expect(store.tasksOf('chief', 2).map((saved) => saved.id)).toEqual(['t2', 't3'])
})

it('lists the tasks that were waiting or running, across bots', () => {
  const store = createStore(file)
  store.saveTask(task({ id: 't1', status: 'running' }))
  store.saveTask(task({ id: 't2', status: 'done' }))
  store.saveTask(task({ id: 't3', botId: 'secretary', status: 'waiting' }))
  expect(
    store
      .unfinishedTasks()
      .map((saved) => saved.id)
      .sort(),
  ).toEqual(['t1', 't3'])
})

it('skips a stored task that does not parse', () => {
  createStore(file).close()
  raw(`insert into tasks (id, bot_id, data) values ('t1', 'chief', 'not json'), ('t2', 'chief', '{"id":"t2"}')`)
  const store = createStore(file)
  expect(store.task('t1')).toBeUndefined()
  expect(store.tasksOf('chief', 10)).toEqual([])
})

it('moves tasks between the active and ended lists without changing ties or mixing up their owners', () => {
  const store = createStore(file)
  store.saveTask(task({ id: 'old', botId: 'helper', status: 'waiting' }))
  for (const id of ['second', 'first']) store.saveTask(task({ id, status: 'done', createdAt: 2 }))
  expect(store.tasksRequestedBy('chief', 2).map((item) => item.id)).toEqual(['old', 'second'])
  store.saveTask(task({ id: 'old', botId: 'helper', status: 'done' }))
  expect(store.unfinishedTasks()).toEqual([])
  expect(store.tasksOf('chief', 2).map((item) => item.id)).toEqual(['second', 'first'])
  expect(store.tasksRequestedBy('chief', 2).map((item) => item.id)).toEqual(['second', 'first'])
  store.close()
})

it('numbers the entries of a task on their own and reads them back by its id', () => {
  const store = createStore(file)
  store.append('chief', { kind: 'user', text: 'a' })
  expect(store.append('t1', { kind: 'from-bot', from: 'chief', text: '查日程' }).seq).toBe(1)
  expect(texts(store.range('t1', 1))).toEqual(['查日程'])
})

it("finds a bot's tool entries in its own chat and in its tasks, in the order they were written", () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const store = createStore(file)
  store.saveTask(task({ id: 't1', botId: 'chief' }))
  store.saveTask(task({ id: 't2', botId: 'secretary' }))
  const write = (transcriptId: string, written: string, at: number) => {
    vi.setSystemTime(at)
    store.append(transcriptId, { kind: 'tool', name: 'write_file', output: { written } })
  }
  write('chief', 'chat.md', 3)
  write('t1', 'task.md', 2)
  write('t2', 'other.md', 1)
  write('secretary', 'theirs.md', 1)
  expect(store.toolEntries('chief', 'write_file').map((entry) => entry.at)).toEqual([2, 3])
})

it('lists the tasks a bot asked for, whichever bot runs them, newest first', () => {
  const store = createStore(file)
  store.saveTask(task({ id: 't1', botId: 'secretary', requestedBy: 'chief', createdAt: 1 }))
  store.saveTask(task({ id: 't2', botId: 'chief', requestedBy: 'chief', createdAt: 2 }))
  store.saveTask(task({ id: 't3', botId: 'chief', requestedBy: 'secretary', createdAt: 3 }))
  expect(store.tasksRequestedBy('chief', 10).map((saved) => saved.id)).toEqual(['t2', 't1'])
})

it('lists unfinished tasks before ended ones, so a long task is never cut off by the limit', () => {
  const store = createStore(file)
  store.saveTask(task({ id: 't1', status: 'running', createdAt: 1 }))
  store.saveTask(task({ id: 't2', status: 'done', createdAt: 2 }))
  store.saveTask(task({ id: 't3', status: 'done', createdAt: 3 }))
  expect(store.tasksOf('chief', 2).map((saved) => saved.id)).toEqual(['t1', 't3'])
  expect(store.tasksRequestedBy('chief', 2).map((saved) => saved.id)).toEqual(['t1', 't3'])
})

it('leaves deleted messages out of the history, a stretch by seq and the last reply', () => {
  const store = createStore(file)
  store.append('chief', { kind: 'user', text: 'a' })
  store.append('chief', { kind: 'bot', text: 'b' })
  store.append('chief', { kind: 'user', text: 'c' })
  store.append('chief', { kind: 'bot', text: 'd' })
  store.deleteMessages('chief', [2, 4])
  expect(texts(store.history('chief'))).toEqual(['a', 'c'])
  expect(texts(store.range('chief', 1))).toEqual(['a', 'c'])
  expect(store.preview('chief').reply).toBe('')
})

it('invalidates an older build’s summary that may include a deleted message', () => {
  const store = createStore(file)
  store.syncRoster([{ id: 'chief', name: 'CEO' }])
  store.append('chief', { kind: 'user', text: '旧地址' })
  store.updateBot('chief', { summary: '旧地址', summarizedUpTo: 1 })
  store.close()
  raw("insert into deleted (transcript_id, seq) values ('chief', 1)")
  const reopened = createStore(file)
  expect(reopened.get().bots.chief).toMatchObject({ summary: '', summarizedUpTo: 0 })
  reopened.close()
})

it('keeps numbering after a deleted last message, so a new one never takes its seq', () => {
  const store = createStore(file)
  store.append('chief', { kind: 'user', text: 'a' })
  store.append('chief', { kind: 'bot', text: 'b' })
  store.deleteMessages('chief', [2])
  expect(store.append('chief', { kind: 'bot', text: 'c' }).seq).toBe(3)
  expect(texts(store.history('chief'))).toEqual(['a', 'c'])
})

it('deletes only messages of that chat, leaving the tool records the panel reads', () => {
  const store = createStore(file)
  store.append('chief', { kind: 'user', text: 'a' })
  store.append('chief', { kind: 'tool', name: 'write_file', input: { path: 'a.md' } })
  expect(() => store.deleteMessages('chief', [1, 2])).toThrow('只能删除聊天里的消息')
  expect(() => store.deleteMessages('chief', [9])).toThrow('只能删除聊天里的消息')
  expect(texts(store.history('chief'))).toEqual(['a'])
  expect(store.toolEntries('chief', 'write_file')).toHaveLength(1)
})

const askUser = {
  kind: 'tool',
  name: 'ask_user',
  input: {},
  output: { question: '补吗？', answers: ['补', '不补'] },
} as const

it('indexes existing decisions and skill uses on upgrade while skipping unreadable records', () => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`create table entries (bot_id text not null, seq integer not null, data text not null, primary key (bot_id, seq)) strict;
    create table kv (key text primary key, value text not null) strict;
    pragma user_version = 1;`)
  const insert = db.prepare("insert into entries values ('chief', ?, ?)")
  insert.run(1, 'not json')
  insert.run(2, JSON.stringify({ ...askUser, seq: 2, at: 20 }))
  insert.run(4, JSON.stringify({ kind: 'tool', name: 'use_skill', seq: 4, at: 40, output: { used: 'chief/report' } }))
  insert.run(
    5,
    JSON.stringify({ kind: 'tool', name: 'use_skill', seq: 5, at: 'bad', output: { used: 'chief/report' } }),
  )
  insert.run(6, '{"kind":"tool","name":"use_skill","seq":6,"at":9223372036854775807,"output":{"used":"chief/old"}}')
  insert.run(7, '{"kind":"tool","name":"use_skill","seq":7,"at":1e999,"output":{"used":"chief/report"}}')
  db.close()
  const store = createStore(file)
  expect(store.decisionCount('chief')).toBe(1)
  expect(store.skillUsage(['chief'])).toEqual(new Map([['chief/report', { uses: 1, lastUsedAt: 40 }]]))
  store.close()
})

it('keeps questions closed by a plain reply before upgrading without closing new ones', () => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`create table entries (bot_id text not null, seq integer not null, data text not null, primary key (bot_id, seq)) strict;
    create table kv (key text primary key, value text not null) strict;
    pragma user_version = 1;`)
  const insert = db.prepare("insert into entries values ('chief', ?, ?)")
  insert.run(1, JSON.stringify({ ...askUser, seq: 1, at: 10 }))
  insert.run(2, JSON.stringify({ kind: 'user', seq: 2, at: 20, text: '明天再补' }))
  insert.run(3, JSON.stringify({ ...askUser, seq: 3, at: 30 }))
  db.close()
  const store = createStore(file)
  store.append('chief', { kind: 'user', text: '明天几点开会？' })
  expect(store.decisions('chief').map(({ seq }) => seq)).toEqual([3])
  expect(pendingDecisions(store.history('chief'), Date.now())).toEqual(store.decisions('chief'))
  store.close()
  const reopened = createStore(file)
  expect(reopened.decisions('chief').map(({ seq }) => seq)).toEqual([3])
  reopened.close()
})

it('counts each question until the user replies to it or ignores it', () => {
  const store = createStore(file)
  store.append('chief', askUser)
  store.append('chief', askUser)
  store.append('chief', askUser)
  expect(store.decisionCount('chief')).toBe(3)
  store.append('chief', { kind: 'user', text: '补', quote: { seq: 2, text: '补吗？' } })
  store.append('chief', { kind: 'ask-ignored', ask: 3 })
  expect(store.decisions('chief').map((decision) => decision.seq)).toEqual([1])
  store.append('chief', { kind: 'user', text: '明天几点开会？' })
  expect(store.decisionCount('chief')).toBe(1)
})

it('keeps replaced questions closed after reopening and leaves the same numbers in other chats alone', () => {
  const store = createStore(file)
  store.append('secretary', askUser)
  store.append('chief', askUser)
  store.append('chief', askUser)
  store.append('chief', { ...askUser, output: { ...askUser.output, replaces: [1, 2] } })
  store.close()
  const reopened = createStore(file)
  expect(reopened.decisions('chief').map(({ seq }) => seq)).toEqual([3])
  expect(reopened.decisions('chief')).toEqual(pendingDecisions(reopened.history('chief'), Date.now()))
  expect(reopened.decisionCount('secretary')).toBe(1)
  reopened.close()
})

it('preserves an automatic closure across restarts until the user reopens that question', () => {
  const store = createStore(file)
  store.append('chief', askUser)
  store.append('chief', { kind: 'user', text: '不补了，改做周报。' })
  store.append('chief', { kind: 'ask-ignored', ask: 1, isAutomatic: true })
  store.close()
  const reopened = createStore(file)
  expect(reopened.history('chief').at(-1)).toMatchObject({ kind: 'ask-ignored', ask: 1, isAutomatic: true })
  expect(reopened.decisionCount('chief')).toBe(0)
  reopened.unignoreAsk('chief', 1)
  expect(reopened.decisions('chief').map(({ seq }) => seq)).toEqual([1])
  reopened.close()
})

it('takes an ignore back: the ask waits again and the record is gone from every read', () => {
  const store = createStore(file)
  store.append('chief', askUser)
  store.append('chief', { kind: 'ask-ignored', ask: 1 })
  store.unignoreAsk('chief', 1)
  expect(store.decisionCount('chief')).toBe(1)
  expect(store.history('chief').map((entry) => entry.kind)).toEqual(['tool'])
})

it('finds the same questions as the visible history after any subset of replies is deleted', () => {
  const store = createStore(':memory:')
  for (let mask = 0; mask < 16; mask++) {
    const id = `chat-${mask}`
    const first = store.append(id, askUser)
    const message = store.append(id, { kind: 'bot', text: '还有一件事' })
    const plain = store.append(id, { kind: 'user', text: '好' })
    const second = store.append(id, askUser)
    const replies = [first, message, second].map(({ seq }) =>
      store.append(id, { kind: 'user', text: '补', quote: { seq, text: '引用' } }),
    )
    const removed = [plain, ...replies].filter((_, index) => mask & (1 << index))
    if (removed.length)
      store.deleteMessages(
        id,
        removed.map((entry) => entry.seq),
      )
    store.append(id, { kind: 'ask-ignored', ask: second.seq })
    expect(store.decisions(id)).toEqual(pendingDecisions(store.history(id), Date.now()))
    store.unignoreAsk(id, second.seq)
    expect(store.decisions(id)).toEqual(pendingDecisions(store.history(id), Date.now()))
  }
  store.close()
})

it('keeps deletions across a reopen', () => {
  const store = createStore(file)
  store.append('chief', { kind: 'user', text: 'a' })
  store.append('chief', { kind: 'bot', text: 'b' })
  store.deleteMessages('chief', [1])
  store.close()
  expect(texts(createStore(file).history('chief'))).toEqual(['b'])
})

it('leaves the sidebar in sync with the roster if writing the roster fails', () => {
  const store = createStore(file)
  const original = SidebarState.parse({ bots: [MAIN_BOT] })
  store.saveSidebar(original)
  raw(
    "create trigger fail_roster before update on kv when new.key = 'state' begin select raise(abort, 'disk full'); end",
  )
  const renamed = { ...MAIN_BOT, name: '新名字' }
  expect(() => store.saveSidebar({ ...original, bots: [renamed] })).toThrow('disk full')
  expect(store.sidebar()).toEqual(original)
  expect(store.get().bots[MAIN_BOT.id].name).toBe(MAIN_BOT.name)
})

it('keeps the whole bot when deleting it fails while saving the remaining brains', () => {
  const store = createStore(file)
  store.syncRoster([{ id: 'chief', name: 'CEO' }])
  store.append('chief', { kind: 'user', text: '保留' })
  raw("create trigger fail_save before update on kv begin select raise(abort, 'disk full'); end")
  expect(() => store.deleteBot('chief')).toThrow('disk full')
  expect(store.get().roster).toContain('chief')
  expect(texts(store.history('chief'))).toEqual(['保留'])
})

it('deletes a bot with its chat, task, usage and place in the recycle bin', () => {
  const lead = { id: 'lead', name: '开源负责人', shape: 'blob' as const, color: '#1E1E22' }
  const store = createStore(file)
  store.addBot(lead, '管开源治理')
  store.saveSidebar(SidebarState.parse({ bots: [MAIN_BOT], dismissed: [{ bot: lead, at: 1 }] }))
  store.append('lead', { kind: 'user', text: 'a' })
  store.queue('lead', 'r1', { kind: 'user', text: 'b' })
  store.saveTask(task({ id: 't1', botId: 'lead', requestedBy: 'lead' }))
  store.append('t1', { kind: 'from-bot', from: 'lead', text: '查版本' })
  store.addUsage({
    at: 2,
    runId: 't1',
    transcriptId: 't1',
    botId: 'lead',
    model: 'deepseek-flash',
    input: 1,
    cached: 0,
    output: 1,
  })
  store.deleteBot('lead')
  expect(store.get().bots.lead).toBeUndefined()
  expect(store.get().roster).not.toContain('lead')
  expect(store.get().pending).toEqual([])
  expect(store.queuedBatches()).toEqual([])
  expect([store.history('lead'), store.range('t1', 1), store.tasksOf('lead', 10)]).toEqual([[], [], []])
  expect(store.usageRuns(0)).toEqual([])
  expect(store.sidebar()?.dismissed).toEqual([])
})
