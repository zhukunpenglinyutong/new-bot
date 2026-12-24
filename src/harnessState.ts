import type { Activity, Entry, HarnessEvent, PanelData, Preview, TasksAndRoutines, TaskView } from '../shared/bridge'
import type { ContextView, Trace } from '../shared/debug'
import { dutyOf } from '../shared/duty'
import { MAIN_BOT_ID } from '../shared/bot'
import { checkDutyVersion } from '../shared/decisions'
import type { TaskProcess } from '../shared/taskProcess'

const MAX_TASK_TRACES = 5 // the chat's own run is always kept

/** What the renderer knows about each bot, keyed by bot id. */
export type Threads = Record<string, Thread>

export interface Thread {
  entries: Entry[]
  deletionCount?: number
  isStreaming: boolean // a reply is being streamed right now; its text is in StreamedReplies, so a token renders only its bubble
  queued: string[] // sent while a turn runs; the next turn reads them
  dutyRequest?: 'pending' | { error: string }
  taskNotice?: string
  answering: number[] // quoted seqs sent from this device but not yet recorded in the chat
  error?: string
  progress?: Progress // set while a turn is running
  preview?: string // the last reply, for the sidebar; undefined until read
  lastAt?: number | null // when its chat last had an entry; null: never; undefined: not read yet
  decisions?: number // asks in its chat waiting on the user, as the harness counts them; undefined until it said
  panel: PanelData
  context: ContextView | null // what its chat sends the model, for debug mode
  traces: Trace[] // its last chat turn and its latest tasks, newest first, for debug mode
  miniAppData: Record<string, MiniAppData> // by mini app id: the latest data a task put in, for its open window
  processes: Record<string, TaskProcess> // by task id: what its tasks did step by step, once read or reported
  pastTasks: Record<string, TaskView>
}

/** New data a task put in a mini app, stamped with when: a window posts each one to its page once. */
export interface MiniAppData {
  data: unknown
  dataAt: number
}

interface Progress {
  runId: string // the turn, which a stop names
  activity: Activity | null
  since: number // for "· N 分钟"
  draw: number // 0..1, picks this turn's phrase so the label does not flicker
}

export type ThreadEvent =
  // the rest change the sidebar, the settings, the update or the open bot, not a thread; useHarness, useSettings or useUpdate takes them
  | Exclude<
      HarnessEvent,
      {
        kind:
          | 'collaborations'
          | 'busy'
          | 'bot-created'
          | 'bot-renamed'
          | 'bot-moved'
          | 'bot-dismissed'
          | 'open-settings'
          | 'open-bot'
          | 'okr-mode'
          | 'devices'
          | 'pairing'
          | 'update-progress'
          | 'update-error'
          | 'backup'
      }
    >
  // stamped by the listener, so the reducer needs neither the clock nor a random number
  | { kind: 'busy'; botId: string; busy: boolean; runId: string; since: number; draw: number }
  | { kind: 'loaded'; botId: string; entries: Entry[]; panel: PanelData }
  | { kind: 'previews'; previews: Record<string, Preview> }
  | { kind: 'tasks-and-routines'; byBot: Record<string, TasksAndRoutines> }
  | { kind: 'past-task'; botId: string; task: TaskView }
  | { kind: 'decision-counts'; counts: Record<string, number> }
  | { kind: 'sent'; botId: string; quoteSeq: number | null; isDutyRequest?: boolean }
  | { kind: 'duty-request-finished'; botId: string }
  | { kind: 'send-failed'; botId: string; quoteSeq: number | null; message: string }

export const EMPTY_THREAD: Thread = {
  entries: [],
  isStreaming: false,
  queued: [],
  answering: [],
  panel: {
    duty: dutyOf(''),
    routines: [],
    flows: [],
    skills: [],
    miniApps: [],
    library: [],
    tasks: [],
    models: { main: null, chat: null, tasks: null },
  },
  context: null,
  traces: [],
  miniAppData: {},
  processes: {},
  pastTasks: {},
}

