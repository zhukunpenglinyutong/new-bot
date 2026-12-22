import { mobileReceipts } from './mobileReceipts'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { type Bot, MAIN_BOT_ID, type NewBot } from '../shared/bot'
import { Entry, type Preview, type ReportReview, TaskResult, UserInput } from '../shared/bridge'
import { chatOffer, checkDutyVersion, pendingDecisions } from '../shared/decisions'
import { dutyOf } from '../shared/duty'
import { strings } from '../shared/strings'
import { SidebarState } from '../shared/sidebar'
import { TaskProcess } from '../shared/taskProcess'
import { checkVersion, migrate } from './migrations'
import { chatHistory } from './chatHistory'
import { createChatSearch } from './chatSearch'
import { type BotBrain, type EntryInput, HarnessState, Task, type UsageCall, UsageRun } from './types'

// The manager starts with a fixed duty as the main bot; every other bot is shaped by its name and the user.
const defaultPurpose = (id: string) => (id === MAIN_BOT_ID ? strings().harness.store.mainBotDuty : '')

const EMPTY: HarnessState = { userFacts: [], bots: {}, roster: [], pending: [], onboardedAt: null }

// entries stay as written; a message the user deleted is listed in `deleted` and every read of messages skips it
const NOT_DELETED =
  'not exists (select 1 from deleted where deleted.transcript_id = entries.transcript_id and deleted.seq = entries.seq)'

const UNFINISHED_FIRST = 'unfinished desc, created_at desc'

const newBrain = (id: string, name: string): BotBrain => ({
  id,
  name,
  duty: dutyOf(defaultPurpose(id)),
  memories: [],
  summary: '',
  summarizedUpTo: 0,
  routines: [],
  flows: [],
  miniApps: [],
  skills: [],
  mcpServers: [],
})

/**
 * One SQLite file: transcripts in `entries` (append-only), a bot's chat under its id and a task's run under the task's id,
 * the messages the user deleted from them in `deleted`;
 * tasks in `tasks`; bot brains and the sidebar as JSON values in `kv`.
 */
