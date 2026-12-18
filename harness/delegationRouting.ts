import { type ToolSet, tool } from 'ai'
import { z } from 'zod'
import { MAIN_BOT_ID } from '../shared/bot'
import type { HarnessEvent } from '../shared/bridge'
import type { Delegation } from '../shared/platform/delegation'
import { strings } from '../shared/strings'
import type { PlatformLink } from './delegations'
import type { Store } from './store'
import type { Task } from './types'

/** 路由箱：一件委派受理之后、开工之前待的地方。路由卡进接待方（平台管家）的聊天；由谁来做——开了自动开工时接待方定，60 秒不定按推荐开工；
 * 没开时它的分派只是建议，等用户在卡上点了「开工」才开始。重启后对账把还开着的那几件放回来。 */

export interface Routing {
  delegation: Delegation
  recommended: { botId: string; name: string }
  candidates: { botId: string; name: string }[]
  attachmentPaths: string[] // downloaded once at arrival; the start needs them
  rework?: { round: number; note: string; lastResult: string }
  timer?: ReturnType<typeof setTimeout> // only while auto-start is on and the hub does the routing
}

const ROUTING_TIMEOUT_MS = 60_000

/** 返工的一单：这是第几轮、上一轮的结论和发起方的退回说明。 */
export function reworkOf(delegation: Delegation): Routing['rework'] {
  if (!delegation.reworkCount) return undefined
  const last = delegation.deliveries?.at(-1)
  return {
    round: delegation.reworkCount + 1,
    note: last?.reworkNote ?? '',
    lastResult: last?.resultText ?? '',
  }
}

