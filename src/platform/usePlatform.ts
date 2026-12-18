import type { AppBridge } from '../../shared/bridge'
import type { ExposureItem } from '../../shared/platform/exposure'
import type { PlatformUi } from './platformState'
import { ipcErrorMessage } from '../ipcErrorMessage'

/** 平台域的动作集：useHarness 持有状态与订阅，界面从这里拿动作。失败原样抛给调用方（对话框里就地显示）。 */

export type PlatformHandle = PlatformActions

export interface PlatformActions {
  bridge: AppBridge
  state: PlatformUi
  dispatch: (event: import('./platformState').PlatformEvent) => void
  refresh: () => Promise<void>
  refreshAll: () => Promise<void>
  loadDirectory: () => Promise<void>
  loadBoard: () => Promise<void>
  loadFlows: (query: string) => Promise<void>
  install: () => Promise<void>
  uninstall: () => Promise<void>
  apply: (input: Parameters<AppBridge['applyPlatform']>[0]) => Promise<void>
  setExposure: (items: ExposureItem[]) => Promise<void>
  setPrefs: (prefs: Parameters<AppBridge['setPlatformPrefs']>[0]) => Promise<void>
  sendDelegation: (input: {
    toUserId: string
    toBotId: string | null
    title: string
    instruction: string
    attachments: { name: string; data: Uint8Array }[]
    deadlineAt: string | null
  }) => Promise<void>
  cancelDelegation: (id: string) => Promise<unknown>
  approveDelegation: (id: string) => Promise<unknown>
  reworkDelegation: (id: string, note: string) => Promise<unknown>
  closeDelegation: (id: string) => Promise<unknown>
  relayDelegation: (id: string, toUserId: string, toBotId: string | null) => Promise<unknown>
  answerDelegationConfirmation: (delegationId: string, confirmationId: string, answer: string) => Promise<unknown>
  remindDelegation: (id: string) => Promise<unknown>
  rejectDelegation: (id: string, reason: string) => Promise<unknown>
  stopDelegation: (id: string) => Promise<unknown>
}

/** 桥方法包一层可读错误：IPC 的失败在这里统一翻成用户看得懂的话。 */
export function platformActions(
  bridge: AppBridge,
  state: PlatformActions['state'],
  dispatch: PlatformActions['dispatch'],
): PlatformActions {
  return {
    bridge,
    state,
    dispatch,
    refresh: async () => {
      const view = await bridge.getPlatform()
      dispatch({ kind: 'platform', view })
    },
    loadDirectory: async () => dispatch({ kind: 'directory', directory: await bridge.getDirectory() }),
    // 打开对话框时补一次新的：名录、任务板、流程库只在首次连上时拉过，错过事件后一直显示旧缓存
    refreshAll: async () => {
      await Promise.allSettled([
        bridge.getDirectory().then((directory) => dispatch({ kind: 'directory', directory })),
        bridge.getBoard().then((board) => dispatch({ kind: 'board', board })),
        bridge.getSharedFlows('').then((flows) => dispatch({ kind: 'shared-flows', flows })),
      ])
    },
    loadBoard: async () => dispatch({ kind: 'board', board: await bridge.getBoard() }),
    loadFlows: async (query: string) => dispatch({ kind: 'shared-flows', flows: await bridge.getSharedFlows(query) }),
    install: async () => dispatch({ kind: 'platform', view: await bridge.installPlatform() }),
    uninstall: () => bridge.uninstallPlatform(),
    apply: async (input) => dispatch({ kind: 'platform', view: await bridge.applyPlatform(input) }),
    setExposure: async (items) => dispatch({ kind: 'platform', view: await bridge.setExposure(items) }),
    setPrefs: async (prefs) => dispatch({ kind: 'platform', view: await bridge.setPlatformPrefs(prefs) }),
    sendDelegation: async (input) => {
      try {
        await bridge.sendDelegation(input)
      } catch (error) {
        throw new Error(ipcErrorMessage(error))
      }
    },
    cancelDelegation: (id) => bridge.cancelDelegation(id),
    approveDelegation: (id) => bridge.approveDelegation(id),
    reworkDelegation: (id, note) => bridge.reworkDelegation(id, note),
    closeDelegation: (id) => bridge.closeDelegation(id),
    relayDelegation: (id, toUserId, toBotId) => bridge.relayDelegation(id, toUserId, toBotId),
    answerDelegationConfirmation: (delegationId, confirmationId, answer) =>
      bridge.answerDelegationConfirmation(delegationId, confirmationId, answer),
    remindDelegation: (id) => bridge.remindDelegation(id),
    rejectDelegation: (id, reason) => bridge.rejectDelegation(id, reason),
    stopDelegation: (id) => bridge.stopDelegation(id),
  }
}
