// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CHAT_TEXT_KINDS, SIDEBAR_SEARCH_KINDS, snippetOf } from '../shared/chatSearch'
import { searchChatsFor } from './chatSearch'
import { createStore } from './store'
import type { Task } from './types'

let file: string

beforeEach(() => {
  file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chat-search-')), 'data', 'app.db')
})

afterEach(() => {
  vi.useRealTimers()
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

it('matches Chinese substrings through the trigram FTS index', () => {
  const store = createStore(file)
  store.append('chief', { kind: 'user', text: '刚才讨论了提交代码的事情' })
  const found = store.search.hits({ query: '提交代', kinds: SIDEBAR_SEARCH_KINDS, limit: 10 })
  expect(found.rows.map((row) => row.seq)).toEqual([1])
  store.close()
})

it('falls back to LIKE for short terms and requires all whitespace-separated terms to match', () => {
  const store = createStore(file)
  store.append('chief', { kind: 'user', text: '今天要提交周报' })
  store.append('chief', { kind: 'bot', text: '已经提交了代码和周报' })
  store.append('chief', { kind: 'user', text: '只说周报' })

  const single = store.search.hits({ query: '提交', kinds: SIDEBAR_SEARCH_KINDS, limit: 10 })
  expect(single.rows.map((row) => row.seq).sort()).toEqual([1, 2])

  const combined = store.search.hits({ query: '提交 代码', kinds: SIDEBAR_SEARCH_KINDS, limit: 10 })
  expect(combined.rows.map((row) => row.seq)).toEqual([2])
  store.close()
})

it('keeps mixed-length searches equivalent to matching every term literally with SQLite LIKE', () => {
  const store = createStore(file)
  const messages = [
    '发版计划 周报 GitHub PR',
    '发版计划 github',
    '周报 github pr',
    '周报 Café "foo" 100% a_b a\\b',
    '周报 CAFÉ foo 1000 axb',
    '周报 GitHub 发版计划',
  ]
  for (const text of messages) store.append('chief', { kind: 'user', text })
  store.deleteMessages('chief', [messages.length])

  for (const { query, expected } of [
    { query: '发版计划 周报', expected: [1] },
    { query: 'pr GITHUB', expected: [3, 1] },
    { query: '发版计划 周报 github', expected: [1] },
    { query: '周报 café', expected: [4] },
    { query: '周报 "foo" 100% a_b a\\b', expected: [4] },
    { query: 'foo % _ \\', expected: [4] },
    { query: '周报 pr\0suffix', expected: [3, 1] },
  ]) {
    const options = { query, kinds: SIDEBAR_SEARCH_KINDS, limit: 10 }
    const { rows } = store.search.hits(options)
    expect(
      rows.map((row) => row.seq),
      query,
    ).toEqual(expected)
    expect(store.search.groups(options), query).toMatchObject([
      { count: expected.length, latest: { seq: expected[0] } },
    ])
  }
  store.close()
})

it('treats quotes, wildcards, operators, and parentheses as literal characters without throwing', () => {
  const store = createStore(file)
  store.append('chief', { kind: 'user', text: '引号 "foo" 和星号 *star* 与 (括号) AND 逻辑' })
  store.append('chief', { kind: 'bot', text: '进度 100% 和下划线 foo_bar' })
  store.append('chief', { kind: 'user', text: '无关消息 1000 和 fooxbar' })

  expect(store.search.hits({ query: '"foo"', kinds: SIDEBAR_SEARCH_KINDS, limit: 10 }).rows).toHaveLength(1)
  expect(store.search.hits({ query: '*star*', kinds: SIDEBAR_SEARCH_KINDS, limit: 10 }).rows).toHaveLength(1)
  expect(store.search.hits({ query: 'AND', kinds: SIDEBAR_SEARCH_KINDS, limit: 10 }).rows).toHaveLength(1)
  expect(store.search.hits({ query: '(括号)', kinds: SIDEBAR_SEARCH_KINDS, limit: 10 }).rows).toHaveLength(1)
  expect(store.search.hits({ query: '100%', kinds: SIDEBAR_SEARCH_KINDS, limit: 10 }).rows.map((r) => r.seq)).toEqual([
    2,
  ])
  expect(store.search.hits({ query: '%', kinds: SIDEBAR_SEARCH_KINDS, limit: 10 }).rows.map((r) => r.seq)).toEqual([2])
  expect(store.search.hits({ query: '_', kinds: SIDEBAR_SEARCH_KINDS, limit: 10 }).rows.map((r) => r.seq)).toEqual([2])
  store.close()
})

it('matches English words case-insensitively on both FTS and LIKE paths', () => {
  const store = createStore(file)
  store.append('chief', { kind: 'user', text: 'Check GitHub PR status' })

  expect(store.search.hits({ query: 'github', kinds: SIDEBAR_SEARCH_KINDS, limit: 10 }).rows).toHaveLength(1)
  expect(store.search.hits({ query: 'pr', kinds: SIDEBAR_SEARCH_KINDS, limit: 10 }).rows).toHaveLength(1)
  store.close()
})

it('removes deleted messages from search results', () => {
  const store = createStore(file)
  store.append('chief', { kind: 'user', text: '保留的秘密消息' })
  store.append('chief', { kind: 'bot', text: '删掉的秘密消息' })
  store.deleteMessages('chief', [2])

  const found = store.search.hits({ query: '秘密消息', kinds: SIDEBAR_SEARCH_KINDS, limit: 10 })
  expect(found.rows.map((row) => row.seq)).toEqual([1])
  store.close()
})

it('excludes task transcripts from search results', () => {
  const store = createStore(file)
  store.saveTask(task({ id: 't1', botId: 'chief' }))
  store.append('t1', { kind: 'from-bot', from: 'chief', text: '任务里的秘密暗号' })
  store.append('t1', { kind: 'bot', text: '任务过程中的秘密暗号' })
  store.append('chief', { kind: 'user', text: '聊天里的秘密暗号' })

  const found = store.search.hits({ query: '秘密暗号', kinds: CHAT_TEXT_KINDS, limit: 10 })
  expect(found.rows.map((row) => row.transcriptId)).toEqual(['chief'])
  store.close()
})

it('removes a bot transcript from the index when the bot is deleted', () => {
  const store = createStore(file)
  store.addBot({ id: 'lead', name: '负责人', shape: 'blob', color: '#1E1E22' }, '负责项目')
  store.append('lead', { kind: 'user', text: '离职前的架构讨论' })
  store.append('chief', { kind: 'user', text: '主线的架构讨论' })
  store.deleteBot('lead')

  const found = store.search.hits({ query: '架构讨论', kinds: SIDEBAR_SEARCH_KINDS, limit: 10 })
  expect(found.rows.map((row) => row.transcriptId)).toEqual(['chief'])
  store.close()
})

it('orders hits newest first and counts hits per bot accurately', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const store = createStore(file)
  vi.setSystemTime(1000)
  store.append('secretary', { kind: 'user', text: '发版计划第一版' })
  vi.setSystemTime(2000)
  store.append('chief', { kind: 'user', text: '发版计划讨论' })
  vi.setSystemTime(3000)
  store.append('secretary', { kind: 'bot', text: '发版计划第二版' })
  vi.setSystemTime(4000)
  store.append('chief', { kind: 'bot', text: '发版计划定稿' })
  vi.setSystemTime(5000)
  store.append('dismissed', { kind: 'user', text: '离职的发版计划' })

  const overview = searchChatsFor(store.search, { query: '发版计划' }, ['chief', 'secretary'])
  expect(
    overview.groups.map((group) => ({ botId: group.botId, count: group.count, latestAt: group.latestAt })),
  ).toEqual([
    { botId: 'chief', count: 2, latestAt: 4000 },
    { botId: 'secretary', count: 2, latestAt: 3000 },
  ])
  expect(overview.groups[0].hits).toHaveLength(1)
  expect(overview.groups[0].hits[0].seq).toBe(2)

  const detail = searchChatsFor(store.search, { query: '发版计划', botId: 'secretary' }, ['chief', 'secretary'])
  expect(detail.groups).toHaveLength(1)
  expect(detail.groups[0].count).toBe(2)
  expect(detail.groups[0].hits.map((hit) => hit.seq)).toEqual([2, 1])

  const dismissed = searchChatsFor(store.search, { query: '发版计划', botId: 'dismissed' }, ['chief', 'secretary'])
  expect(dismissed.groups).toEqual([])
  store.close()
})

it('backfills existing entries on migration while skipping deleted messages and task transcripts', () => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`
    create table entries (transcript_id text not null, seq integer not null, data text not null, primary key (transcript_id, seq)) strict;
    create table kv (key text primary key, value text not null) strict;
    create table tasks (id text primary key, bot_id text not null, data text not null) strict;
    create table deleted (transcript_id text not null, seq integer not null, primary key (transcript_id, seq)) strict;
    create table usage (at integer not null, run_id text not null, transcript_id text not null, bot_id text not null, model text not null, input integer not null, cached integer not null, output integer not null) strict;
    create table task_processes (task_id text primary key, data text not null) strict;
    pragma user_version = 10;
  `)
  const insertEntry = db.prepare('insert into entries (transcript_id, seq, data) values (?, ?, ?)')
  insertEntry.run('chief', 1, JSON.stringify({ kind: 'user', seq: 1, at: 100, text: '迁移前的历史消息' }))
  insertEntry.run('chief', 2, JSON.stringify({ kind: 'bot', seq: 2, at: 200, text: '已删除的历史消息' }))
  insertEntry.run('chief', 3, JSON.stringify({ kind: 'tool', seq: 3, at: 300, name: 'read_file', output: '历史消息' }))
  insertEntry.run(
    't1',
    1,
    JSON.stringify({ kind: 'from-bot', seq: 1, at: 400, from: 'chief', text: '任务里的历史消息' }),
  )
  insertEntry.run(
    'chief',
    4,
    JSON.stringify({
      kind: 'task-result',
      seq: 4,
      at: 500,
      taskId: 't1',
      title: '日报标题',
      status: 'done',
      text: '正文',
    }),
  )
  db.prepare('insert into tasks (id, bot_id, data) values (?, ?, ?)').run('t1', 'chief', JSON.stringify(task()))
  db.prepare('insert into deleted (transcript_id, seq) values (?, ?)').run('chief', 2)
  db.close()

  const store = createStore(file)
  const sidebarHits = store.search.hits({ query: '历史消息', kinds: SIDEBAR_SEARCH_KINDS, limit: 10 })
  expect(sidebarHits.rows.map((row) => ({ id: row.transcriptId, seq: row.seq }))).toEqual([{ id: 'chief', seq: 1 }])

  const allHits = store.search.hits({ query: '日报标题', kinds: CHAT_TEXT_KINDS, limit: 10 })
  expect(allHits.rows.map((row) => row.seq)).toEqual([4])
  store.close()
})

it('builds snippets with marked spans, ellipses on long text, and stripped Markdown', () => {
  const prefix = '前'.repeat(40)
  const suffix = '后'.repeat(70)
  const markdown = `${prefix} **重要[提交](bot:chief)** 和 \`代码\` ${suffix}`
  const parts = snippetOf(markdown, '提交 代码')

  const joined = parts.map((part) => part.text).join('')
  expect(joined.startsWith('…')).toBe(true)
  expect(joined.endsWith('…')).toBe(true)
  expect(joined).not.toContain('**')
  expect(joined).not.toContain('bot:chief')
  expect(joined).not.toContain('`')
  expect(parts.filter((part) => part.marked).map((part) => part.text)).toEqual(['提交', '代码'])

  const phrase = snippetOf('作者 19:40 推送，已在接口处补注释，现 4 提交 17 文件', '释，现 4 提')
  expect(phrase.filter((part) => part.marked).map((part) => part.text)).toEqual(['释，现 4 提'])

  const fallback = snippetOf('看这个 [文档](https://example.com/secret-token)', 'secret-token')
  expect(fallback).toEqual([{ text: '看这个 文档', marked: false }])
})
