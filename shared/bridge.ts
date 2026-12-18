import { z } from 'zod'
import type { AttachmentFile } from './attachment'
import type { BackupSnapshotView, BackupTargetInput, BackupView, SavedBackupTarget } from './backup'
import type { Delegation } from './platform/delegation'
import type { ExposureItem } from './platform/exposure'
import { Bot, type NewBot, type SectionByName } from './bot'
import type { ChatSearchRequest, ChatSearchResult } from './chatSearch'
import type { ContextView, Trace } from './debug'
import type { DevicesView, PairingRequest } from './devices'
import type { Duty } from './duty'
import type { Flow } from './flow'
import type { Limits } from './limits'
import type { Language } from './language'
import type { MiniApp } from './miniApp'
import type { AccountInput, AccountUse, ModelChoice, ModelServicesView } from './modelServices'
import type { BoardView, PlatformNotice, PlatformView } from './platform/view'
import type { DirectoryView } from './platform/directory'
import type { SharedFlow, SharedFlowDetail } from './platform/sharedFlow'
import type { SidebarState } from './sidebar'
import type { SkillFileView, SkillOffer, SkillRef, SkillUploadKind, SkillView } from './skill'
import type { TaskAgent, TaskProcess } from './taskProcess'
import type { Price, UsageView } from './usage'

/** The contract between the Electron main process (harness) and the renderer. */

