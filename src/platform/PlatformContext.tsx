import { createContext, useContext } from 'react'
import type { AppBridge } from '../../shared/bridge'
import type { Delegation } from '../../shared/platform/delegation'
import type { PlatformActions } from './usePlatform'

/** 聊天里的路由卡要平台委派的现状（任务板缓存）；App 在最外层放进来。 */

interface PlatformContextValue {
  bridge: AppBridge
  statusOf: (delegationId: string) => Delegation | undefined
  onReject: (delegationId: string, reason: string) => void
  autoStart: boolean // off: a waiting delegation says it waits for the user to click 开工
}

export const PlatformContext = createContext<PlatformContextValue | null>(null)

export const usePlatformContext = (): PlatformContextValue => {
  const value = useContext(PlatformContext)
  if (!value) throw new Error('PlatformContext missing')
  return value
}

/** App 在最外层算出的那份值：路由卡从任务板缓存读现状，拒绝后把任务板刷一遍。 */
export function platformContextValue(platform: PlatformActions, bridge: AppBridge): PlatformContextValue {
  return {
    bridge,
    statusOf: (delegationId: string) =>
      platform.state.board?.received.find((delegation) => delegation.id === delegationId),
    onReject: (delegationId: string, reason: string) => {
      void platform
        .rejectDelegation(delegationId, reason)
        .then(() => platform.loadBoard())
        .catch(() => undefined)
    },
    autoStart: platform.state.view?.autoStart ?? false,
  }
}
