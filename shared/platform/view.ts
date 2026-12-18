import type { MeView, OrgSettings } from './org'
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