export function harnessState(state: Threads, event: ThreadEvent): Threads {
  switch (event.kind) {
    case 'entry': {
      const thread = threadOf(state, event.botId)
      const last = thread.entries.at(-1)
      const entry = checkDutyVersion(event.entry, (id) => state[id]?.panel.duty.version)
      const entries = !last || last.seq < entry.seq ? thread.entries.concat(entry) : merge(thread.entries, [entry])
      const lastAt = event.entry.at
      if (event.entry.kind === 'user' && event.entry.quote) {
        const { seq } = event.entry.quote
        return patch(state, event.botId, {
          entries,
          lastAt,
          answering: thread.answering.filter((each) => each !== seq),
        })
      }
      if (event.entry.kind !== 'bot') return patch(state, event.botId, { entries, lastAt })
      // the committed reply replaces the streamed draft in the same render, so the bubble does not blink
      return patch(state, event.botId, { entries, lastAt, isStreaming: false, preview: event.entry.text })
    }
    case 'streaming':
      return patch(state, event.botId, { isStreaming: event.text !== '' })
    case 'queued':
      return patch(state, event.botId, { queued: event.texts, taskNotice: event.taskNotice })
    case 'busy': {
      if (!event.busy) return patch(state, event.botId, { progress: undefined })
      return patch(state, event.botId, {
        progress: { runId: event.runId, activity: null, since: event.since, draw: event.draw },
        error: undefined,
      })
    }
    case 'activity': {
      const { progress } = threadOf(state, event.botId)
      return progress ? patch(state, event.botId, { progress: { ...progress, activity: event.activity } }) : state
    }
    case 'error':
      return patch(state, event.botId, { error: event.message, ...(event.code === 'no-key' && { answering: [] }) })
    case 'duty-request-finished': {
      const { error } = threadOf(state, event.botId)
      return patch(state, event.botId, { dutyRequest: error ? { error } : undefined })
    }
    case 'sent': {
      const { answering, dutyRequest } = threadOf(state, event.botId)
      return patch(state, event.botId, {
        error: undefined,
        dutyRequest: event.isDutyRequest || dutyRequest === 'pending' ? 'pending' : undefined,
        answering: event.quoteSeq === null ? answering : [...answering, event.quoteSeq],
      })
    }
    case 'send-failed':
      return patch(state, event.botId, {
        error: event.message,
        answering: threadOf(state, event.botId).answering.filter((seq) => seq !== event.quoteSeq),
      })
    case 'routine-reviews': {
      const reviews = new Map(event.reviews.map((review) => [review.replySeq, review]))
      const entries = threadOf(state, event.botId).entries.map((entry): Entry => {
        const review = reviews.get(entry.seq)
        if (!review || entry.kind !== 'bot' || entry.routineReport?.taskId !== review.taskId) return entry
        return { ...entry, routineReport: { ...entry.routineReport, kind: review.isUnchanged ? 'unchanged' : 'kept' } }
      })
      return patch(state, event.botId, { entries })
    }
    case 'deleted': {
      const deleted = new Set(event.seqs)
      const thread = threadOf(state, event.botId)
      return patch(state, event.botId, {
        entries: thread.entries.filter((entry) => !deleted.has(entry.seq)),
        answering: thread.answering.filter((seq) => !deleted.has(seq)),
        deletionCount: (thread.deletionCount ?? 0) + 1,
        preview: event.preview.reply,
        lastAt: event.preview.lastAt,
        decisions: event.count,
      })
    }
    case 'unignored': {
      const entries = threadOf(state, event.botId).entries.filter(
        (entry) => entry.kind !== 'ask-ignored' || entry.ask !== event.seq,
      )
      return patch(state, event.botId, { entries })
    }
    case 'loaded': {
      // events may have arrived while the history was loading: keep both
      const { entries, panel } = threadOf(state, event.botId)
      return patch(state, event.botId, {
        entries: merge(event.entries, entries).map((entry) =>
          checkDutyVersion(entry, (id) => state[id]?.panel.duty.version),
        ),
        panel: underEvents(panel, event.panel),
      })
    }
    case 'routines':
      return patch(state, event.botId, { panel: { ...threadOf(state, event.botId).panel, routines: event.routines } })
    case 'flows':
      return patch(state, event.botId, { panel: { ...threadOf(state, event.botId).panel, flows: event.flows } })
    case 'duty': {
      const { botId, duty } = event
      const { panel } = threadOf(state, botId)
      const updated = patch(state, botId, { panel: { ...panel, duty } })
      if (duty.version === panel.duty.version) return updated
      const versionOf = (id: string) => updated[id]?.panel.duty.version
      return [...new Set([botId, MAIN_BOT_ID])].reduce((next, chat) => {
        const entries = next[chat]?.entries
        return entries?.length
          ? patch(next, chat, { entries: entries.map((entry) => checkDutyVersion(entry, versionOf)) })
          : next
      }, updated)
    }
    case 'skills':
      return patch(state, event.botId, { panel: { ...threadOf(state, event.botId).panel, skills: event.skills } })
    case 'mini-apps':
      return patch(state, event.botId, { panel: { ...threadOf(state, event.botId).panel, miniApps: event.miniApps } })
    case 'mini-app-data': {
      const { miniAppData } = threadOf(state, event.botId)
      const latest = { data: event.data, dataAt: event.dataAt }
      return patch(state, event.botId, { miniAppData: { ...miniAppData, [event.miniAppId]: latest } })
    }
    case 'library':
      return patch(state, event.botId, { panel: { ...threadOf(state, event.botId).panel, library: event.library } })
    case 'tasks':
      return patch(state, event.botId, { panel: { ...threadOf(state, event.botId).panel, tasks: event.tasks } })
    case 'past-task': {
      const { pastTasks } = threadOf(state, event.botId)
      return patch(state, event.botId, { pastTasks: { ...pastTasks, [event.task.id]: event.task } })
    }
    case 'task-process': {
      const { processes } = threadOf(state, event.botId)
      return patch(state, event.botId, { processes: { ...processes, [event.process.taskId]: event.process } })
    }
    case 'decisions':
      return patch(state, event.botId, { decisions: event.count })
    case 'models':
      return patch(state, event.botId, { panel: { ...threadOf(state, event.botId).panel, models: event.models } })
    case 'context':
      return patch(state, event.botId, { context: event.context })
    case 'trace':
      return patch(state, event.botId, {
        traces: withTrace(threadOf(state, event.botId).traces, event.trace, event.botId),
      })
    case 'previews':
      // a reply or an entry that arrived in the meantime is newer than the loaded preview
      return Object.entries(event.previews).reduce((next, [botId, { reply, lastAt }]) => {
        const thread = threadOf(next, botId)
        return patch(next, botId, {
          preview: thread.preview ?? reply,
          lastAt: thread.lastAt === undefined ? lastAt : thread.lastAt,
        })
      }, state)
    case 'decision-counts':
      // a count that came with an event in the meantime is newer than the one read at start
      return Object.entries(event.counts).reduce(
        (next, [botId, count]) => patch(next, botId, { decisions: threadOf(next, botId).decisions ?? count }),
        state,
      )
    case 'tasks-and-routines':
      return Object.entries(event.byBot).reduce(
        (next, [botId, snapshot]) => patch(next, botId, { panel: underEvents(threadOf(next, botId).panel, snapshot) }),
        state,
      )
    default:
      return event satisfies never
  }
}