export function createStore(file: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  try {
    db.exec('pragma journal_mode = wal')
    migrate(db)
  } catch (error) {
    db.close()
    throw error
  }

  const readValue = db.prepare('select value from kv where key = ?')
  const writeValue = db.prepare(
    'insert into kv (key, value) values (?, ?) on conflict (key) do update set value = excluded.value',
  )
  // case, not and: sqlite may evaluate json_extract first, and it throws on a hand-edited row that is not JSON
  // a user's save of a library file is noted in the chat without its text, which only the version history reads
  const readHistory = db.prepare(
    `select case when json_valid(data) then case when json_extract(data, '$.kind') = 'file-edit' then json_remove(data, '$.content') else data end else data end as data
     from entries where transcript_id = ? and ${NOT_DELETED} and case when json_valid(data) then
       json_extract(data, '$.kind') <> 'tool' or json_extract(data, '$.name') in
         ('save_flow', 'install_skill', 'propose_duty', 'ask_user', 'start_task', 'stop_task', 'amend_task')
     end order by seq`,
  )
  const readLastEntryAt = db.prepare(
    `select json_extract(data, '$.at') as at from entries where transcript_id = ? and ${NOT_DELETED} and json_valid(data) order by seq desc limit 1`,
  )
  const readLastReply = db.prepare(
    `select data from entries where transcript_id = ? and ${NOT_DELETED} and case when json_valid(data) then json_extract(data, '$.kind') = 'bot' end order by seq desc limit 1`,
  )
  const readDecisionEntries = db.prepare(
    `select data from entries where transcript_id = ? and decision_input = 1 and ${NOT_DELETED} order by seq`,
  )
  const readLastLegacyReply = db.prepare(
    `select data from entries where transcript_id = ? and seq <= ? and ${NOT_DELETED} and case when json_valid(data) then json_extract(data, '$.kind') = 'user' and json_extract(data, '$.quote') is null end order by seq desc limit 1`,
  )
  const readIgnores = db.prepare(
    `select seq from entries where transcript_id = ? and ${NOT_DELETED} and case when json_valid(data) then json_extract(data, '$.kind') = 'ask-ignored' and json_extract(data, '$.ask') = ? end`,
  )
  const readToolEntries = db.prepare(
    "select data from entries where (transcript_id = ? or transcript_id in (select id from tasks where bot_id = ?)) and case when json_valid(data) then json_extract(data, '$.kind') = 'tool' and json_extract(data, '$.name') = ? end order by json_extract(data, '$.at'), seq",
  )
  const readSkillUsage = db.prepare(
    `select used_skill as skill, count(*) as uses, max(json_extract(entries.data, '$.at')) as lastUsedAt
     from entries left join tasks on tasks.id = entries.transcript_id
     where used_skill is not null and coalesce(tasks.bot_id, entries.transcript_id) in (select value from json_each(?))
     group by used_skill`,
  )
  // Old Windows entries use backslashes. Compare both spellings without rewriting the original transcripts.
  const libraryPath = (field: string) => (path.sep === '\\' ? `replace(${field}, char(92), '/')` : field)
  const readLibraryWrites = db.prepare(
    `select ${libraryPath(CHANGED_FILE)} as file, json_extract(data, '$.at') as at from entries where ${OF_BOT} and case when json_valid(data) then ${LIBRARY_CHANGE} end order by at, seq`,
  )
  const readLibraryChanges = db.prepare(
    `select transcript_id, data from entries where ${OF_BOT} and case when json_valid(data) then (${LIBRARY_CHANGE}) and ${libraryPath(CHANGED_FILE)} = ${libraryPath('?')} end order by json_extract(data, '$.at'), seq`,
  )
  const readRange = db.prepare(
    `select data from entries where transcript_id = ? and seq between ? and ? and ${NOT_DELETED} order by seq`,
  )
  const readSeqs = db.prepare(
    `select seq from entries where transcript_id = ? and seq > ? and ${NOT_DELETED} order by seq`,
  )
  const readDeleted = db.prepare('select 1 from deleted where transcript_id = ? and seq = ?')
  const countMessages = db.prepare(
    `select count(*) as count from entries where transcript_id = ? and seq in (select value from json_each(?)) and ${NOT_DELETED} and case when json_valid(data) then json_extract(data, '$.kind') in ('user', 'bot', 'unsent') end`,
  )
  const insertDeleted = db.prepare('insert into deleted (transcript_id, seq) select ?, value from json_each(?)')
  const countDeleted = db.prepare('select count(*) as count from deleted where transcript_id = ? and seq <= ?')
  const deletedThrough = (id: string, seq: number) => Number(countDeleted.get(id, seq)?.count)
  const nextSeq = db.prepare('select coalesce(max(seq), 0) + 1 as seq from entries where transcript_id = ?')
  const insertEntry = db.prepare('insert into entries (transcript_id, seq, data) values (?, ?, ?)')
  const insertQueued = db.prepare('insert into queued (bot_id, run_id, data) values (?, ?, ?)')
  const readBatches = db.prepare('select bot_id, run_id from queued group by bot_id, run_id order by min(id)')
  const readQueued = db.prepare('select data from queued where bot_id = ? and run_id = ? order by id')
  const clearBatch = db.prepare('delete from queued where bot_id = ? and run_id = ?')
  const deleteQueued = db.prepare('delete from queued where bot_id = ?')
  const writeTask = db.prepare('insert or replace into tasks (id, bot_id, data, pending_result) values (?, ?, ?, ?)')
  const readPendingResults = db.prepare(
    'select pending_result as data from tasks where pending_result is not null order by rowid',
  )
  const delivered = db.prepare('update tasks set pending_result = null where id = ?')
  const discardResults = db.prepare(
    'update tasks set pending_result = null where requested_by = ? and pending_result is not null',
  )
  const readTask = db.prepare('select data from tasks where id = ?')
  const writeReportReview = db.prepare("update tasks set data = json_set(data, '$.reportReview', json(?)) where id = ?")
  const readTasksOf = db.prepare(`select data from tasks where bot_id = ? order by ${UNFINISHED_FIRST} limit ?`)
  const readOlderUnfinished = db.prepare(
    'select data from tasks where bot_id = ? and unfinished = 1 order by created_at desc limit -1 offset ?',
  )
  const readTasksRequestedBy = db.prepare(
    `select data from tasks where requested_by = ? order by ${UNFINISHED_FIRST} limit ?`,
  )
  const readUnfinishedTasks = db.prepare('select data from tasks where unfinished = 1 order by rowid')
  const insertUsage = db.prepare(
    'insert into usage (at, run_id, transcript_id, bot_id, model, input, cached, output) values (?, ?, ?, ?, ?, ?, ?, ?)',
  )
  const readUsageRuns = db.prepare(
    'select min(at) as at, run_id as runId, transcript_id as transcriptId, bot_id as botId, model, sum(input) as input, sum(cached) as cached, sum(output) as output from usage where at >= ? group by run_id, transcript_id, bot_id, model',
  )
  const readFirstUsage = db.prepare('select min(at) as at from usage')
  const deleteEntries = db.prepare(
    'delete from entries where transcript_id = ? or transcript_id in (select id from tasks where bot_id = ?)',
  )
  const deleteDeleted = db.prepare(
    'delete from deleted where transcript_id = ? or transcript_id in (select id from tasks where bot_id = ?)',
  )
  const deleteTasks = db.prepare('delete from tasks where bot_id = ?')
  const writeProcess = db.prepare('insert or replace into task_processes (task_id, data) values (?, ?)')
  const readProcess = db.prepare('select data from task_processes where task_id = ?')
  const deleteProcesses = db.prepare(
    'delete from task_processes where task_id in (select id from tasks where bot_id = ?)',
  )
  const deleteUsage = db.prepare('delete from usage where bot_id = ?')
  const deleteLegacyReplies = db.prepare("delete from kv where key = 'legacyReplyThrough:' || ?")

  const value = (key: string) => readValue.get(key)?.value
  let state: HarnessState = load()
  const emptySummary = { summary: '', summarizedUpTo: 0, summarizedDeletions: 0 }
  for (const [id, bot] of Object.entries(state.bots)) {
    if (bot.summarizedUpTo && deletedThrough(id, bot.summarizedUpTo) !== (bot.summarizedDeletions ?? 0))
      updateBot(id, emptySummary)
  }

  function load(): HarnessState {
    const stored = value('state')
    if (typeof stored !== 'string') return EMPTY
    try {
      return HarnessState.parse(JSON.parse(stored))
    } catch (error) {
      // keep the broken value (e.g. a hand edit with a typo) instead of overwriting memories with an empty state
      const backup = `state.corrupt-${Date.now()}`
      writeValue.run(backup, stored)
      console.error(`stored state unreadable, kept as ${backup}:`, error)
      return EMPTY
    }
  }

  function save(next: HarnessState) {
    writeValue.run('state', JSON.stringify(next))
    state = next
  }

  function transaction<T>(write: () => T): T {
    const previous = state
    db.exec('begin')
    try {
      const result = write()
      db.exec('commit')
      return result
    } catch (error) {
      state = previous
      if (db.isTransaction) db.exec('rollback')
      throw error
    }
  }

  function updateBot(botId: string, patch: Partial<BotBrain>) {
    const bot = state.bots[botId]
    if (!bot) throw new Error(strings().harness.unknownBot(botId))
    save({ ...state, bots: { ...state.bots, [botId]: { ...bot, ...patch } } })
  }

  function append(transcriptId: string, input: EntryInput): Entry {
    const entry: Entry = { ...input, seq: Number(nextSeq.get(transcriptId)?.seq), at: Date.now() }
    insertEntry.run(transcriptId, entry.seq, JSON.stringify(entry))
    if (input.kind === 'task-result') delivered.run(input.taskId)
    return entry
  }

  function task(id: string): Task | undefined {
    const [saved] = parseRows(Task, readTask.all(id))
    return saved
  }

  function saveTask(task: Task, result?: TaskResult) {
    writeTask.run(task.id, task.botId, JSON.stringify(task), result ? JSON.stringify(result) : null)
  }

  function hide(transcriptId: string, seqs: number[]) {
    const through = state.bots[transcriptId]?.summarizedUpTo ?? 0
    transaction(() => {
      insertDeleted.run(transcriptId, JSON.stringify(seqs))
      if (seqs.some((seq) => seq <= through)) updateBot(transcriptId, emptySummary)
    })
  }

  function syncRoster(bots: Pick<Bot, 'id' | 'name'>[]): NewBot[] {
    const ids = new Set(bots.map((b) => b.id))
    const pending = state.pending.filter((p) => !ids.has(p.id))
    const next = { ...state.bots }
    for (const b of bots) next[b.id] = next[b.id] ? { ...next[b.id], name: b.name } : newBrain(b.id, b.name)
    save({ ...state, bots: next, roster: [...ids, ...pending.map((p) => p.id)], pending })
    return pending
  }

  /** null until the renderer saves one. */
  function readSidebar(): SidebarState | null {
    const stored = value('sidebar')
    if (typeof stored !== 'string') return null
    try {
      const parsed = SidebarState.safeParse(JSON.parse(stored))
      return parsed.success ? parsed.data : null
    } catch {
      return null // not JSON: the renderer starts from its initial sidebar and overwrites it on the next change
    }
  }

  const legacyThrough = (botId: string) => Number(value(`legacyReplyThrough:${botId}`) ?? 0)
  const dutyVersion = (botId: string) => state.bots[botId]?.duty.version

  function decisionEntries(botId: string) {
    const entries = parseRows(Entry, readDecisionEntries.all(botId)).map((entry) =>
      checkDutyVersion(entry, dutyVersion),
    )
    const through = legacyThrough(botId)
    if (through) {
      const [reply] = parseRows(Entry, readLastLegacyReply.all(botId, through))
      if (reply?.kind === 'user') entries.push({ ...reply, isLegacyReply: true })
    }
    return entries
  }

  const decisionsOf = (botId: string) => pendingDecisions(decisionEntries(botId), Date.now())

  return {
    mobile: mobileReceipts(db, transaction),
    get: () => state,
    update: (fn: (s: HarnessState) => HarnessState) => save(fn(state)),
    updateBot,
    deletedThrough,
    wasDeleted: (id: string, seq: number) => Boolean(readDeleted.get(id, seq)),
    seqsAfter: (id: string, after: number) => readSeqs.all(id, after).map((row) => Number(row.seq)),
    history(transcriptId: string) {
      const entries = parseRows(Entry, readHistory.all(transcriptId))
      return chatHistory(entries, transcriptId, legacyThrough(transcriptId), dutyVersion, task)
    },
    search: createChatSearch(db),
    /** Entries `from`..`to` by seq (to the end by default), tool records included. */
    range: (transcriptId: string, from: number, to = Number.MAX_SAFE_INTEGER) =>
      parseRows(Entry, readRange.all(transcriptId, from, to)),
    lastEntry(transcriptId: string): Entry | undefined {
      const seq = Number(nextSeq.get(transcriptId)?.seq) - 1
      return parseRows(Entry, readRange.all(transcriptId, seq, seq))[0]
    },
    preview(transcriptId: string): Preview {
      const [entry] = parseRows(Entry, readLastReply.all(transcriptId))
      const at = readLastEntryAt.get(transcriptId)?.at
      return { reply: entry?.kind === 'bot' ? entry.text : '', lastAt: typeof at === 'number' ? at : null }
    },
    toolEntries: (botId: string, name: string) => parseRows(Entry, readToolEntries.all(botId, botId, name)),
    skillUsage(botIds: string[]) {
      const rows = SkillUsage.array().parse(readSkillUsage.all(JSON.stringify(botIds)))
      return new Map(rows.map(({ skill, ...usage }) => [skill, usage]))
    },
    /** Each file a bot's tasks wrote or edited, or the user saved in its library, and when: oldest first. */
    libraryWrites: (botId: string) =>
      readLibraryWrites.all(botId, botId).flatMap((row) => {
        const parsed = LibraryWrite.safeParse(row)
        return parsed.success ? [parsed.data] : []
      }),
    /** Those records of one file, whole, with the transcript of each. */
    libraryChanges: (botId: string, file: string) =>
      readLibraryChanges
        .all(botId, botId, file)
        .flatMap((row) => parseRows(Entry, [row]).map((entry) => ({ transcriptId: String(row.transcript_id), entry }))),
    /** The asks in a chat still waiting on the user, read from only the entries that tell. */
    decisions: decisionsOf,
    chatOffer: (botId: string, offerId: string) => chatOffer(decisionEntries(botId), offerId, Date.now()),
    decisionCount: (botId: string) => decisionsOf(botId).length,
    /** Takes back the user ignoring the ask at askSeq: the records saying so are hidden from every read, so it waits again. */
    unignoreAsk(transcriptId: string, askSeq: number) {
      const seqs = readIgnores.all(transcriptId, askSeq).map((row) => Number(row.seq))
      hide(transcriptId, seqs)
    },
    append(transcriptId: string, input: EntryInput) {
      if (input.kind === 'task-result') return transaction(() => append(transcriptId, input))
      return append(transcriptId, input)
    },
    queue(botId: string, runId: string, input: UserInput) {
      insertQueued.run(botId, runId, JSON.stringify(input))
    },
    queuedBatches: () =>
      readBatches.all().map(({ bot_id, run_id }) => ({
        botId: String(bot_id),
        runId: String(run_id),
        inputs: parseRows(UserInput, readQueued.all(bot_id, run_id)),
      })),
    appendTurn(botId: string, runId: string, inputs: EntryInput[]) {
      return transaction(() => {
        const entries = inputs.map((input) => append(botId, input))
        clearBatch.run(botId, runId)
        return entries
      })
    },
    /** Hides user and bot messages of a chat from every read; the entries themselves are kept as written. */
    deleteMessages(transcriptId: string, seqs: number[]) {
      const unique = [...new Set(seqs)]
      const list = JSON.stringify(unique)
      if (Number(countMessages.get(transcriptId, list)?.count) !== unique.length)
        throw new Error(strings().harness.store.chatOnly)
      hide(transcriptId, unique)
    },
    saveTask,
    saveReportReviews(botId: string, reviews: ReportReview[]) {
      transaction(() => {
        for (const { taskId, replySeq, isUnchanged } of reviews) {
          const saved = task(taskId)
          if (saved?.requestedBy !== botId || saved.status !== 'done' || readDeleted.get(botId, replySeq))
            throw new Error(strings().harness.chat.reviewUnavailable)
          writeReportReview.run(JSON.stringify({ replySeq, isUnchanged }), taskId)
        }
      })
    },
    deliverAmendment(taskId: string, index: number) {
      const current = task(taskId)
      const change = current?.amendments?.[index]
      if (!current?.amendments || current.status !== 'running' || !change || change.isDelivered) return
      const amendments = current.amendments.map((item, position) =>
        position === index ? { ...item, isDelivered: true } : item,
      )
      transaction(() => {
        append(taskId, { kind: 'user', text: change.text })
        saveTask({ ...current, amendments })
      })
    },
    pendingResults: () => parseRows(TaskResult, readPendingResults.all()),
    task,
    tasksOf: (botId: string, limit: number) => parseRows(Task, readTasksOf.all(botId, limit)),
    olderUnfinished: (botId: string, offset: number) => parseRows(Task, readOlderUnfinished.all(botId, offset)),
    /** What a task has done step by step, for its live view; kept apart from the task, which is read far more often. */
    saveProcess(process: TaskProcess) {
      writeProcess.run(process.taskId, JSON.stringify(process))
    },
    process(taskId: string): TaskProcess | undefined {
      const [process] = parseRows(TaskProcess, readProcess.all(taskId))
      return process
    },
    tasksRequestedBy: (botId: string, limit: number) => parseRows(Task, readTasksRequestedBy.all(botId, limit)),
    unfinishedTasks: () => parseRows(Task, readUnfinishedTasks.all()),
    /** One model call: what the API counted, under the run (chat turn or task) it belongs to. */
    addUsage(call: UsageCall) {
      const { at, runId, transcriptId, botId, model, input, cached, output } = call
      insertUsage.run(at, runId, transcriptId, botId, model, input, cached, output)
    },
    /** The calls since `at`, summed per run and model. */
    usageRuns: (at: number) => UsageRun.array().parse(readUsageRuns.all(at)),
    firstUsageAt(): number | null {
      const at = readFirstUsage.get()?.at
      return typeof at === 'number' ? at : null
    },
    /**
     * Bots shown in the sidebar; brains are created on first sight and kept (with their memories) when a bot is removed.
     * Returns bots created by the harness that the sidebar has not shown yet (its event was missed, e.g. during a reload).
     */
    syncRoster,
    addBot(bot: NewBot, purpose: string) {
      save({
        ...state,
        bots: { ...state.bots, [bot.id]: { ...newBrain(bot.id, bot.name), duty: dutyOf(purpose) } },
        roster: [...state.roster, bot.id],
        pending: [...state.pending, bot],
      })
    },
    /** null until the renderer saves one: it then starts from its initial sidebar. */
    sidebar: readSidebar,
    /** Saves the sidebar and syncs the roster with its bots; returns what `syncRoster` returns. */
    saveSidebar(sidebar: SidebarState): NewBot[] {
      return transaction(() => {
        writeValue.run('sidebar', JSON.stringify(sidebar))
        return syncRoster(sidebar.bots)
      })
    },
    /** Deletes a bot's brain, its chats and tasks with what became of them, its usage, and its place in the recycle bin. */
    deleteBot(botId: string, removeFiles?: () => void) {
      if (!state.bots[botId]) throw new Error(strings().harness.unknownBot(botId))
      transaction(() => {
        deleteDeleted.run(botId, botId)
        deleteEntries.run(botId, botId)
        deleteQueued.run(botId)
        deleteProcesses.run(botId)
        deleteTasks.run(botId)
        discardResults.run(botId)
        deleteUsage.run(botId)
        deleteLegacyReplies.run(botId)
        const bots = Object.fromEntries(Object.entries(state.bots).filter(([id]) => id !== botId))
        save({
          ...state,
          bots,
          roster: state.roster.filter((id) => id !== botId),
          pending: state.pending.filter((bot) => bot.id !== botId),
        })
        const sidebar = readSidebar()
        if (sidebar?.dismissed.some(({ bot }) => bot.id === botId))
          writeValue.run(
            'sidebar',
            JSON.stringify({ ...sidebar, dismissed: sidebar.dismissed.filter(({ bot }) => bot.id !== botId) }),
          )
        removeFiles?.()
      })
    },
    /** A consistent copy into a new file, safe while the app keeps writing. */
    backupTo(target: string) {
      db.prepare('vacuum into ?').run(target)
    },
    close: () => db.close(),
  }
}