/** What preload exposes as window.appBridge; a paired device's browser gets the methods it may use over HTTP (src/remote). */
export interface AppBridge {
  isMac: boolean // macOS draws its window buttons over the sidebar's top bar; other platforms keep that space free
  getLanguage: () => Promise<Language> // the app's, which the renderer sets before it shows anything
  setLanguage: (language: Language) => Promise<void> // from the next text made; the renderer reloads to show it
  // text may be empty when there are attachments; quoteSeq: the seq of the message in this bot's chat the user replies to;
  // miniAppId: the mini app of this bot open while the user wrote it, so "改一下" means that one
  send: (
    botId: string,
    text: string,
    attachments: AttachmentFile[],
    quoteSeq: number | null,
    miniAppId: string | null,
  ) => Promise<void>
  attachmentUrl: (path: string) => string // where an <img> loads an attachment from
  miniAppUrl: (botId: string, miniAppId: string, version: number, dataAt: number | null) => string // a sandboxed iframe's src
  askFromMiniApp: (botId: string, miniAppId: string, text: string) => Promise<void> // newbot.ask: sent to its bot as the user
  saveMiniAppData: (botId: string, miniAppId: string, data: unknown) => Promise<void> // newbot.save
  restoreMiniApp: (botId: string, miniAppId: string, version: number) => Promise<void> // a new version with that one's page
  deleteMiniApp: (botId: string, miniAppId: string) => Promise<void> // its versions and data too
  miniAppHtml: (botId: string, miniAppId: string, version: number) => Promise<string> // one file that runs offline, to export
  history: (botId: string) => Promise<Entry[]>
  taskConclusion: (botId: string, resultSeq: number) => Promise<string> // from the task result in the requesting chat
  searchChats: (request: ChatSearchRequest) => Promise<ChatSearchResult> // user and bot messages across active roster bots
  deleteMessages: (botId: string, seqs: number[]) => Promise<void> // user and bot messages of its chat; gone from every read, the model's included
  previews: () => Promise<Record<string, Preview>> // of every bot, for the sidebar before its chat is read
  panel: (botId: string) => Promise<PanelData> // the right-hand panel of one bot
  tasksAndRoutines: () => Promise<Record<string, TasksAndRoutines>> // of every bot, for the status the sidebar shows before one is opened
  decisionCounts: () => Promise<Record<string, number>> // of every bot: the asks in its chat still waiting on the user
  context: (botId: string) => Promise<ContextView | null> // what its chat would send the model now, for debug mode
  setDebug: (isOn: boolean) => Promise<void> // context and trace events are sent only while debug mode is on
  setRoutineEnabled: (botId: string, routineId: string, isEnabled: boolean) => Promise<void>
  openLibraryItem: (path: string) => Promise<void> // relative to the library, or absolute inside it
  revealLibraryItem: (path: string) => Promise<void> // shows it in Finder
  readLibraryFile: (path: string) => Promise<LibraryFile> // for the library dialog
  // the user's edit, as botId's: written only if the file is still as read at `modifiedAt`; null overwrites whatever is
  // there now. botId's chat records it, so the bot knows on its next turn
  saveLibraryFile: (botId: string, path: string, content: string, modifiedAt: number | null) => Promise<LibrarySave>
  libraryVersions: (botId: string, path: string) => Promise<LibraryVersion[]> // what botId and the user wrote to it, oldest first
  // the user's answer to an install card in botId's chat: the skills to install, none to turn it down; throws a
  // readable reason once the card has expired
  answerSkillOffer: (botId: string, offer: string, names: string[]) => Promise<void>
  // asks for a skill folder or archive on this computer and reads the skills in it for botId; null when cancelled
  uploadSkill: (botId: string, kind: SkillUploadKind) => Promise<SkillOffer | null>
  // the user's answer to the card an upload showed in botId's panel, as above; nothing goes in the chat
  answerSkillUpload: (botId: string, offer: string, names: string[]) => Promise<void>
  removeSkills: (botId: string, names: string[]) => Promise<void> // of that bot, all or none; their folders are deleted
  // the user's answer to a duty card in botId's chat; isReviewOn: the weekly review, as the card's switch was left. Throws
  // a readable reason once the card is void: answered, replaced by a newer card, or another version agreed meanwhile
  answerDutyOffer: (botId: string, offer: string, isAccepted: boolean, isReviewOn: boolean) => Promise<void>
  // the user ignores the ask at seq in botId's chat: it stops waiting on them, and the bot is not woken. false takes that
  // back; throws a readable reason when the ask no longer waits
  ignoreAsk: (botId: string, seq: number, isIgnored: boolean) => Promise<void>
  setDutyReview: (botId: string, isOn: boolean) => Promise<void> // its weekly review, a routine made the first time it is turned on
  getOkrMode: () => Promise<boolean> // one switch for every bot: off, no bot sets, reports or reviews an OKR
  setOkrMode: (isOn: boolean) => Promise<void> // off pauses every weekly review, on resumes those; the OKRs stay
  skillFiles: (ref: SkillRef) => Promise<SkillFileView[]> // for the files dialog, SKILL.md first
  skillFile: (ref: SkillRef, path: string) => Promise<string | null> // its text; null when it is not text or too big
  revealSkill: (botId: string, name: string) => Promise<void> // shows its folder in Finder
  stopReply: (botId: string, runId: string) => Promise<void> // only while that turn still runs; what it wrote so far stays
  stopTask: (botId: string, taskId: string) => Promise<void> // only a task this bot runs
  amendTask: (botId: string, taskId: string, text: string, revision: number) => Promise<void>
  taskProcess: (botId: string, taskId: string) => Promise<{ task: TaskView; process: TaskProcess | null } | null>
  getSidebar: () => Promise<SidebarState | null> // null until the first save
  needsOnboarding: () => Promise<boolean> // the onboarding has not run yet: it comes first, even over saved data
  saveSidebar: (sidebar: SidebarState) => Promise<NewBot[]> // returns bots the harness created that the sidebar has not shown yet
  // only a bot let go: its brain, chats, tasks, skills and mini apps are deleted; the files it wrote stay
  deleteBot: (botId: string) => Promise<void>
  getDataDir: () => Promise<string>
  openDataDir: () => Promise<void> // shows the data dir in Finder
  moveDataDir: () => Promise<void> // asks for a new place; on success the app restarts with the data there
  exportData: () => Promise<string | null> // asks for a folder; returns the backup's path, null when cancelled
  importData: () => Promise<void> // asks for a backup; on success the app restarts
  getBackup: () => Promise<BackupView>
  runBackup: () => Promise<void> // every place now; how each went comes in backup events
  openBackupDir: () => Promise<void> // shows the backups on this computer in Finder
  moveBackupDir: () => Promise<string | null> // asks for a new place and moves them there; null when cancelled
  // connects first and saves only if it works; password: null the first time, then the one the answer asked for
  saveBackupTarget: (input: BackupTargetInput, password: string | null) => Promise<SavedBackupTarget>
  removeBackupTarget: (id: string) => Promise<BackupView> // the backups already there stay
  pauseBackupTarget: (id: string, isPaused: boolean) => Promise<BackupView>
  changeBackupPassword: (current: string, next: string) => Promise<void> // earlier backups open with the new one too
  backupSnapshots: (source: string) => Promise<BackupSnapshotView[]> // of LOCAL_BACKUP or a target, newest first
  restoreBackup: (source: string, snapshotId: string) => Promise<void> // on success the app restarts
  getModelServices: () => Promise<ModelServicesView>
  listModels: (accountId: string) => Promise<string[]> // its chat models; throws a readable reason when it cannot be reached
  // checks the address and key first and saves only if they work; use: also set that use to this account
  saveAccount: (input: AccountInput, use: AccountUse | null) => Promise<ModelServicesView>
  removeAccount: (accountId: string) => Promise<ModelServicesView> // whatever used it is turned off
  setChatModel: (choice: ModelChoice) => Promise<ModelServicesView>
  setSearchAccount: (accountId: string | null) => Promise<ModelServicesView> // null turns web search off
  getCodingAgents: () => Promise<CodingAgentView[]> // looks on this computer again on every call
  setCodingAgentAdded: (id: string, isAdded: boolean) => Promise<CodingAgentView[]> // only added ones are offered to tasks
  getCliTools: () => Promise<CliToolView[]> // looks on this computer again on every call
  setCliToolAdded: (id: string, isAdded: boolean) => Promise<CliToolView[]> // only added ones are in the prompt of tasks
  getMcpConfig: () => Promise<McpConfigView> // waits until every server has connected or failed
  // config: servers in Claude Desktop's mcpServers format, added or replacing those of the same name; throws a readable reason when it is not valid
  addMcpServers: (config: string) => Promise<McpConfigView>
  removeMcpServer: (name: string) => Promise<McpConfigView>
  reconnectMcpServer: (name: string) => Promise<McpConfigView>
  loginMcpServer: (name: string) => Promise<McpConfigView> // opens its login page in the browser and waits for the user to come back
  cancelMcpLogin: () => Promise<void>
  getLimits: () => Promise<Limits>
  setLimits: (limits: Limits) => Promise<Limits> // applies from the next turn or task; waiting tasks start if more may run
  usage: () => Promise<UsageView> // the 用量 page: model calls of the last USAGE_DAYS days, priced as they are read
  setModelPrice: (model: string, price: Price) => Promise<UsageView> // for a model the catalog does not list; prices past calls too
  onboard: (choices: OnboardingChoices) => Promise<Bot[]> // the hired bots: the secretary, then the ones asked in order; the main bot greets
  getDevices: () => Promise<DevicesView>
  setLanAccess: (isOn: boolean) => Promise<DevicesView> // off: every device is cut off at once, and let in again once it is back on
  removeDevice: (deviceId: string) => Promise<DevicesView> // cut off at once; it has to pair again
  answerPairing: (requestId: string, code: string | null) => Promise<void> // the code on the device's screen; null turns it away
  checkForUpdate: () => Promise<UpdateCheck> // asks GitHub Releases; throws a readable reason when it cannot
  installUpdate: () => Promise<void> // downloads what the last check found, reporting update-progress, then restarts into it
  // 平台协作插件：安装后才有后面这些；未安装时应用与个人版完全一致
  getPlatform: () => Promise<PlatformView>
  installPlatform: () => Promise<PlatformView> // the sidebar grows the 平台 menu; admission comes next
  uninstallPlatform: () => Promise<void> // clears platform.bin and cache, tells the platform best effort, removes the butler
  applyPlatform: (input: PlatformApplyInput) => Promise<PlatformView> // files the admission application; polls while waiting
  setExposure: (items: ExposureItem[]) => Promise<PlatformView> // the whole list, re-synced as a diff
  setPlatformPrefs: (prefs: PlatformPrefs) => Promise<PlatformView>
  getDirectory: () => Promise<DirectoryView>
  getBoard: () => Promise<BoardView>
  sendDelegation: (input: SendDelegationInput) => Promise<Delegation> // attachments upload first; queued while offline
  cancelDelegation: (id: string) => Promise<Delegation> // the sender, before acceptance
  approveDelegation: (id: string) => Promise<Delegation> // the sender, once delivered
  reworkDelegation: (id: string, note: string) => Promise<Delegation> // the sender sends it back for another round
  closeDelegation: (id: string) => Promise<Delegation> // the sender stops waiting for a verdict
  relayDelegation: (id: string, toUserId: string, toBotId: string | null) => Promise<Delegation> // the receiver, before work starts
  answerDelegationConfirmation: (delegationId: string, confirmationId: string, answer: string) => Promise<void> // the sender answers a mid-run question
  remindDelegation: (id: string) => Promise<void> // the sender, one per delegation per hour
  rejectDelegation: (id: string, reason: string) => Promise<Delegation> // the receiver, before the task starts
  stopDelegation: (id: string) => Promise<Delegation> // the receiver aborts: local stop + platform failed
  assignDelegation: (id: string, botId: string) => Promise<void> // the receiver starts the work by hand: a localBotId from the routing card
  getSharedFlows: (query: string) => Promise<SharedFlow[]>
  getSharedFlow: (id: string) => Promise<SharedFlowDetail>
  publishSharedFlow: (botId: string, localFlowId: string, dependencyNote: string) => Promise<SharedFlowDetail>
  publishFlowVersion: (flowId: string, botId: string, localFlowId: string) => Promise<SharedFlowDetail> // the author sends a local flow as the next version
  installSharedFlow: (flowId: string, version: number, botId: string) => Promise<SharedFlowDetail> // a bot that already has this flow gets its copy replaced: that is how an update is applied
  uninstallSharedFlow: (flowId: string, botId: string) => Promise<SharedFlowDetail> // the local copy stays
  onEvent: (cb: (e: HarnessEvent) => void) => () => void
}

