import { tool } from 'ai'
import type { ToolSet } from 'ai'
import { z } from 'zod'
import { DelegationStatus, type Delegation } from '../shared/platform/delegation'
import type { BotCard } from '../shared/platform/botCard'
import type { DirectoryUser, DirectoryView } from '../shared/platform/directory'
import { TIMEZONE } from '../shared/timezone'
import { strings } from '../shared/strings'
import type { PlatformDelegate, PlatformLink } from './delegations'

/** 两个代理 bot 的工具：平台管家答「我的委派怎么样了」、查名录、代发委派；管理 bot 代理平台管理——查询直答，
 * 变更类先生成确认问题（ask_user），管理员点按后才以 confirmed 再调一次执行。与控制台页面同 API 同审计。 */

export interface DelegationDraft {
  toUserId: string
  toBotId: string | null // a platformBotId; null: the receiver's default receiving card
  title: string
  instruction: string
  deadlineAt: string | null // ISO
}

/** electron/platformLink 实现的平台接口；结构化类型。 */
export interface PlatformApi {
  board(): Promise<{ sent: Delegation[]; received: Delegation[] }>
  directory(): Promise<DirectoryView>
  /** 本机在平台上的用户 id：名录里要认出哪一个是用户自己。 */
  userId(): string
  sendDelegation(draft: DelegationDraft): Promise<Delegation>
  remind(delegationId: string): Promise<void>
  adminGet(path: string): Promise<unknown>
  adminPost(path: string, body: Record<string, unknown>): Promise<unknown>
}

const STATUS_WORDS: Record<string, string> = {
  pending: '待接收',
  accepted: '已受理',
  running: '进行中',
  completed: '已交付，等验收',
  approved: '已验收',
  closed: '已关闭',
  failed: '已失败',
  rejected: '已拒绝',
  canceled: '已撤回',
  expired: '已过期',
}

const when = (iso: string) => {
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: TIMEZONE,
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso))
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((each) => each.type === type)?.value ?? ''
  return `${part('month')}-${part('day')} ${part('hour')}:${part('minute')}`
}

const countsOf = (list: Delegation[]) =>
  list.reduce<Record<string, number>>(
    (counts, each) => ({ ...counts, [each.status]: (counts[each.status] ?? 0) + 1 }),
    {},
  )

const lineOf = (delegation: Delegation, other: string) =>
  `- [${delegation.id}] ${delegation.title}（${STATUS_WORDS[delegation.status]}${delegation.statusText ? `，${delegation.statusText}` : ''}；${other}${delegation.executorBotName ? `；执行：${delegation.executorBotName}` : ''}${delegation.deadlineAt ? `；截止 ${when(delegation.deadlineAt)}` : ''}${delegation.status === 'completed' && delegation.resultText ? `；结论：${delegation.resultText}` : ''}${delegation.rejectReason ? `；拒绝原因：${delegation.rejectReason}` : ''}${delegation.failureReason ? `；失败原因：${delegation.failureReason}` : ''}）`

const cardLine = (card: BotCard) =>
  `  - Bot「${card.name}」platformBotId: ${card.platformBotId}${card.isDefaultReceiving ? '（接收 Bot）' : ''}${card.isEnabled ? '' : '（已停用，不接新委派）'}${card.capabilities.hasWebSearch ? '，可联网搜索' : ''}${card.capabilities.flowNames.length ? `，流程：${card.capabilities.flowNames.join('、')}` : ''}${card.bio ? `；简介：${card.bio}` : ''}`

const userLine = (user: DirectoryUser) =>
  [
    `- ${user.name}（${user.isOnline ? '在线' : '离线'}${user.role === 'admin' ? '，管理员' : ''}）userId: ${user.userId}`,
    ...(user.cards.length > 0 ? user.cards.map(cardLine) : ['  （没有暴露 Bot）']),
  ].join('\n')

/** 一个聊天轮在常用工具之外拿到的平台工具：接待方拿路由，平台管家拿自己的，管理 bot 拿管理的。 */
export function chatPlatformTools(
  platform: PlatformDelegate | null,
  link: PlatformLink | null,
  botId: string,
): ToolSet {
  if (!platform || !link) return {}
  const api: PlatformApi = {
    board: () => link.board(),
    directory: () => link.directory(),
    userId: () => link.userId(),
    sendDelegation: (draft) => link.sendDelegation(draft),
    remind: (id) => link.remindDelegation(id),
    adminGet: (path) => link.adminGet(path),
    adminPost: (path, body) => link.adminPost(path, body),
  }
  return {
    // 接待委派是平台管家的职责：别的 bot 不拿到 assign/reject 工具，待路由的清单也只进它的系统记录
    ...(platform.routingHubBotId() === botId ? platform.routingTools() : {}),
    ...(link.butlerBotId() === botId ? butlerTools(api) : {}),
    ...(link.role() === 'admin' && link.adminBotId() === botId ? adminTools(api) : {}),
  }
}

