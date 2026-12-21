import { expect, it } from 'vitest'
import type { Entry } from '../shared/bridge'
import type { Trace } from '../shared/debug'
import { harnessState, type ThreadEvent, type Threads } from './harnessState'
import { dutyOf } from '../shared/duty'
import { pendingDecisions } from '../shared/decisions'

const user = (seq: number, text: string): Entry => ({ seq, at: seq, kind: 'user', text })
const reply = (seq: number, text: string): Entry => ({ seq, at: seq, kind: 'bot', text })
const run = (events: ThreadEvent[], state: Threads = {}) => events.reduce(harnessState, state)
const NO_MODELS = { main: null, chat: null, tasks: null }

it('keeps entries in order and without duplicates, whatever order they arrive in', () => {
  const state = run([
    { kind: 'entry', botId: 'chief', entry: user(2, 'b') },
    { kind: 'entry', botId: 'chief', entry: user(1, 'a') },
    { kind: 'entry', botId: 'chief', entry: user(2, 'b') },
  ])
  expect(state.chief.entries.map((entry) => entry.seq)).toEqual([1, 2])
})

it('replaces the streamed draft with the committed reply and remembers it as the preview', () => {
  const state = run([
    { kind: 'streaming', botId: 'chief', text: '正在' },
    { kind: 'entry', botId: 'chief', entry: reply(1, '好了') },
  ])
  expect(state.chief).toMatchObject({ isStreaming: false, preview: '好了' })
})

it('keeps the draft while the user entry of the same turn arrives', () => {
  const state = run([
    { kind: 'streaming', botId: 'chief', text: '正在' },
    { kind: 'entry', botId: 'chief', entry: user(1, '你好') },
  ])
  expect(state.chief.isStreaming).toBe(true)
})

it('ends the draft when the streamed text is cleared', () => {
  const state = run([
    { kind: 'streaming', botId: 'chief', text: '正在' },
    { kind: 'streaming', botId: 'chief', text: '' },
  ])
  expect(state.chief.isStreaming).toBe(false)
})

it('tracks progress only while a turn is running', () => {
  const busy: ThreadEvent = { kind: 'busy', botId: 'chief', busy: true, runId: 'r1', since: 100, draw: 0.5 }
  const working = run([busy, { kind: 'activity', botId: 'chief', activity: { kind: 'typing' } }])
  expect(working.chief.progress).toEqual({ runId: 'r1', activity: { kind: 'typing' }, since: 100, draw: 0.5 })
  expect(run([{ ...busy, busy: false }], working).chief.progress).toBeUndefined()
  const idle = run([{ kind: 'activity', botId: 'chief', activity: { kind: 'typing' } }])
  expect(idle).toEqual({}) // a late activity after the turn ended changes nothing
})

it('shows an error until the next message is sent', () => {
  const failed = run([{ kind: 'error', botId: 'chief', message: '余额不足' }])
  expect(failed.chief.error).toBe('余额不足')
  expect(run([{ kind: 'sent', botId: 'chief', quoteSeq: null }], failed).chief.error).toBeUndefined()
})

it('keeps a model error with the duty request when the send itself completes normally', () => {
  const failed = run([
    { kind: 'sent', botId: 'chief', quoteSeq: null, isDutyRequest: true },
    { kind: 'error', botId: 'chief', message: '没能生成职责卡' },
    { kind: 'duty-request-finished', botId: 'chief' },
  ])
  expect(failed.chief.dutyRequest).toEqual({ error: '没能生成职责卡' })
  const next = run([{ kind: 'sent', botId: 'chief', quoteSeq: null }], failed)
  expect(next.chief.dutyRequest).toBeUndefined()
})

it('drops the error of the last turn once the next one starts, even one a task result started', () => {
  const failed = run([{ kind: 'error', botId: 'chief', message: '连不上模型服务' }])
  const next = run([{ kind: 'busy', botId: 'chief', busy: true, runId: 'r1', since: 100, draw: 0.5 }], failed)
  expect(next.chief.error).toBeUndefined()
})