const stamp = { seq: z.number(), at: z.number() }

/** The message of the same chat a user message replies to: its seq, and the start of its text. */
export const Quote = z.object({ seq: z.number(), text: z.string() })
export type Quote = z.infer<typeof Quote>

/** What a task hands back to the chat that started it, before the chat assigns its seq and time. */
export const TaskResult = z.object({
  kind: z.literal('task-result'),
  isRoutine: z.boolean().optional(),
  taskId: z.string(),
  title: z.string(),
  status: z.enum(['done', 'failed']),
  text: z.string(),
  isClipped: z.literal(true).optional(), // the chat holds a preview; the task's last entry holds the full conclusion
  flowId: z.string().optional(), // the flow of this chat's bot the task followed
  model: z.string().optional(), // what it ran on, absent on results from before it was recorded
  fallbackFrom: z.string().optional(), // as on a bot entry
})
export type TaskResult = z.infer<typeof TaskResult>

export const UserInput = z.object({
  kind: z.literal('user'),
  text: z.string(),
  appliedToTask: z.string().optional(), // already handled before the chat read the message
  attachments: z.array(z.string()).optional(), // library paths
  quote: Quote.optional(),
  // the mini app of this bot that was open when the user wrote it, or that sent it for them (newbot.ask)
  miniApp: z.object({ id: z.string(), name: z.string(), version: z.number(), isSentByApp: z.boolean() }).optional(),
})
export type UserInput = z.infer<typeof UserInput>