const threadOf = (state: Threads, botId: string) => state[botId] ?? EMPTY_THREAD

/** A snapshot read from the harness, under what events or an earlier snapshot already brought, which is newer. */
function underEvents(panel: PanelData, snapshot: Partial<PanelData>): PanelData {
  const newer = <K extends keyof PanelData>(key: K): PanelData[K] =>
    panel[key] === EMPTY_THREAD.panel[key] ? (snapshot[key] ?? panel[key]) : panel[key]
  return {
    duty: newer('duty'),
    routines: newer('routines'),
    flows: newer('flows'),
    skills: newer('skills'),
    miniApps: newer('miniApps'),
    library: newer('library'),
    tasks: newer('tasks'),
    models: newer('models'),
  }
}

function patch(state: Threads, botId: string, changes: Partial<Thread>): Threads {
  return { ...state, [botId]: { ...threadOf(state, botId), ...changes } }
}

// a run reports itself again at every step: the newer report replaces the older one in place
function withTrace(traces: Trace[], trace: Trace, botId: string): Trace[] {
  const next = [trace, ...traces.filter((known) => known.id !== trace.id)].sort((a, b) => b.startedAt - a.startedAt)
  const tasks = next.filter((known) => known.id !== botId).slice(0, MAX_TASK_TRACES)
  return next.filter((known) => known.id === botId || tasks.includes(known))
}

function merge(known: Entry[], incoming: Entry[]): Entry[] {
  const seen = new Set(known.map((entry) => entry.seq))
  return [...known, ...incoming.filter((entry) => !seen.has(entry.seq))].sort((a, b) => a.seq - b.seq)
}