it('shows the messages waiting for the next turn, replacing the list each time', () => {
  const waiting = run([
    { kind: 'queued', botId: 'chief', texts: ['B'] },
    { kind: 'queued', botId: 'chief', texts: ['B', 'C'] },
  ])
  expect(waiting.chief.queued).toEqual(['B', 'C'])
  expect(run([{ kind: 'queued', botId: 'chief', texts: [] }], waiting).chief.queued).toEqual([])
})

it('hides a queued answer only in its own chat until the matching reply is recorded', () => {
  const waiting = run([
    { kind: 'sent', botId: 'chief', quoteSeq: 1 },
    { kind: 'sent', botId: 'chief', quoteSeq: 2 },
    { kind: 'queued', botId: 'chief', texts: ['好', '行'] },
    {
      kind: 'entry',
      botId: 'flow',
      entry: { kind: 'user', seq: 3, at: 3, text: '好', quote: { seq: 1, text: '订吗' } },
    },
  ])
  expect(waiting.chief.answering).toEqual([1, 2])
  const answered = run(
    [
      {
        kind: 'entry',
        botId: 'chief',
        entry: { kind: 'user', seq: 3, at: 3, text: '好', quote: { seq: 1, text: '订吗' } },
      },
      { kind: 'deleted', botId: 'chief', seqs: [3], count: 2, preview: { reply: '', lastAt: 2 } },
    ],
    waiting,
  )
  expect(answered.chief.answering).toEqual([2])
})

it('allows a question to be answered again if the turn failed before recording the reply', () => {
  const state = run([
    { kind: 'sent', botId: 'chief', quoteSeq: 1 },
    { kind: 'error', botId: 'chief', code: 'no-key', message: '没有模型' },
  ])
  expect(state.chief.answering).toEqual([])
})

it('releases only the failed reply when another question is still queued', () => {
  const state = run([
    { kind: 'sent', botId: 'chief', quoteSeq: 1 },
    { kind: 'sent', botId: 'chief', quoteSeq: 2 },
    { kind: 'send-failed', botId: 'chief', quoteSeq: 2, message: '发送失败' },
  ])
  expect(state.chief).toMatchObject({ answering: [1], error: '发送失败' })
})

it('merges loaded history with entries that arrived while it was loading', () => {
  const panel = {
    duty: dutyOf(''),
    routines: [routine(false)],
    flows: [],
    skills: [],
    miniApps: [],
    library: [],
    tasks: [],
    models: NO_MODELS,
  }
  const state = run([
    { kind: 'entry', botId: 'chief', entry: reply(3, '新的') },
    { kind: 'loaded', botId: 'chief', entries: [user(1, 'a'), reply(2, 'b')], panel },
  ])
  expect(state.chief.entries.map((entry) => entry.seq)).toEqual([1, 2, 3])
  expect(state.chief.panel).toEqual(panel)
})

it('appends across gaps without changing the loaded history and keeps late or repeated entries in order', () => {
  const first = run([{ kind: 'entry', botId: 'chief', entry: reply(5, 'c') }])
  const loaded = run(
    [{ kind: 'loaded', botId: 'chief', entries: [user(1, 'a'), reply(5, 'c')], panel: first.chief.panel }],
    first,
  )
  const appended = run([{ kind: 'entry', botId: 'chief', entry: user(9, 'd') }], loaded)
  const caughtUp = run(
    [
      { kind: 'entry', botId: 'chief', entry: user(9, 'd') },
      { kind: 'entry', botId: 'chief', entry: reply(3, 'b') },
    ],
    appended,
  )
  expect(loaded.chief.entries.map((entry) => entry.seq)).toEqual([1, 5])
  expect(appended.chief.entries.map((entry) => entry.seq)).toEqual([1, 5, 9])
  expect(caughtUp.chief.entries.map((entry) => entry.seq)).toEqual([1, 3, 5, 9])
})

