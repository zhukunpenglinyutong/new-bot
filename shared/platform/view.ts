import { strings } from '../strings'
import { z } from 'zod'
import { Delegation, type DelegationStatus } from './delegation'
import type { MeView, OrgSettings } from './org'
import type { SharedFlow } from './sharedFlow'
import type { ExposureItem, RoutingMode } from './exposure'

/** 桌面端平台域的视图与事件：bridge 的载荷，渲染进程用它拼平台域界面。 */

type ConnectionKind =
  | 'off' // the plugin is not installed, or it is installed and not yet admitted
  | 'connecting' // the license is in hand, the SSE stream is not up yet
  | 'awaiting' // an application is filed, polling for the admin's decision
  | 'online' // the stream is up
  | 'error' // the last attempt failed; the link keeps retrying

export interface PlatformView {
  isInstalled: boolean // the plugin: platform.bin exists
  connection: { kind: ConnectionKind; message?: string } // message: why it is not online, readable
  me: Pick<MeView, 'userId' | 'name' | 'role'> | null
  orgName: string | null // the org's display name, from /v1/me
  serverUrl: string | null // where the platform lives, from platform.bin
  org: OrgSettings | null
  exposure: ExposureItem[]
  receivingBotId: string | null // a localBotId; null: none chosen (the UI falls back to the main bot)
  publishingBotId: string | null
  routingMode: RoutingMode
  adminBotId: string | null // the bot speaking for the console; only useful with a role=admin license
  butlerBotId: string | null // the pre-made bot the install created
  autoStart: boolean // 收到委派后不等确认就开工；关着时等用户在路由卡上点「开工」
  usageReport: boolean // 自愿上报的用量汇总，默认不上报
  minClientBlocked: string | null // set when the platform answered 426: the message to show
  admission: 'none' | 'pending' | 'rejected' // where the wizard stands
  admissionReason: string // the admin's reason, when rejected
}

export interface BoardView {
  sent: Delegation[]
  received: Delegation[]
}

/** 岛通知与系统通知的平台域来源；平台菜单角标也由它们累计。 */
export type PlatformNotice =
  | { kind: 'delegation-received'; delegation: Delegation }
  | {
      kind: 'delegation-changed'
      id: string
      status: DelegationStatus
      title: string
      statusText?: string
      rejectReason?: string
    }
  | { kind: 'delegation-reworked'; delegation: Delegation; note: string } // back for another round
  | { kind: 'questioned'; delegationId: string; title: string; question: string; options: string[] }
  | { kind: 'weekly'; created: number } // the org's weekly report arrived
  | { kind: 'flow-published'; flow: SharedFlow }
  | { kind: 'flow-updated'; flow: SharedFlow; toVersion: number }
  | { kind: 'org-notice'; title: string; text: string }
  | { kind: 'reminded'; id: string; fromUserName: string }
  | { kind: 'butler-fallback'; name: string } // the receiving bot fell back to this one; the user should know

/** 从 Entry 联合里挑出委派路由卡的类型别名（聊天行用）。 */
export type ExtractEntry<K extends string> = import('../../shared/bridge').Entry extends infer E
  ? E extends { kind: K }
    ? E
    : never
  : never

/** One conclusion the platform has not accepted yet (offline, restart), replayed on reconnect; stored in platform.bin. */
export interface PendingResult {
  delegationId: string
  status: 'done' | 'failed'
  text: string
  files: string[]
}

/** 通知里给用户看的一句话：岛通知与系统通知共用（electron/notifications 读它）。 */
export function noticeText(notice: PlatformNotice): string {
  const words = strings().platform.notice
  switch (notice.kind) {
    case 'delegation-received':
      return words.received(notice.delegation.fromUserName, notice.delegation.title)
    case 'delegation-changed':
      if (notice.status === 'completed') return words.changedDone(notice.title)
      if (notice.status === 'approved') return words.changedApproved(notice.title)
      if (notice.status === 'closed') return words.changedClosed(notice.title)
      if (notice.status === 'failed') return words.changedFailed(notice.title)
      if (notice.status === 'rejected') return words.changedRejected(notice.title)
      return words.changedOther(notice.title, notice.statusText ?? '')
    case 'delegation-reworked':
      return words.reworked(notice.delegation.title, notice.note)
    case 'questioned':
      return words.questioned(notice.title, notice.question)
    case 'weekly':
      return words.weekly(notice.created)
    case 'flow-published':
      return words.flowPublished(notice.flow.authorName, notice.flow.name)
    case 'flow-updated':
      return words.flowUpdated(notice.flow.name, notice.toVersion)
    case 'org-notice':
      return words.orgNotice(notice.title)
    case 'reminded':
      return words.reminded(notice.fromUserName, notice.id)
    case 'butler-fallback':
      return strings().platform.notice.receivingFallback(notice.name)
  }
}

/** bridge 里视图走 interface，客户端解析走这份 schema（两边同一个出处）。 */
export const BoardViewSchema = z.object({
  sent: z.array(Delegation),
  received: z.array(Delegation),
})