/** One record of a transcript: a bot's chat or a task's run. Append-only. */
export const Entry = z.discriminatedUnion('kind', [
  UserInput.extend({
    ...stamp,
    isLegacyReply: z.literal(true).optional(), // an unquoted message from when typing cleared earlier questions
  }),
  UserInput.extend({ ...stamp, kind: z.literal('unsent') }),
  // a message the user sees; suggestions: things to try, under the onboarding's greeting, each fills the message box;
  // model: what wrote it, absent on replies from before it was recorded; requestId: the model API's id for the call that
  // wrote it, when the API gave one
  z.object({
    ...stamp,
    kind: z.literal('bot'),
    text: z.string(),
    suggestions: z.array(z.string()).optional(),
    model: z.string().optional(),
    fallbackFrom: z.string().optional(), // the model it was set to, which could not be reached: `model`, the main one, stood in
    requestId: z.string().optional(),
  }),
  z.object({ ...stamp, kind: z.literal('from-bot'), from: z.string(), text: z.string() }), // a task's brief; in older chats, a request from another bot
  z.object({ ...stamp, kind: z.literal('routine'), name: z.string(), text: z.string() }),
  // a platform delegation that arrived for the hub (the platform butler) to take in: the model suggests a runner from
  // the candidates, the user picks one on the card or declines it while it waits; the line folds into its outcome
  z.object({
    ...stamp,
    kind: z.literal('delegation-request'),
    delegationId: z.string(),
    fromUserName: z.string(),
    fromBotName: z.string().optional(),
    title: z.string(),
    instruction: z.string(),
    recommendedBotId: z.string(),
    recommendedBotName: z.string(),
    candidates: z.array(z.object({ botId: z.string(), name: z.string() })),
    attachments: z.array(z.string()).optional(), // library paths
    deadlineAt: z.number().optional(),
    round: z.number().int().min(2).optional(), // a rework runs the round again; absent on the first
    reworkNote: z.string().optional(), // why the sender sent it back
    lastResult: z.string().optional(), // the conclusion of the round before
  }),
  // a platform delegation this chat's bot started to run as a background task, from the routing card: the chat shows
  // a line for it, as it does for a task the bot started itself; the conclusion follows as a task-result
  z.object({
    ...stamp,
    kind: z.literal('delegation-run'),
    delegationId: z.string(),
    taskId: z.string(),
    fromUserName: z.string(),
    fromBotName: z.string().optional(),
    title: z.string(),
  }),
  TaskResult.extend(stamp),
  // the user's answer to an install card in this chat: the skills ticked, installed on `botId`; none when turned down
  z.object({
    ...stamp,
    kind: z.literal('skill-answer'),
    offer: z.string(),
    botId: z.string(),
    names: z.array(z.string()),
  }),
  // the user's answer to a duty card in this chat, for `botId`'s duty
  z.object({
    ...stamp,
    kind: z.literal('duty-answer'),
    offer: z.string(),
    botId: z.string(),
    isAccepted: z.boolean(),
  }),
  // the user ignored the ask at seq `ask` of this chat: it no longer waits on them, and the bot is not woken for it
  z.object({ ...stamp, kind: z.literal('ask-ignored'), ask: z.number().int() }),
  // the user saved a file of the library in the app: its whole text after; the bot is not woken, it reads this next turn
  // content: absent where the chat is read as history; only the version history reads it
  z.object({ ...stamp, kind: z.literal('file-edit'), path: z.string(), content: z.string().optional() }),
  z.object({
    ...stamp,
    kind: z.literal('tool'),
    name: z.string(),
    isOutdated: z.literal(true).optional(), // duty card from before the user agreed to a newer duty, even in another chat
    input: z.unknown().optional(),
    output: z.unknown().optional(),
  }), // audit trail, not shown
])
export type Entry = z.infer<typeof Entry>

