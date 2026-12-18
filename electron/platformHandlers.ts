import { app } from 'electron'
import { z } from 'zod'
import { BotId, MAIN_BOT_ID, PALETTE } from '../shared/bot'
import { ExposureItem } from '../shared/platform/exposure'
import { serversOf } from '../harness/mcp'
import { strings } from '../shared/strings'
import type { Store } from '../harness/store'
import type { PlatformLink } from './platformLink'
import type { PlatformStore } from './platformStore'

/** 平台协作的桥方法与助手：名片组装、清单与名录（委派与流程库的方法随各自的功能进来）。 */

interface PlatformHandlersContext {
  store: Store
  mcpConfigured: () => string[]
  searchKey: () => string | null
  platformStore: PlatformStore
  platformLink: PlatformLink
  /** 管家随插件装卸（harness/agent 的 butler）。 */
  createButlerPublic: () => string
  removeButlerPublic: () => void
}

export function createPlatformHandlers(context: PlatformHandlersContext) {
  const { store, platformLink, platformStore } = context
  // the receiving bot when nothing in the list is marked: the butler, and only without one the main bot
  const preferredReceiving = () => platformStore.view()?.butlerBotId ?? MAIN_BOT_ID
  const PlatformApply = z.object({
    serverUrl: z
      .string()
      .url()
      .max(2000)
      .refine(
        (value) =>
          new URL(value).protocol === 'https:' || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(value),
        { message: strings().platform.errors.plainHttp },
      ),
    platformUsername: z.string().trim().min(1).max(40),
    bots: ExposureItem.array().min(1).max(200),
    receivingBotId: BotId,
  })
  const PlatformPrefs = z.object({
    receivingBotId: z.string().nullable().optional(),
    publishingBotId: z.string().nullable().optional(),
    routingMode: z.enum(['butler', 'direct']).optional(),
    autoStart: z.boolean().optional(),
    adminBotId: z.string().nullable().optional(),
    butlerBotId: z.string().nullable().optional(),
    usageReport: z.boolean().optional(),
  })

  /** 名片输入：sidebar 的外形 + brain 的能力（MCP 服务名、能否联网、流程名），不传职责全文与密钥。 */
  function cardInputOf(localBotId: string): Record<string, unknown> | null {
    const state = store.get()
    const brain = state.bots[localBotId]
    const look = store.sidebar()?.bots.find((bot) => bot.id === localBotId)
    if (!brain || !look) return null
    return {
      name: look.name,
      shape: look.shape,
      color: PALETTE.find((color) => color.value === look.color)?.value ?? look.color,
      capabilities: {
        mcpServers: serversOf(brain, context.mcpConfigured()),
        hasWebSearch: context.searchKey() !== null,
        flowNames: brain.flows.map((flow) => flow.name),
      },
      clientVersion: app.getVersion(),
    }
  }

  // 侧边栏改动很密：名片对账合并到一秒内跑一次
  let syncTimer: ReturnType<typeof setTimeout> | null = null
  function syncCardsSoon() {
    if (!platformStore.isInstalled()) return
    if (syncTimer) return
    syncTimer = setTimeout(() => {
      syncTimer = null
      void platformLink.syncCards()
    }, 1_000)
  }

  /** 本地 bot 删除（彻底删除时已在清单外）：把它移出清单，名片对账删掉它的名片。 */
  async function removeExposedBot(localBotId: string) {
    const state = platformStore.view()
    if (!state?.exposure.some((item) => item.localBotId === localBotId)) return
    await platformLink
      .setExposure(
        state.exposure.filter((item) => item.localBotId !== localBotId),
        preferredReceiving(),
      )
      .catch(() => undefined)
  }

  const handlers = {
    getPlatform: () => platformLink.view(),
    installPlatform: () => platformLink.install(context.createButlerPublic()),
    uninstallPlatform: async () => platformLink.uninstall(() => context.removeButlerPublic()),
    applyPlatform: (input: unknown) => platformLink.apply(PlatformApply.parse(input)),
    setExposure: (items: unknown) => platformLink.setExposure(ExposureItem.array().parse(items), preferredReceiving()),
    setPlatformPrefs: (prefs: unknown) => platformLink.setPrefs(PlatformPrefs.parse(prefs)),
    getDirectory: () => platformLink.getDirectory(),
  }

  return {
    /** platformLink 构造时还拿不到这些：handlers.ts 用可变引用懒接线。 */
    cardInputOf,
    /** saveSidebar / deleteBot 后的联动入口。 */
    afterSidebarChange: () => syncCardsSoon(),
    beforeBotDeleted: (botId: string) => removeExposedBot(botId),
    handlers,
  }
}