it('keeps panel changes that arrived while the history was loading over the loaded panel', () => {
  const done = taskOf('日报')
  const panel = {
    duty: dutyOf(''),
    routines: [routine(false)],
    flows: [],
    skills: [],
    miniApps: [],
    library: [],
    tasks: [{ ...done, status: 'running' as const }],
    models: NO_MODELS,
  }
  const state = run([
    { kind: 'tasks', botId: 'chief', tasks: [done] },
    { kind: 'loaded', botId: 'chief', entries: [], panel },
  ])
  expect(state.chief.panel).toEqual({ ...panel, tasks: [done] })
})

it('replaces the panel routines when the bot changes them, keeping the library', () => {
  const library = [{ kind: 'doc' as const, path: '周报.md', writtenAt: 1 }]
  const state = run([
    {
      kind: 'loaded',
      botId: 'chief',
      entries: [],
      panel: {
        duty: dutyOf(''),
        routines: [routine(false)],
        flows: [],
        skills: [],
        miniApps: [],
        library,
        tasks: [],
        models: NO_MODELS,
      },
    },
    { kind: 'routines', botId: 'chief', routines: [routine(true)] },
  ])
  expect(state.chief.panel).toEqual({
    duty: dutyOf(''),
    routines: [routine(true)],
    flows: [],
    skills: [],
    miniApps: [],
    library,
    tasks: [],
    models: NO_MODELS,
  })
})

it('replaces the panel library when the bot writes a file, keeping the routines', () => {
  const library = [{ kind: 'doc' as const, path: 'github/日报.md', writtenAt: 2 }]
  const state = run([
    {
      kind: 'loaded',
      botId: 'chief',
      entries: [],
      panel: {
        duty: dutyOf(''),
        routines: [routine(true)],
        flows: [],
        skills: [],
        miniApps: [],
        library: [],
        tasks: [],
        models: NO_MODELS,
      },
    },
    { kind: 'library', botId: 'chief', library },
  ])
  expect(state.chief.panel).toEqual({
    duty: dutyOf(''),
    routines: [routine(true)],
    flows: [],
    skills: [],
    miniApps: [],
    library,
    tasks: [],
    models: NO_MODELS,
  })
})

it('replaces the panel tasks when they change, keeping the routines and the library', () => {
  const library = [{ kind: 'doc' as const, path: 'github/日报.md', writtenAt: 2 }]
  const task = {
    id: 't1',
    title: '日报',
    status: 'running' as const,
    statusText: '',
    createdAt: 1,
    endedAt: null,
    requestedBy: null,
    isRoutine: false,
  }
  const state = run([
    {
      kind: 'loaded',
      botId: 'chief',
      entries: [],
      panel: {
        duty: dutyOf(''),
        routines: [routine(true)],
        flows: [],
        skills: [],
        miniApps: [],
        library,
        tasks: [],
        models: NO_MODELS,
      },
    },
    { kind: 'tasks', botId: 'chief', tasks: [task] },
  ])
  expect(state.chief.panel).toEqual({
    duty: dutyOf(''),
    routines: [routine(true)],
    flows: [],
    skills: [],
    miniApps: [],
    library,
    tasks: [task],
    models: NO_MODELS,
  })
})

it('replaces the panel flows when the bot saves one, keeping the rest of the panel', () => {
  const library = [{ kind: 'doc' as const, path: 'release/v0.9.md', writtenAt: 2 }]
  const flow = { id: 'f1', name: '发版说明', when: '发版前', steps: ['列 PR'], notes: [], updatedAt: 1 }
  const state = run([
    {
      kind: 'loaded',
      botId: 'chief',
      entries: [],
      panel: {
        duty: dutyOf(''),
        routines: [routine(true)],
        flows: [],
        skills: [],
        miniApps: [],
        library,
        tasks: [],
        models: NO_MODELS,
      },
    },
    { kind: 'flows', botId: 'chief', flows: [flow] },
  ])
  expect(state.chief.panel).toEqual({
    duty: dutyOf(''),
    routines: [routine(true)],
    flows: [flow],
    skills: [],
    miniApps: [],
    library,
    tasks: [],
    models: NO_MODELS,
  })
})