export const TaskStatus = z.enum(['waiting', 'running', 'done', 'failed', 'stopped', 'interrupted'])
export type TaskStatus = z.infer<typeof TaskStatus>
export const isUnfinished = (task: { status: TaskStatus }) => task.status === 'running' || task.status === 'waiting'

/** Live activity of a bot: the renderer turns it into a label ("正在安排任务"). */
export type Activity = { kind: 'thinking' } | { kind: 'typing' } | { kind: 'tool'; tool: string }

export type HarnessEvent =
  | { kind: 'entry'; botId: string; entry: Entry }
  | { kind: 'deleted'; botId: string; seqs: number[]; count: number; preview: Preview }
  | { kind: 'streaming'; botId: string; text: string } // the message being streamed right now ('' clears it)
  | { kind: 'busy'; botId: string; busy: boolean; runId: string } // runId: the turn starting or ending, which stopReply names
  | { kind: 'queued'; botId: string; texts: string[]; taskNotice?: string } // user messages waiting for the running turn to end; [] once read
  | { kind: 'activity'; botId: string; activity: Activity } // what the bot is doing right now, for the progress row
  | { kind: 'bot-created'; bot: NewBot }
  | { kind: 'bot-renamed'; botId: string; name: string }
  | { kind: 'bot-moved'; botId: string; section?: SectionByName } // absent: back to the ungrouped one
  | { kind: 'bot-dismissed'; botId: string } // the sidebar lets it go, to be restored in the settings for a while
  | { kind: 'bot-deleted'; botId: string } // the harness removed the bot with its data: the sidebar must drop every trace, or syncing it back would resurrect it
  | { kind: 'routines'; botId: string; routines: RoutineView[] }
  | { kind: 'flows'; botId: string; flows: Flow[] }
  | { kind: 'duty'; botId: string; duty: Duty }
  | { kind: 'okr-mode'; isOn: boolean }
  | { kind: 'skills'; botId: string; skills: SkillView[] } // what its panel lists: the main bot's lists every bot's
  | { kind: 'mini-apps'; botId: string; miniApps: MiniApp[] }
  | { kind: 'mini-app-data'; botId: string; miniAppId: string; data: unknown; dataAt: number } // a task put new data in
  | { kind: 'library'; botId: string; library: LibraryItem[] }
  | { kind: 'tasks'; botId: string; tasks: TaskView[] }
  | { kind: 'task-process'; botId: string; process: TaskProcess } // a task of this bot took a step, about once a second at most
  | { kind: 'decisions'; botId: string; count: number } // an ask in its chat came or was answered
  | { kind: 'unignored'; botId: string; seq: number } // the user took back ignoring the ask at seq: its record is gone
  | { kind: 'models'; botId: string; models: BotModels } // it switched its chat model, or the main model changed
  | { kind: 'context'; botId: string; context: ContextView } // a chat turn starts with it; again once the API has counted it
  | { kind: 'trace'; botId: string; trace: Trace } // a run of this bot (its chat or one of its tasks) moved on
  | { kind: 'error'; botId: string; message: string; code?: 'no-key' }
  | { kind: 'open-settings'; page?: 'data' } // app menu, or a backup notice: open the settings window
  | { kind: 'backup'; backup: BackupView } // a backup or restore moved on, or a place changed
  | { kind: 'open-bot'; botId: string } // a system notification was clicked: show this bot
  | { kind: 'devices'; devices: DevicesView } // a device came or went, was removed, or 局域网访问 was switched
  | { kind: 'pairing'; request: PairingRequest | null } // a device asks to be let in; null once answered or expired
  | { kind: 'update-progress'; percent: number; transferredBytes: number; totalBytes: number } // installUpdate downloading
  | { kind: 'update-error'; message: string } // electron-updater gave up: after installUpdate answered, nothing else says so
  // 平台协作域：view 是连接与设置的全量快照，notice 走岛通知与系统通知，名录/任务板/流程库是缓存好的列表
  | { kind: 'platform'; view: PlatformView }
  | { kind: 'platform-notice'; notice: PlatformNotice }
  | { kind: 'directory'; directory: DirectoryView }
  | { kind: 'board'; board: BoardView }
  | { kind: 'shared-flows'; flows: SharedFlow[] }
  | { kind: 'open-platform' } // a system notification about the platform was clicked

