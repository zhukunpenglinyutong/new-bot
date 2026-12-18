import type { HarnessEvent } from '../../shared/bridge'
import type { DirectoryView } from '../../shared/platform/directory'
import type { BoardView, PlatformView } from '../../shared/platform/view'
import type { SharedFlow } from '../../shared/platform/sharedFlow'

/** 平台域的界面状态：bridge 事件与读取结果喂进来的纯 reducer（平台域独立，不塞进 Thread）。 */

export interface PlatformUi {
  view: PlatformView | null
  directory: DirectoryView | null
  board: BoardView | null
  flows: SharedFlow[]
  unread: number // 平台菜单角标：没看过的委派与公告
}

export const INITIAL_PLATFORM: PlatformUi = { view: null, directory: null, board: null, flows: [], unread: 0 }

export type PlatformEvent =
  | Extract<HarnessEvent, { kind: 'platform' | 'directory' | 'board' | 'shared-flows' }>
  | Extract<HarnessEvent, { kind: 'platform-notice' }>
  | { kind: 'platform-read' } // the user opened the platform dialog: the badge clears

export function platformState(state: PlatformUi, event: PlatformEvent): PlatformUi {
  switch (event.kind) {
    case 'platform':
      return { ...state, view: event.view }
    case 'directory':
      return { ...state, directory: event.directory }
    case 'board':
      return { ...state, board: event.board }
    case 'shared-flows':
      return { ...state, flows: event.flows }
    case 'platform-notice':
      return { ...state, unread: state.unread + 1 }
    case 'platform-read':
      return { ...state, unread: 0 }
    default:
      return event satisfies never
  }
}

/** demo 与测试的桥用：未安装插件时的完整视图。 */
export const EMPTY_PLATFORM_VIEW = (message = '') => ({
  isInstalled: false,
  connection: { kind: 'off' as const, ...(message ? { message } : {}) },
  me: null,
  orgName: null,
  serverUrl: null,
  org: null,
  exposure: [],
  receivingBotId: null,
  publishingBotId: null,
  routingMode: 'butler' as const,
  autoStart: false,
  adminBotId: null,
  butlerBotId: null,
  usageReport: false,
  minClientBlocked: null,
  admission: 'none' as const,
  admissionReason: '',
})

/** The sidebar rail's platform entry: there since the plugin is installed, badge on unread notices. */
export const platformEntryOf = (state: PlatformUi) => ({
  installed: state.view?.isInstalled === true,
  unread: state.unread,
})