it('replaces the models the panel shows when the bot switches its chat model', () => {
  const models = { main: 'deepseek-flash', chat: { accountId: 'kimi', model: 'kimi-k2', isGone: false }, tasks: null }
  const state = run([{ kind: 'models', botId: 'chief', models }])
  expect(state.chief.panel.models).toEqual(models)
})

it('lets a reply that already arrived win over the loaded preview', () => {
  const state = run([
    { kind: 'entry', botId: 'chief', entry: reply(1, '新回复') },
    {
      kind: 'previews',
      previews: { chief: { reply: '旧回复', lastAt: 0 }, flow: { reply: '已记录', lastAt: 0 } },
    },
  ])
  expect([state.chief.preview, state.flow.preview]).toEqual(['新回复', '已记录'])
})

it('learns when each chat last had an entry, or that it never had one', () => {
  const state = run([
    { kind: 'previews', previews: { flow: { reply: '已记录', lastAt: 40 }, draft: { reply: '', lastAt: null } } },
  ])
  expect([state.flow.lastAt, state.draft.lastAt]).toEqual([40, null])
})

it('moves the time of the last entry with every new one, whatever its kind', () => {
  const state = run([{ kind: 'entry', botId: 'chief', entry: user(7, '在吗') }])
  expect(state.chief.lastAt).toBe(7)
})

it('lets an entry that already arrived win over the loaded time of the last one', () => {
  const state = run([
    { kind: 'entry', botId: 'chief', entry: user(7, '在吗') },
    { kind: 'previews', previews: { chief: { reply: '', lastAt: 3 } } },
  ])
  expect(state.chief.lastAt).toBe(7)
})

it('lets a count of what waits on the user that already arrived win over the startup snapshot', () => {
  const state = run([
    { kind: 'decisions', botId: 'chief', count: 0 },
    { kind: 'decision-counts', counts: { chief: 2, flow: 1 } },
  ])
  expect([state.chief.decisions, state.flow.decisions]).toEqual([0, 1])
})

it('fills in the tasks and routines of every bot from the startup snapshot', () => {
  const state = run([{ kind: 'tasks-and-routines', byBot: { chief: { tasks: [], routines: [routine(true)] } } }])
  expect(state.chief.panel.routines).toEqual([routine(true)])
})

it('lets tasks that already changed win over the startup snapshot', () => {
  const state = run([
    { kind: 'tasks', botId: 'chief', tasks: [] },
    { kind: 'tasks-and-routines', byBot: { chief: { tasks: [{ ...taskOf('旧'), status: 'running' }], routines: [] } } },
  ])
  expect(state.chief.panel.tasks).toEqual([])
})

function taskOf(title: string) {
  return {
    id: title,
    title,
    status: 'done' as const,
    statusText: '',
    createdAt: 1,
    endedAt: 2,
    requestedBy: null,
    isRoutine: false,
  }
}

function routine(isEnabled: boolean) {
  return { id: 'r1', name: '简报', timezone: 'Asia/Shanghai', isEnabled, nextRunAt: isEnabled ? 1 : null }
}

const trace = (id: string, startedAt: number, endedAt: number | null = null): Trace => ({
  id,
  title: id,
  startedAt,
  endedAt,
  maxSteps: 12,
  inputs: [],
  compaction: null,
  steps: [],
  finishReason: null,
  error: null,
  usage: null,
})
const report = (next: Trace): ThreadEvent => ({ kind: 'trace', botId: 'chief', trace: next })

it('keeps one report per run, the newest in place of the older', () => {
  const state = run([report(trace('chief', 1)), report(trace('t1', 2)), report(trace('chief', 1, 5))])
  expect(state.chief.traces.map((known) => [known.id, known.endedAt])).toEqual([
    ['t1', null],
    ['chief', 5],
  ])
})