/** What GitHub Releases has: its newest version, and whether that is newer than the one running. */
export interface UpdateCheck {
  version: string
  date: string // ISO; when it was published
  isNewer: boolean
}

/** What the sidebar shows of a bot before its chat is read: its last reply, and when its chat last had an entry (null: never). */
export interface Preview {
  reply: string
  lastAt: number | null
}

export interface RoutineView {
  id: string
  name: string
  timezone: string
  isEnabled: boolean
  nextRunAt: number | null
  flowId?: string // the flow of its bot each run follows
  model?: string // what each run is set to; undefined: the flow's model, else the main one
}

export interface LibraryItem {
  kind: 'file' | 'doc' | 'media'
  path: string
  writtenAt: number
}

/** One file of the library as the library dialog opens it. */
export interface LibraryFile {
  path: string // relative to the library
  text: string | null // null when it is not text, or too big to edit here
  modifiedAt: number // on disk, in ms: saving compares it to tell whether something else wrote the file meanwhile
}

/** saved: written, and the file as it is now; changed: something else wrote the file since it was read, nothing was written. */
export type LibrarySave = { kind: 'saved'; file: LibraryFile; writtenAt: number } | { kind: 'changed' }

/** A text the file had: written by the bot (a task's writes and edits count once) or saved by the user. */
export interface LibraryVersion {
  at: number
  isByUser: boolean
  content: string
}

export const TASK_AMENDMENT_MAX_CHARS = 4000
export const TaskAmendment = z.object({
  text: z.string().trim().min(1).max(TASK_AMENDMENT_MAX_CHARS),
  isDelivered: z.boolean(),
})