export function butlerTools(api: PlatformApi) {
  return {
    my_delegations: tool({
      description:
        '查询平台上你发出和你收到的委派及它们的最新状态。box 选看哪一栏：sent 发出的、received 收到的、all 都看（默认）。status 只看某一种（pending 待接收、accepted 已受理、running 进行中、completed 已交付等验收、approved 已验收、closed 已关闭、failed 失败、rejected 已拒绝、canceled 已撤回、expired 已过期），不填都列。用户问「我发的任务怎么样了」「收到哪些委派」「有哪些做完的」时用。',
      inputSchema: z.object({
        box: z.enum(['sent', 'received', 'all']).optional(),
        status: DelegationStatus.optional(),
      }),
      execute: async ({ box = 'all', status }) => {
        const [{ sent, received }, { users }] = await Promise.all([api.board(), api.directory()])
        const nameOf = (userId: string) => users.find((user) => user.userId === userId)?.name ?? userId
        const keep = (each: Delegation) => !status || each.status === status
        const sentLines = sent.filter(keep).map((each) => lineOf(each, `发给 ${nameOf(each.toUserId)}`))
        const receivedLines = received
          .filter(keep)
          .map((each) => lineOf(each, `来自 ${each.fromUserName}${each.fromBotName ? `的 ${each.fromBotName}` : ''}`))
        const group = (label: string, lines: string[]) => [label, ...(lines.length > 0 ? lines : ['（无）'])].join('\n')
        const waitingForRouting =
          box !== 'sent' &&
          received.some((each) => each.status === 'pending' || (each.status === 'accepted' && !each.executorBotId))
        return {
          report: [
            ...(box === 'received' ? [] : [group(strings().harness.platformTools.sent(sent.length), sentLines)]),
            ...(box === 'sent'
              ? []
              : [group(strings().harness.platformTools.received(received.length), receivedLines)]),
          ].join('\n'),
          counts: { sent: countsOf(sent), received: countsOf(received) },
          hint: [
            strings().harness.platformTools.butlerHint,
            ...(waitingForRouting ? [strings().harness.platformTools.routingHint] : []),
          ].join('\n'),
        }
      },
    }),
    lookup_directory: tool({
      description:
        '查平台名录：平台上有哪些同事、在不在线、各自暴露了哪些 Bot（名字、简介、是不是接收 Bot、有什么能力）。用户问「谁在线」「平台上有哪些人」「某人有什么 Bot」「这事该找谁」时用；发委派前也用它拿对方的 userId 和 Bot 的 platformBotId。名录里没有用户自己——委派是发给同事的。keyword 按人名或 Bot 名过滤，不填列全部。',
      inputSchema: z.object({ keyword: z.string().optional().describe('人名或 Bot 名的关键词，可空') }),
      execute: async ({ keyword }) => {
        const needle = keyword?.trim() ?? ''
        const me = api.userId()
        const { users } = await api.directory()
        const matched = users
          .filter((user) => user.userId !== me)
          .filter(
            (user) => !needle || user.name.includes(needle) || user.cards.some((card) => card.name.includes(needle)),
          )
        return {
          report:
            matched.length > 0 ? matched.map(userLine).join('\n') : strings().harness.platformTools.directoryEmpty,
          online: matched.filter((user) => user.isOnline).length,
          hint: strings().harness.platformTools.directoryHint,
        }
      },
    }),
    send_delegation: tool({
      description:
        '给平台上的一位同事发委派（任务）。先用 lookup_directory 拿到对方的 userId 和 Bot 的 platformBotId；toBotId 不填就交给对方的接收 Bot。instruction 要写全，对方只看得到这一段。这是发给别人、要占用对方 Bot 的事，每次都先确认：第一次 confirmed 填 false，会拿到一条确认问题，用 ask_user 原样问用户；用户同意后再以同样的参数、confirmed=true 调一次，不同意就不发。',
      inputSchema: z.object({
        toUserId: z.string().describe('对方的 userId，lookup_directory 里有'),
        toBotId: z.string().optional().describe('对方 Bot 的 platformBotId；不填交给对方的接收 Bot'),
        title: z.string().trim().min(1).max(40).describe('一句话标题，40 字内'),
        instruction: z.string().trim().min(1).describe('要做的事：目标、范围、交付什么、注意事项'),
        deadlineHours: z.number().positive().max(720).optional().describe('几小时内要结果；不填不设截止'),
        confirmed: z.boolean().describe('第一次一定填 false：会拿到一条确认问题'),
      }),
      execute: async ({ toUserId, toBotId, title, instruction, deadlineHours, confirmed }) => {
        if (toUserId === api.userId()) throw new Error(strings().harness.platformTools.selfDelegation)
        if (!confirmed) {
          const { users } = await api.directory()
          const user = users.find((each) => each.userId === toUserId)
          const words = strings().harness.platformTools
          return {
            confirmation: words.confirmSend(
              user?.name ?? toUserId,
              user?.cards.find((card) => card.platformBotId === toBotId)?.name ?? null,
              title,
              instruction,
              deadlineHours ?? null,
            ),
            next: words.confirmSendNext,
          }
        }
        const delegation = await api.sendDelegation({
          toUserId,
          toBotId: toBotId ?? null,
          title,
          instruction,
          deadlineAt: deadlineHours ? new Date(Date.now() + deadlineHours * 3_600_000).toISOString() : null,
        })
        return { sent: delegation.id, status: delegation.status, hint: strings().harness.platformTools.sentHint }
      },
    }),
    remind_delegation: tool({
      description: '催办一件你发出的、还没结束的委派（填委派 id，my_delegations 里有）。每单每小时限一次。',
      inputSchema: z.object({ delegationId: z.string().describe('委派的 id') }),
      execute: async ({ delegationId }) => {
        await api.remind(delegationId)
        return { reminded: delegationId }
      },
    }),
  }
}

