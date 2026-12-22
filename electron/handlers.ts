import { createHash } from 'node:crypto'
import path from 'node:path'
import { app, type BrowserWindow, shell } from 'electron'
import { z } from 'zod'
import { createHarness } from '../harness/agent'
import { searchChatsFor } from '../harness/chatSearch'
import { welcome } from '../harness/duty'
import {
  LIBRARY_TEXT_MAX_BYTES,
  libraryFile,
  libraryItems,
  libraryVersions,
  readLibraryFile,
  saveLibraryFile,
} from '../harness/library'
import { createLimits } from '../harness/limits'
import { createOkrMode } from '../harness/okrMode'
import { createCliTools } from '../harness/cliTools'
import { createCodingAgents } from '../harness/codingAgents'
import { createMcp, serversOf } from '../harness/mcp'
import { createMcpAuth } from '../harness/mcpAuth'
import { deleteMiniApp, miniAppHtml, restoreMiniApp, saveMiniAppData } from '../harness/miniApps'
import { createModelCatalog } from '../harness/modelCatalog'
import { needsOnboarding, onboard } from '../harness/onboarding'
import { createPrices } from '../harness/prices'
import { createReportReviewer } from '../harness/reviewRoutineReports'
import { patchRoutine, routineViews } from '../harness/routines'
import type { Store } from '../harness/store'
import { taskViews } from '../harness/tasks'
import { createSkills } from '../harness/skills'
import { usageView } from '../harness/usage'
import { createWorkspace } from '../harness/workspace'
import { BotId, MAIN_BOT_ID } from '../shared/bot'
import { ChatSearchRequest } from '../shared/chatSearch'
import {
  type HarnessEvent,
  type McpConfigView,
  OnboardingChoices,
  type PanelData,
  type AppBridge,
  REPORT_REVIEW_LIMIT,
  TaskAmendment,
  type TasksAndRoutines,
} from '../shared/bridge'
import { dutyOf } from '../shared/duty'
import { BYTES_PER_MB, type Limits, MESSAGE_MAX_CHARS } from '../shared/limits'
import { currentLanguage, setLanguage } from '../shared/language'
import { APP_NAME, REPOSITORY_URL } from '../shared/appIdentity'
import { strings } from '../shared/strings'
import { BotModelTarget, ModelChoice, type ModelServicesView } from '../shared/modelServices'
import { SidebarState, unreadTotal } from '../shared/sidebar'
import { SKILL_FILE, SkillName, SkillRef, SkillUploadKind } from '../shared/skill'
import { type ModelPrice, ModelName, Price } from '../shared/usage'
import { LIBRARY_DIR, SKILLS_DIR } from './dataDir'
import { saveLanguage } from './language'
import { MiniAppId, Version } from './libraryResponses'
import { createMcpLoginStore } from './mcpLogins'
import { createModelServices } from './modelServices'
import { createNotifier } from './notifications'
import { pickChatImage } from './pickChatImage'
import { pickSkill } from './pickSkill'
import { createUpdates } from './updates'

export type Handler = (...args: unknown[]) => unknown

interface Context {
  home: string
  dataDir: string
  previousLibrary?: string
  store: Store
  emit: (event: HarnessEvent) => void
  window: () => BrowserWindow | null
  onLanguageChange: () => void // what the main process shows outside the window, like the menus, is made again
}

const RoutineId = z.string().min(1).max(100)
const AskText = z.string().trim().min(1).max(MESSAGE_MAX_CHARS)
const LibraryPath = z.string().min(1).max(1000)
const LibraryText = z.string().max(LIBRARY_TEXT_MAX_BYTES)
const TaskId = z.string().min(1).max(100)
const RunId = z.string().min(1).max(100)
const Seqs = z.array(z.number().int().min(1)).min(1)
const OfferId = z.string().min(1).max(100)
const SkillFilePath = z.string().min(1).max(1000)

/**
 * The bridge methods the main process answers, by name: preload calls them over IPC, a paired device over HTTP.
 * Everything that comes in is untrusted input.
 */