export interface TaskView {
  id: string
  title: string
  status: TaskStatus
  statusText: string
  createdAt: number
  startedAt?: number // when it left the queue and began; absent while it waits, and on tasks from before it was recorded
  deadline?: number // when it times out, from when it began
  heardAt?: number // its last sign of life while it runs: output from its model or its coding agent
  agent?: TaskAgent // the coding agent it handed work to last; absent when it did the work itself
  continues?: string // the task of the same bot whose coding agent session it took up
  endedAt: number | null
  requestedBy: string | null // null when the bot started the task itself
  isRoutine: boolean
  flowId?: string // the flow of its bot it follows
  miniAppId?: string // the mini app of its bot it changes
  model?: string // what it is set to run on; undefined: the main model
  failureReason?: string // why it failed, when it did
  amendments?: z.infer<typeof TaskAmendment>[]
  platform?: { delegationId: string; fromUserName: string } // a delegation from the platform it runs for
}

/** 准入向导一次带齐的东西：地址、名字、清单、接收 bot。 */
interface PlatformApplyInput {
  serverUrl: string
  platformUsername: string
  bots: { localBotId: string; bio: string; isDefaultReceiving: boolean }[]
  receivingBotId: string
}

/** 本机才知道的平台偏好：发布 bot、路由模式、管理 bot、用量上报（平台不感知发布 bot）。 */
export interface PlatformPrefs {
  receivingBotId?: string | null
  publishingBotId?: string | null
  routingMode?: 'butler' | 'direct'
  autoStart?: boolean
  adminBotId?: string | null
  butlerBotId?: string | null
  usageReport?: boolean
}

interface SendDelegationInput {
  toUserId: string
  toBotId: string | null
  title: string
  instruction: string
  attachments: AttachmentFile[]
  deadlineAt: string | null
}

/** The models a bot works with, for its panel: shown there, changed only by asking the bot in its chat. */
export interface BotModels {
  main: string | null // null until the user picks one in the settings
  chat: ChosenModel | null // what its chat is set to; null: the main model
  tasks: ChosenModel | null // what its tasks run on when neither they nor their flow name one; null: the main model
}

interface ChosenModel {
  model: string
  isGone: boolean // its account was removed: the main model stands in
}

export type TasksAndRoutines = Pick<PanelData, 'tasks' | 'routines'>

export interface PanelData {
  duty: Duty
  routines: RoutineView[]
  flows: Flow[]
  skills: SkillView[] // its own; the main bot's are every bot's, since it can use them all
  miniApps: MiniApp[]
  library: LibraryItem[]
  tasks: TaskView[]
  models: BotModels
}

/** A coding agent CLI the app can hand work to (Claude Code, Codex…), whether this computer has it, and whether the user added it. */
export type CodingAgentView =
  | { kind: 'installed'; id: string; name: string; version: string; path: string; isAdded: boolean }
  | { kind: 'missing'; id: string; name: string }

/** A cli tool tasks can run with run_command (ego lite's ego-browser…), whether this computer has it, and whether the user added it. */
export type CliToolView = CodingAgentView

/** The MCP servers of the config and how connecting to each went; why the config file could not be read, if it could not. */
export interface McpConfigView {
  problem: string | null
  servers: McpServerView[]
}
/** One server: how it is doing, its entry as the user wrote it, and the names of the bots whose tasks may use it. */
export type McpServerView = McpServerStatus & { config: string; bots: string[] }
export type McpServerStatus =
  | { kind: 'ready'; name: string; tools: McpToolView[] }
  | { kind: 'failed'; name: string; message: string }
  | { kind: 'needsLogin'; name: string }
export interface McpToolView {
  name: string
  description?: string
}

export const ADDRESS_MAX = 20
const MAX_HIRES = 5
const MAX_SUGGESTIONS = 3

/** What the user settled in the onboarding: the main bot's name, how to address them, the bots to hire, what to try first. */
export const OnboardingChoices = z.object({
  bossName: Bot.shape.name,
  address: z.string().trim().max(ADDRESS_MAX), // '' when the user gave none
  hires: z
    .array(Bot.omit({ id: true, outfit: true }).extend({ duty: z.string().trim().min(1).max(200) }))
    .max(MAX_HIRES),
  suggestions: z.array(z.string().trim().min(1).max(100)).max(MAX_SUGGESTIONS),
})
export type OnboardingChoices = z.infer<typeof OnboardingChoices>
