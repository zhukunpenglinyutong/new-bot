import { app } from 'electron'
import { z } from 'zod'
import type { PlatformDelegate } from '../harness/delegations'
import type { EntryInput } from '../harness/types'
import { serversOf } from '../harness/mcp'
import { BotId, MAIN_BOT_ID, PALETTE } from '../shared/bot'
import type { Delegation } from '../shared/platform/delegation'
import { ExposureItem } from '../shared/platform/exposure'
import { strings } from '../shared/strings'
import type { Store } from '../harness/store'
import type { PlatformLink } from './platformLink'
import type { PlatformStore } from './platformStore'

/** 平台协作的桥方法与助手：名片组装、用量汇总、结论投递、流程库、删 bot 联动。 */

interface PlatformHandlersContext {
  store: Store
  limits: () => { maxFlows: number; attachmentMegabytes: number }
  mcpConfigured: () => string[]
  searchKey: () => string | null
  harness: {
    platform: PlatformDelegate | null
    deliverEntry: (botId: string, input: EntryInput) => unknown
    createButlerPublic: () => string
    removeButlerPublic: () => void
  }
  platformStore: PlatformStore
  platformLink: PlatformLink
}

export function createPlatformHandlers(context: PlatformHandlersContext) {
  const { store, platformLink, platformStore } = context
  // the receiving bot when nothing in the list is marked: the butler, and only without one the main bot
  const preferredReceiving = () => platformStore.view()?.butlerBotId ?? MAIN_BOT_ID
  const DelegationId = z.string().min(1).max(100)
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
  const SendDelegation = z
    .object({
      toUserId: z.string().min(1).max(100),
      toBotId: z.string().nullable(),
      title: z.string().trim().min(1).max(40),
      instruction: z.string().trim().min(1).max(4000),
      attachments: z
        .array(
          z.object({
            name: z.string().min(1).max(255),
            data: z.instanceof(Uint8Array),
          }),
        )
        .max(10),
      deadlineAt: z.string().nullable(),
    })
    .refine(
      (input) =>
        input.attachments.reduce((sum, file) => sum + file.data.byteLength, 0) <=
        context.limits().attachmentMegabytes * 1_000_000,
      { message: strings().platform.errors.uploadTooLarge(context.limits().attachmentMegabytes) },
    )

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

  /** 发起方收到的结论：一条 task-result 进发布 bot 的聊天（复用现有投递）。同一单同一状态只投一次。 */
  /** 结论投递过的 (委派, 状态)，留在 platform.bin：重启后事件重放不再重复投。 */
  function markDelivered(delegationId: string, status: Delegation['status']) {
    const state = platformStore.view()
    if (!state) return
    const next = [...state.delivered.filter((entry) => entry.id !== delegationId), { id: delegationId, status }]
    platformStore.write({ ...state, delivered: next.slice(-200) })
  }
  function deliverDelegationResult(delegation: Delegation) {
    const publishing = platformStore.view()?.publishingBotId
    if (!publishing) return
    const done = delegation.status === 'completed'
    if (!done && !['failed', 'rejected', 'expired', 'canceled'].includes(delegation.status)) return
    if (
      platformStore.view()?.delivered.some((entry) => entry.id === delegation.id && entry.status === delegation.status)
    )
      return
    markDelivered(delegation.id, delegation.status)
    const text = done
      ? (delegation.resultText ?? '')
      : (delegation.failureReason ?? delegation.rejectReason ?? strings().platform.errors.offline)
    void context.harness.deliverEntry(publishing, {
      kind: 'task-result',
      taskId: `platform-${delegation.id}`,
      title: delegation.title,
      status: done ? 'done' : 'failed',
      text: delegation.resultAttachments?.length
        ? `${text}\n${strings().platform.errors.resultNote(`uploads/platform/${delegation.id}`)}`
        : text,
    })
  }

  /** 本地 bot 删除（彻底删除时已在清单外）：若还在清单，先按「bot 已删除」处理在途委派，再移出清单。 */
  async function removeExposedBot(localBotId: string) {
    const state = platformStore.view()
    if (!state?.exposure.some((item) => item.localBotId === localBotId)) return
    const platformBotId = `${state.userId}:${localBotId}`
    try {
      const board = await platformLink.getBoard()
      for (const delegation of board.received.filter(
        (each) => each.toBotId === platformBotId && ['pending', 'accepted', 'running'].includes(each.status),
      )) {
        await platformLink.facade().reportStatus(delegation.id, {
          status: 'failed',
          failureReason: strings().harness.platform.botDeleted,
        })
        await platformLink.stopDelegation(delegation.id)
      }
    } catch {
      /* 平台不可达：下一条对账会补删名片 */
    }
    await platformLink
      .setExposure(
        state.exposure.filter((item) => item.localBotId !== localBotId),
        preferredReceiving(),
      )
      .catch(() => undefined)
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

  const handlers = {
    getPlatform: () => platformLink.view(),
    installPlatform: () => platformLink.install(context.harness.createButlerPublic()),
    uninstallPlatform: async () => {
      // 卸载前把在途的平台任务停下并如实回传（界面上那句「在途的委派会按失败处理」就是这里兑现的）
      for (const task of store.unfinishedTasks().filter((each) => each.source.kind === 'platform')) {
        const delegationId = task.source.kind === 'platform' ? task.source.delegationId : ''
        try {
          await platformLink.facade().reportStatus(delegationId, {
            status: 'failed',
            failureReason: strings().harness.platform.uninstalled,
          })
        } catch {
          /* 平台不可达也照卸载：本地已尽力 */
        }
        await context.harness.platform?.abortDelegation(delegationId)
      }
      // 还在路由箱里等着的委派没有任务可停：撤掉它们的开工计时器，别为已卸载的平台开工
      context.harness.platform?.clearRoutings()
      await platformLink.uninstall(() => context.harness.removeButlerPublic())
    },
    applyPlatform: (input: unknown) => platformLink.apply(PlatformApply.parse(input)),
    setExposure: (items: unknown) => platformLink.setExposure(ExposureItem.array().parse(items), preferredReceiving()),
    setPlatformPrefs: (prefs: unknown) => platformLink.setPrefs(PlatformPrefs.parse(prefs)),
    getDirectory: () => platformLink.getDirectory(),
    getBoard: () => platformLink.getBoard(),
    sendDelegation: (input: unknown) => platformLink.sendDelegation(SendDelegation.parse(input)),
    cancelDelegation: (id: unknown) => platformLink.cancelDelegation(DelegationId.parse(id)),
    approveDelegation: (id: unknown) => platformLink.approveDelegation(DelegationId.parse(id)),
    reworkDelegation: (id: unknown, note: unknown) =>
      platformLink.reworkDelegation(DelegationId.parse(id), z.string().trim().min(1).max(200).parse(note)),
    closeDelegation: (id: unknown) => platformLink.closeDelegation(DelegationId.parse(id)),
    relayDelegation: (id: unknown, toUserId: unknown, toBotId: unknown) =>
      platformLink.relayDelegation(
        DelegationId.parse(id),
        z.string().min(1).max(100).parse(toUserId),
        z.string().max(200).nullable().parse(toBotId),
      ),
    answerDelegationConfirmation: (delegationId: unknown, confirmationId: unknown, answer: unknown) =>
      platformLink.answerDelegationConfirmation(
        DelegationId.parse(delegationId),
        z.string().min(1).max(100).parse(confirmationId),
        z.string().trim().min(1).max(100).parse(answer),
      ),
    remindDelegation: (id: unknown) => platformLink.remindDelegation(DelegationId.parse(id)),
    rejectDelegation: async (id: unknown, reason: unknown) => {
      const delegationId = DelegationId.parse(id)
      await platformLink.rejectDelegation(delegationId, z.string().trim().min(1).max(200).parse(reason))
      return (await platformLink.getBoard()).received.find((each) => each.id === delegationId)
    },
    stopDelegation: (id: unknown) => platformLink.stopDelegation(DelegationId.parse(id)),
    assignDelegation: (id: unknown, botId: unknown) =>
      context.harness.platform?.assignDelegation(DelegationId.parse(id), BotId.parse(botId)),
  }

  return {
    /** platformLink 构造时还拿不到这些：handlers.ts 用可变引用懒接线。 */
    cardInputOf,
    deliverDelegationResult,
    /** saveSidebar / deleteBot 后的联动入口。 */
    afterSidebarChange: () => syncCardsSoon(),
    beforeBotDeleted: (botId: string) => removeExposedBot(botId),
    handlers,
  }
}
