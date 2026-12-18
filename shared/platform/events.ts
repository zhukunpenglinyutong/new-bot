import { z } from 'zod'
import { Delegation, DelegationConfirmation } from './delegation'
import { DirectoryUser } from './directory'
import { WeeklyReport } from './report'
import { SharedFlow } from './sharedFlow'

/** 平台推给桌面端的事件（SSE，at-least-once，客户端按事件 cursor 去重）。客户端暴露面白名单写死在这里：新事件默认不给。
 * reworked/relayed/questioned 比旧的三类动作宽（能「让接收方再跑一次」「把一句话送进正在跑的任务」），是有意为之。 */

export const PlatformEvent = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('delegation.assigned'), delegation: Delegation }), // to the receiver
  z.object({ kind: z.literal('delegation.changed'), delegation: Delegation }), // to the sender and the receiver
  z.object({ kind: z.literal('delegation.reworked'), delegation: Delegation }), // to the receiver: run the round again
  z.object({ kind: z.literal('delegation.relayed'), delegation: Delegation }), // to the sender and the original receiver
  z.object({ kind: z.literal('delegation.questioned'), confirmation: DelegationConfirmation }), // to the sender
  z.object({ kind: z.literal('delegation.answered'), confirmation: DelegationConfirmation }), // to the receiver
  z.object({ kind: z.literal('delegation.reminded'), id: z.string(), fromUserName: z.string() }), // to the receiver
  z.object({ kind: z.literal('flow.published'), flow: SharedFlow }), // to everyone
  z.object({ kind: z.literal('flow.updated'), flow: SharedFlow, toVersion: z.number().int().min(1) }), // to installers
  z.object({ kind: z.literal('presence.changed'), platformBotId: z.string(), isOnline: z.boolean() }), // to everyone
  z.object({ kind: z.literal('org.notice'), title: z.string(), text: z.string(), at: z.string() }), // to everyone
  z.object({ kind: z.literal('report.weekly'), report: WeeklyReport }), // to admins
  z.object({ kind: z.literal('directory.changed'), user: DirectoryUser }), // to everyone
])
export type PlatformEvent = z.infer<typeof PlatformEvent>