it('keeps the chat run while older task runs make way for newer ones', () => {
  const tasks = Array.from({ length: 7 }, (_, index) => report(trace(`t${index}`, index + 2)))
  const state = run([report(trace('chief', 1)), ...tasks])
  expect(state.chief.traces.map((known) => known.id)).toEqual(['t6', 't5', 't4', 't3', 't2', 'chief'])
})

it('updates the chat and sidebar together when a reply is deleted on any device', () => {
  const state = run([
    { kind: 'entry', botId: 'chief', entry: user(1, 'a') },
    { kind: 'entry', botId: 'chief', entry: reply(2, 'b') },
    { kind: 'entry', botId: 'chief', entry: reply(3, 'c') },
    { kind: 'sent', botId: 'chief', quoteSeq: 2 },
    { kind: 'sent', botId: 'chief', quoteSeq: 3 },
    { kind: 'decisions', botId: 'chief', count: 0 },
    { kind: 'deleted', botId: 'chief', seqs: [1, 3], count: 1, preview: { reply: 'b', lastAt: 2 } },
    { kind: 'decision-counts', counts: { chief: 0 } },
  ])
  expect(state.chief.entries.map((entry) => entry.seq)).toEqual([2])
  expect(state.chief).toMatchObject({ preview: 'b', lastAt: 2, decisions: 1, answering: [2] })
})

it('keeps a chat empty when a preview read before the deletion arrives late', () => {
  const state = run([
    { kind: 'deleted', botId: 'chief', seqs: [1], count: 0, preview: { reply: '', lastAt: null } },
    { kind: 'previews', previews: { chief: { reply: '旧回复', lastAt: 1 } } },
  ])
  expect(state.chief).toMatchObject({ preview: '', lastAt: null })
})

it('drops the record of an ignored ask once the user takes the ignore back', () => {
  const state = run([
    { kind: 'entry', botId: 'chief', entry: user(1, 'a') },
    { kind: 'entry', botId: 'chief', entry: { seq: 2, at: 0, kind: 'ask-ignored', ask: 1 } },
    { kind: 'entry', botId: 'chief', entry: { seq: 3, at: 0, kind: 'ask-ignored', ask: 9 } },
    { kind: 'unignored', botId: 'chief', seq: 1 },
  ])
  expect(state.chief.entries.map((entry) => entry.seq)).toEqual([1, 3])
})

it('retires outdated duty cards in both chats even if a chat was loading when the duty changed', () => {
  const card = (botId: string, seq: number, baseVersion = 0): Entry => ({
    kind: 'tool',
    seq,
    at: seq,
    name: 'propose_duty',
    output: { botId, offer: `offer${seq}`, baseVersion, plan: dutyOf('整理日程'), changes: [], isReviewOn: false },
  })
  const changed: ThreadEvent = { kind: 'duty', botId: 'secretary', duty: { ...dutyOf('整理日程'), version: 1 } }
  const state = run([
    { kind: 'entry', botId: 'chief', entry: card('secretary', 1) },
    { kind: 'entry', botId: 'chief', entry: card('chief', 2) },
    { kind: 'entry', botId: 'secretary', entry: card('secretary', 1) },
  ])
  expect(pendingDecisions(state.chief.entries, 5)).toHaveLength(2)
  const updated = run([changed], state)
  expect(pendingDecisions(updated.chief.entries, 5).map(({ seq }) => seq)).toEqual([2])
  expect(pendingDecisions(updated.secretary.entries, 5)).toEqual([])
  const late = run([
    changed,
    { kind: 'loaded', botId: 'chief', entries: state.chief.entries, panel: state.chief.panel },
  ])
  expect(pendingDecisions(late.chief.entries, 5).map(({ seq }) => seq)).toEqual([2])
  const next = run([{ kind: 'entry', botId: 'secretary', entry: card('secretary', 2, 1) }], updated)
  expect(pendingDecisions(next.secretary.entries, 5).map(({ seq }) => seq)).toEqual([2])
})