export function createRouting(options: {
  store: Store
  emit: (event: HarnessEvent) => void
  // wakes the hub for a routing turn: that turn has the routing tools only, so the hub cannot do the delegated work itself
  wakeToRoute: (botId: string) => void
  link: () => PlatformLink | null
  // what the rest of the delegate does once a routing is settled
  start: (delegation: Delegation, localBotId: string, attachmentPaths: string[], rework?: Routing['rework']) => Task
  reject: (delegationId: string, reason: string) => Promise<void>
}) {
  const { store, emit, wakeToRoute, link } = options
  const routings = new Map<string, Routing>()
  const botName = (localBotId: string) => store.get().bots[localBotId]?.name ?? localBotId
  const candidateOf = (localBotId: string) => ({ botId: localBotId, name: botName(localBotId) })

  /** 接待委派的 bot：平台管家在侧边栏里就是它；没有它（被删掉了）才轮到主 Bot。 */
  const hubBotId = () => {
    const butlerId = link()?.butlerBotId()
    return butlerId && store.get().roster.includes(butlerId) ? butlerId : MAIN_BOT_ID
  }

  const has = (delegationId: string) => routings.has(delegationId)

  function clear(delegationId: string) {
    const routing = routings.get(delegationId)
    if (!routing) return
    clearTimeout(routing.timer)
    routings.delete(delegationId)
  }

  const clearAll = () => {
    for (const delegationId of [...routings.keys()]) clear(delegationId)
  }

  function routingOf(delegationId: string, botId: string): Routing {
    const routing = routings.get(delegationId)
    if (!routing) throw new Error(strings().harness.platform.routingGone)
    if (![routing.recommended, ...routing.candidates].some((candidate) => candidate.botId === botId))
      throw new Error(strings().harness.platform.notInList(botId))
    return routing
  }

  /** 开工：推荐的或候选里的一个。落了 Task 才清出路由箱，开工失败时这一件还在。 */
  function confirm(delegationId: string, botId: string): Task {
    const routing = routingOf(delegationId, botId)
    const task = options.start(routing.delegation, botId, routing.attachmentPaths, routing.rework)
    clear(delegationId)
    return task
  }

  function put(delegation: Delegation, attachmentPaths: string[]) {
    const linkNow = link()
    const localBotId = delegation.toBotId?.split(':')[1]
    if (!linkNow || !localBotId) return null
    const rework = reworkOf(delegation)
    const routing: Routing = {
      delegation,
      recommended: candidateOf(localBotId),
      candidates: linkNow
        .exposure()
        .filter((item) => item.localBotId !== localBotId && store.get().bots[item.localBotId])
        .map((item) => candidateOf(item.localBotId)),
      attachmentPaths,
      ...(rework ? { rework } : {}),
    }
    // 在线任务不因犹豫而悬挂：只有开着自动开工才计时
    const byHub = linkNow.routingMode() !== 'direct'
    routings.set(
      delegation.id,
      byHub && linkNow.autoStart()
        ? {
            ...routing,
            timer: setTimeout(() => {
              if (routings.has(delegation.id)) confirm(delegation.id, routing.recommended.botId)
            }, ROUTING_TIMEOUT_MS),
          }
        : routing,
    )
    return { routing, byHub }
  }

  /** 新到的一单：放进路由箱，路由卡进接待方的聊天；由接待方路由时叫醒它来决定（或建议）。 */
  function open(delegation: Delegation, attachmentPaths: string[]) {
    const placed = put(delegation, attachmentPaths)
    if (!placed) return
    const { recommended, candidates, rework } = placed.routing
    const hub = hubBotId()
    const entry = store.append(hub, {
      kind: 'delegation-request',
      delegationId: delegation.id,
      fromUserName: delegation.fromUserName,
      ...(delegation.fromBotName ? { fromBotName: delegation.fromBotName } : {}),
      title: delegation.title,
      instruction: delegation.instruction,
      recommendedBotId: recommended.botId,
      recommendedBotName: recommended.name,
      candidates,
      ...(delegation.attachments.length ? { attachments: delegation.attachments.map((file) => file.name) } : {}),
      ...(delegation.deadlineAt ? { deadlineAt: Date.parse(delegation.deadlineAt) } : {}),
      ...(rework ? { round: rework.round, reworkNote: rework.note, lastResult: rework.lastResult } : {}),
    })
    emit({ kind: 'entry', botId: hub, entry })
    if (placed.byHub) wakeToRoute(hub)
  }

  /** 重启前还在路由箱里的一单：放回去等用户点，不再写一张卡。 */
  function restore(delegation: Delegation, attachmentPaths: string[]) {
    put(delegation, attachmentPaths)
  }

  /** 接待方（平台管家）的路由工具：装了插件就在，描述固定；待路由的清单走 turn note（pending），不随事件增减工具。 */
  function tools(): ToolSet {
    return {
      assign_delegation: tool({
        description:
          '决定一件平台委派由谁来做：填委派 id 和执行的 Bot。开着自动开工时任务马上开始；没开时这只是给用户的建议，要等用户在路由卡上点了「开工」才开始，返回里会写明是哪一种。待路由的委派清单在每轮最后的系统记录里；没有这一节就说明此刻没有待路由的委派，不要凭空填 id。',
        inputSchema: z.object({
          delegationId: z.string().describe('待路由委派的 id'),
          botId: z.string().describe('执行的 Bot 的本地 id'),
        }),
        execute: async ({ delegationId, botId }) => {
          if (link()?.autoStart()) {
            const task = confirm(delegationId, botId)
            return { assigned: botId, taskId: task.id, status: task.status, started: true }
          }
          routingOf(delegationId, botId)
          return { proposed: botId, started: false, note: strings().harness.platform.awaitingUser }
        },
      }),
      reject_delegation: tool({
        description:
          '拒绝一个平台委派：要说清原因，发起方看得到。适合做不了、职责不对、或说明有问题的委派。委派 id 看每轮最后的系统记录。',
        inputSchema: z.object({
          delegationId: z.string().describe('待路由委派的 id'),
          reason: z.string().min(1).max(200).describe('可读的拒绝原因'),
        }),
        execute: async ({ delegationId, reason }) => {
          if (!routings.has(delegationId)) throw new Error(strings().harness.platform.routingGone)
          clear(delegationId)
          await options.reject(delegationId, reason)
          return { rejected: delegationId }
        },
      }),
    }
  }

  /** turn note 的「待路由的委派」一节：没开自动开工时先说清楚，这些在用户点「开工」之前轮不到 bot 动手。 */
  const pending = () => {
    const lines = [...routings.values()].map(
      ({ delegation, recommended }) =>
        `- ${delegation.id}「${delegation.title}」（推荐 ${recommended.name}${
          link()?.autoStart() ? '' : `，${strings().harness.platform.awaitingShort}`
        }）`,
    )
    if (lines.length > 0 && !link()?.autoStart()) lines.unshift(strings().harness.platform.routingHold)
    return lines
  }

  return { hubBotId, open, restore, has, clear, clearAll, confirm, tools, pending }
}