export type Store = ReturnType<typeof createStore>

const SkillUsage = z.object({ skill: z.string(), uses: z.number(), lastUsedAt: z.number() })

// the library's records: a bot's write_file and edit_file calls, in its chat or its tasks, and the user's saves
const OF_BOT = '(transcript_id = ? or transcript_id in (select id from tasks where bot_id = ?))'
const LIBRARY_CHANGE =
  "(json_extract(data, '$.kind') = 'tool' and json_extract(data, '$.name') in ('write_file', 'edit_file')) or json_extract(data, '$.kind') = 'file-edit'"
const CHANGED_FILE =
  "coalesce(json_extract(data, '$.output.written'), json_extract(data, '$.output.edited'), json_extract(data, '$.path'))"
const LibraryWrite = z.object({ file: z.string(), at: z.number() }) // a failed write has no file: it is skipped

function parseRows<T>(schema: z.ZodType<T>, rows: Record<string, unknown>[]): T[] {
  return rows.flatMap((row) => {
    try {
      const parsed = schema.safeParse(JSON.parse(String(row.data)))
      return parsed.success ? [parsed.data] : []
    } catch {
      return [] // a hand-edited row that is not JSON is skipped, not fatal
    }
  })
}

/** Throws a readable reason unless `file` is a database this version can open. */
export function checkDatabase(file: string) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    const name = path.basename(file)
    if (!hasTables(db)) throw new Error(strings().harness.store.notDataFile(name))
    checkVersion(db)
  } finally {
    db.close()
  }
}

function hasTables(db: DatabaseSync): boolean {
  try {
    return (
      db.prepare("select name from sqlite_master where type = 'table' and name in ('entries', 'kv')").all().length === 2
    )
  } catch {
    return false // not a database file at all
  }
}