function adminTools(api: PlatformApi) {
  const decide = (label: string, path: (id: string) => string) =>
    tool({
      description: label,
      inputSchema: z.object({
        id: z.string().describe('对象的 id'),
        approve: z.boolean().describe('true 同意/启用，false 拒绝/停用'),
        confirmed: z
          .boolean()
          .describe(
            '第一次一定填 false：会拿到一条确认问题，用 ask_user 问管理员；管理员同意后（你会看到引用该问题的回复）再用 true 调一次执行',
          ),
      }),
      execute: async ({ id, approve, confirmed }) => {
        if (!confirmed)
          return {
            confirmation: strings().harness.platformTools.confirm(label, id, approve),
            next: strings().harness.platformTools.confirmNext,
          }
        await api.adminPost(path(id), { approve })
        return { done: id, approve }
      },
    })
  return {
    admin_query: tool({
      description:
        '查询平台管理数据：applications（待审/全部申请）、users（用户与状态）、cards（名片与状态）、delegations（台账）、audit（审计）、health（部署健康）。kind 选一个。',
      inputSchema: z.object({
        kind: z.enum(['applications', 'users', 'cards', 'delegations', 'audit', 'health']),
      }),
      execute: async ({ kind }) => {
        const paths: Record<string, string> = {
          applications: '/console/api/applications',
          users: '/console/api/users',
          cards: '/console/api/users', // 名片跟着用户列表走
          delegations: '/console/api/delegations',
          audit: '/console/api/audit',
          health: '/console/api/health',
        }
        return api.adminGet(paths[kind])
      },
    }),
    admin_decide_application: decide(
      '批准或拒绝一条平台准入申请（批准后用户与名片即刻生效）',
      (id) => `/console/api/applications/${id}/decision`,
    ),
    admin_set_user: decide(
      '启用或停用一个平台用户（停用撤销全部许可、移出名录、其在途委派按失败处理）',
      (id) => `/console/api/users/${id}/status`,
    ),
    admin_set_card: decide(
      '停用或恢复一张平台名片（挡新委派不挡在途）',
      (id) => `/console/api/cards/${encodeURIComponent(id)}/status`,
    ),
    admin_announce: tool({
      description: '向全平台广播一条公告，进每个人的岛通知。变更类：先拿确认问题问管理员，同意后再 confirmed 执行。',
      inputSchema: z.object({
        title: z.string().min(1).max(100),
        text: z.string().min(1).max(2000),
        confirmed: z.boolean().describe('第一次一定填 false：拿到确认问题先问管理员'),
      }),
      execute: async ({ title, text, confirmed }) => {
        if (!confirmed)
          return {
            confirmation: strings().harness.platformTools.confirmNotice(title),
            next: strings().harness.platformTools.confirmNext,
          }
        await api.adminPost('/console/api/notices', { title, text })
        return { done: title }
      },
    }),
  }
}
