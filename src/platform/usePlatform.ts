import type { AppBridge } from '../../shared/bridge'
import type { PlatformUi } from './platformState'

/** 平台域的动作集：useHarness 持有状态与订阅，界面从这里拿动作。失败原样抛给调用方（对话框里就地显示）。 */

export type PlatformHandle = PlatformActions

export interface PlatformActions {
  bridge: AppBridge
  state: PlatformUi
  dispatch: (event: import('./platformState').PlatformEvent) => void
  refresh: () => Promise<void>
  install: () => Promise<void>
  uninstall: () => Promise<void>
  apply: (input: Parameters<AppBridge['applyPlatform']>[0]) => Promise<void>
  setPrefs: (prefs: Parameters<AppBridge['setPlatformPrefs']>[0]) => Promise<void>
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
    install: async () => dispatch({ kind: 'platform', view: await bridge.installPlatform() }),
    uninstall: () => bridge.uninstallPlatform(),
    apply: async (input) => dispatch({ kind: 'platform', view: await bridge.applyPlatform(input) }),
    setPrefs: async (prefs) => dispatch({ kind: 'platform', view: await bridge.setPlatformPrefs(prefs) }),
  }
}