export function createHandlers({ home, dataDir, previousLibrary, store, emit, window, onLanguageChange }: Context) {
  const modelServices = createModelServices(home)
  const limits = createLimits(home)
  const reviewReports = createReportReviewer(store, modelServices.model, () => limits.get().modelSilenceSeconds, emit)
  const okrMode = createOkrMode(home, store, emit)
  const mcpAuth = createMcpAuth({ store: createMcpLoginStore(home), openUrl: (url) => void shell.openExternal(url) })
  const mcp = createMcp(home, limits.get, mcpAuth)
  // a roster means the app was used before connectors: the coding agents it found then stay in use
  const codingAgents = createCodingAgents({ home, isExistingUser: store.get().roster.length > 0 })
  const cliTools = createCliTools({ home })
  const withBots = async (view: ReturnType<typeof mcp.view>): Promise<McpConfigView> => {
    const { problem, servers } = await view
    const { roster, bots } = store.get()
    const brains = roster.flatMap((id) => bots[id] ?? [])
    return {
      problem,
      servers: servers.map((server) => ({
        ...server,
        bots: brains.filter((bot) => serversOf(bot, mcp.configured()).includes(server.name)).map((bot) => bot.name),
      })),
    }
  }
  const workspace = createWorkspace(path.join(dataDir, LIBRARY_DIR), previousLibrary)
  const catalog = createModelCatalog()
  const prices = createPrices(home)
  const priceOf = (model: string): ModelPrice => {
    const custom = prices.get(model)
    return custom ? { model, price: custom, isCustom: true } : { model, price: catalog.priceOf(model), isCustom: false }
  }
  const notify = createNotifier({
    window,
    botName: (botId) => store.get().bots[botId]?.name ?? APP_NAME,
    onOpen: (botId) => emit({ kind: 'open-bot', botId }),
  })
  const skills = createSkills({ dir: path.join(dataDir, SKILLS_DIR), store, emit })
  function mobileRecipient() {
    const { chat, accounts } = modelServices.view()
    const account = accounts.find((item) => item.id === chat?.accountId)
    if (!account || !chat) return null
    const address = URL.parse(account.baseURL)
    if (!address) return null
    const data = [chat.accountId, chat.model, account.protocol, account.baseURL]
    return { id: createHash('sha256').update(JSON.stringify(data)).digest('hex'), label: address.origin }
  }
  const harness = createHarness({
    recipient: () => mobileRecipient()?.id,
    store,
    workspace,
    getModel: modelServices.model,
    models: modelServices,
    searchConfig: modelServices.searchConfig,
    windowTokensOf: catalog.windowTokensOf,
    mcp,
    codingAgents,
    cliTools,
    skills,
    emit: (event) => {
      emit(event)
      notify(event)
    },
    limits: limits.get,
    isOkrOn: okrMode.isOn,
  })
  app.once('will-quit', () => void mcp.close())
  const updates = createUpdates(emit)
  const miniAppContext = (botId: unknown) => ({ botId: BotId.parse(botId), store, workspace, emit })
  // every bot's panel shows the models it runs on, the main one included
  const withModelsShown = (view: ModelServicesView) => {
    harness.modelsChanged()
    return view
  }

  const handlers = {
    getLanguage: () => currentLanguage(),
    setLanguage: (language) => {
      setLanguage(saveLanguage(home, language))
      onLanguageChange()
    },
    send: (botId, text, attachments, quoteSeq, miniAppId) => {
      const parsed = messageOf(limits.get()).safeParse({ text, attachments, quoteSeq })
      if (!parsed.success) throw new Error(parsed.error.issues[0].message)
      const message = parsed.data
      const viewing = MiniAppId.nullable().parse(miniAppId)
      return harness.send(BotId.parse(botId), message.text, message.attachments, message.quoteSeq, viewing)
    },
    askFromMiniApp: (botId, miniAppId, text) =>
      harness.askFromMiniApp(BotId.parse(botId), MiniAppId.parse(miniAppId), AskText.parse(text)),
    saveMiniAppData: (botId, miniAppId, data) =>
      saveMiniAppData(miniAppContext(botId), MiniAppId.parse(miniAppId), data),
    restoreMiniApp: (botId, miniAppId, version) =>
      restoreMiniApp(miniAppContext(botId), MiniAppId.parse(miniAppId), Version.parse(version)),
    deleteMiniApp: (botId, miniAppId) => deleteMiniApp(miniAppContext(botId), MiniAppId.parse(miniAppId)),
    miniAppHtml: (botId, miniAppId, version) =>
      miniAppHtml(store, workspace, BotId.parse(botId), MiniAppId.parse(miniAppId), Version.parse(version)),
    history: (botId) => store.history(BotId.parse(botId)),
    reviewRoutineReports: (botId, seqs) => reviewReports(BotId.parse(botId), Seqs.max(REPORT_REVIEW_LIMIT).parse(seqs)),
    taskConclusion: (botId, resultSeq) =>
      harness.taskConclusion(BotId.parse(botId), z.number().int().positive().parse(resultSeq)),
    searchChats: (request) => searchChatsFor(store.search, ChatSearchRequest.parse(request), store.get().roster),
    deleteMessages: (botId, seqs) => harness.deleteMessages(BotId.parse(botId), Seqs.parse(seqs)),
    previews: () => Object.fromEntries(store.get().roster.map((id) => [id, store.preview(id)])),
    panel: (botId): PanelData => {
      const id = BotId.parse(botId)
      return {
        duty: store.get().bots[id]?.duty ?? dutyOf(''),
        routines: routineViews(store.get().bots[id]?.routines ?? []),
        flows: store.get().bots[id]?.flows ?? [],
        skills: skills.views(id),
        miniApps: store.get().bots[id]?.miniApps ?? [],
        library: libraryItems(store, workspace, id),
        tasks: taskViews(store, id),
        models: harness.botModels(id),
      }
    },
    getCustomPrompt: (botId) => harness.getCustomPrompt(BotId.parse(botId)),
    setCustomPrompt: (botId, text) => harness.setCustomPrompt(BotId.parse(botId), z.string().parse(text)),
    setBotModel: (botId, target, choice) =>
      harness.setBotModel(BotId.parse(botId), BotModelTarget.parse(target), ModelChoice.nullable().parse(choice)),
    tasksAndRoutines: (): Record<string, TasksAndRoutines> =>
      Object.fromEntries(
        store
          .get()
          .roster.map((id) => [
            id,
            { tasks: taskViews(store, id), routines: routineViews(store.get().bots[id]?.routines ?? []) },
          ]),
      ),
    decisionCounts: () => Object.fromEntries(store.get().roster.map((id) => [id, store.decisionCount(id)])),
    context: (botId) => harness.context(BotId.parse(botId)),
    setDebug: (isOn) => harness.setDebug(z.boolean().parse(isOn)),
    pickChatImage: (file) => pickChatImage(window(), file, limits.get().attachmentMegabytes),
    openLibraryItem: async (file) => {
      const { absolute, kind } = libraryFile(workspace, LibraryPath.parse(file))
      // a bot can write a .command or .html file; opening it would run what the model wrote
      if (kind === 'file') return shell.showItemInFolder(absolute)
      const failure = await shell.openPath(absolute)
      const name = path.basename(absolute)
      if (failure) throw new Error(strings().main.library.cannotOpen(name, failure))
    },
    revealLibraryItem: (file) => shell.showItemInFolder(libraryFile(workspace, LibraryPath.parse(file)).absolute),
    readLibraryFile: (file) => readLibraryFile(workspace, LibraryPath.parse(file)),
    saveLibraryFile: (botId, file, content, modifiedAt) =>
      saveLibraryFile(
        { store, workspace, emit },
        BotId.parse(botId),
        LibraryPath.parse(file),
        LibraryText.parse(content),
        z.number().nullable().parse(modifiedAt),
      ),
    libraryVersions: (botId, file) => libraryVersions(store, BotId.parse(botId), LibraryPath.parse(file)),
    setRoutineEnabled: (botId, routineId, isEnabled) =>
      patchRoutine(store, emit, BotId.parse(botId), RoutineId.parse(routineId), {
        isEnabled: z.boolean().parse(isEnabled),
      }),
    stopReply: (botId, runId) => harness.stopReply(BotId.parse(botId), RunId.parse(runId)),
    stopTask: (botId, taskId) => harness.stopTask(BotId.parse(botId), TaskId.parse(taskId)),
    amendTask: (botId, taskId, text, revision) =>
      harness.amendTask(
        BotId.parse(botId),
        TaskId.parse(taskId),
        TaskAmendment.shape.text.parse(text),
        z.number().int().nonnegative().parse(revision),
      ),
    taskProcess: (botId, taskId) => harness.taskProcess(BotId.parse(botId), TaskId.parse(taskId)),
    answerSkillOffer: (botId, offer, names) =>
      harness.answerSkillOffer(BotId.parse(botId), OfferId.parse(offer), SkillName.array().parse(names)),
    answerDutyOffer: (botId, offer, isAccepted, isReviewOn) =>
      harness.answerDutyOffer(
        BotId.parse(botId),
        OfferId.parse(offer),
        z.boolean().parse(isAccepted),
        z.boolean().parse(isReviewOn),
      ),
    setDutyReview: (botId, isOn) => harness.setDutyReview(BotId.parse(botId), z.boolean().parse(isOn)),
    ignoreAsk: (botId, seq, isIgnored) =>
      harness.ignoreAsk(BotId.parse(botId), z.number().int().min(1).parse(seq), z.boolean().parse(isIgnored)),
    uploadSkill: async (botId, kind) => {
      const id = BotId.parse(botId)
      const picked = await pickSkill(window(), SkillUploadKind.parse(kind))
      return picked === null ? null : skills.upload(id, picked)
    },
    answerSkillUpload: (botId, offer, names) =>
      skills.answerUpload(BotId.parse(botId), OfferId.parse(offer), SkillName.array().parse(names)),
    removeSkills: (botId, names) => skills.remove(BotId.parse(botId), z.array(SkillName).min(1).parse(names)),
    skillFiles: (ref) => skills.files(SkillRef.parse(ref)),
    skillFile: (ref, file) => skills.file(SkillRef.parse(ref), SkillFilePath.parse(file)),
    revealSkill: (botId, name) =>
      shell.showItemInFolder(path.join(skills.folder(BotId.parse(botId), SkillName.parse(name)), SKILL_FILE)),
    getSidebar: () => store.sidebar(),
    needsOnboarding: () => needsOnboarding(store),
    saveSidebar: (sidebar) => {
      const parsed = SidebarState.parse(sidebar)
      app.setBadgeCount(unreadTotal(parsed))
      const known = new Set(Object.keys(store.get().bots))
      const shown = store.saveSidebar(parsed)
      for (const { id } of parsed.bots)
        if (!known.has(id) && id !== MAIN_BOT_ID) emit({ kind: 'entry', botId: id, entry: welcome(store, id) })
      return shown
    },
    deleteBot: (botId) => harness.deleteBot(BotId.parse(botId)),
    getModelServices: () => modelServices.view(),
    listModels: (accountId) => modelServices.listModels(accountId),
    previewAccount: (input) => modelServices.previewAccount(input),
    testAccount: (input, model) => modelServices.testAccount(input, model),
    saveAccount: async (input, use) => {
      const result = await modelServices.saveAccount(input, use)
      return 'kind' in result ? result : withModelsShown(result)
    },
    removeAccount: (accountId) => withModelsShown(modelServices.removeAccount(accountId)),
    setChatModel: (choice) => withModelsShown(modelServices.setChatModel(choice)),
    setSearchProvider: (provider) => modelServices.setSearchProvider(provider),
    saveTavily: (input) => modelServices.saveTavily(input),
    removeTavily: () => modelServices.removeTavily(),
    getCodingAgents: () => codingAgents.view(),
    setCodingAgentAdded: (id, isAdded) => codingAgents.setAdded(id, isAdded),
    getCliTools: () => cliTools.view(),
    setCliToolAdded: (id, isAdded) => cliTools.setAdded(id, isAdded),
    getMcpConfig: () => withBots(mcp.view()),
    addMcpServers: (config) => withBots(mcp.add(config)),
    removeMcpServer: (name) => withBots(mcp.remove(name)),
    reconnectMcpServer: (name) => withBots(mcp.reconnect(name)),
    loginMcpServer: (name) => withBots(mcp.login(name)),
    cancelMcpLogin: () => mcp.cancelLogin(),
    getLimits: () => limits.get(),
    getOkrMode: () => okrMode.isOn(),
    setOkrMode: (isOn) => okrMode.set(z.boolean().parse(isOn)),
    setLimits: (input) => {
      const saved = limits.save(input)
      harness.startWaitingTasks()
      return saved
    },
    usage: () => usageView(store, priceOf),
    setModelPrice: (model, price) => {
      prices.set(ModelName.parse(model), Price.parse(price))
      return usageView(store, priceOf)
    },
    onboard: (choices) => {
      const { bots, greeting } = onboard(store, OnboardingChoices.parse(choices), modelServices.model() !== null)
      for (const bot of bots) {
        emit({ kind: 'bot-created', bot })
        emit({ kind: 'entry', botId: bot.id, entry: welcome(store, bot.id) })
      }
      emit({ kind: 'entry', botId: MAIN_BOT_ID, entry: greeting })
      return bots
    },
    openRepository: () => shell.openExternal(REPOSITORY_URL),
    checkForUpdate: updates.checkForUpdate,
    installUpdate: updates.installUpdate,
  } satisfies Partial<Record<keyof AppBridge, Handler>>

  return { handlers, harness, workspace, limits: limits.get, mobileRecipient }
}

function messageOf({ attachmentsPerMessage, attachmentMegabytes }: Limits) {
  const maxBytes = attachmentMegabytes * BYTES_PER_MB
  const Attachment = z.object({
    name: z.string().min(1).max(255),
    data: z
      .instanceof(Uint8Array)
      .refine((data) => data.byteLength <= maxBytes, strings().main.send.attachmentTooLarge),
  })
  return z
    .object({
      text: z.string().trim().max(MESSAGE_MAX_CHARS, strings().main.send.tooLong(MESSAGE_MAX_CHARS)),
      attachments: z
        .array(Attachment)
        .max(attachmentsPerMessage, strings().main.send.tooManyAttachments(attachmentsPerMessage)),
      quoteSeq: z.number().int().min(1).nullable(),
    })
    .refine((message) => message.text !== '' || message.attachments.length > 0, strings().main.send.empty)
}
