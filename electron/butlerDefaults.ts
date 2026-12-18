import type { ExposureItem } from '../shared/platform/exposure'
import { strings } from '../shared/strings'
import type { PlatformSaved, PlatformStore } from './platformStore'

const BUTLER_DEFAULTS_VERSION = 1

/** 装了插件，平台管家就是发布 bot（委派的结论回到它的聊天）和接收 bot（同事不点名时委派落在它身上）。
 * 每个版本只接管一次：管家进清单并标为接收，发布也换成它；之后用户把谁设成发布或接收都是他自己的事，不再动。
 * 缺省规则再变就升上面的版本号，各安装开机时再接一次。已经是这个版本的、没有管家的，返回 null。 */
export function butlerDefaults(state: PlatformSaved, butlerBio: string): PlatformSaved | null {
  const butlerId = state.butlerBotId
  if (!butlerId || state.butlerDefaultsVersion >= BUTLER_DEFAULTS_VERSION) return null
  const butlerCard: ExposureItem = { localBotId: butlerId, bio: butlerBio, isDefaultReceiving: true }
  const hasButler = state.exposure.some((item) => item.localBotId === butlerId)
  const exposure: ExposureItem[] = hasButler
    ? state.exposure.map((item) => ({ ...item, isDefaultReceiving: item.localBotId === butlerId }))
    : [...state.exposure.map((item) => ({ ...item, isDefaultReceiving: false })), butlerCard]
  return {
    ...state,
    publishingBotId: butlerId,
    exposure,
    receivingBotId: butlerId,
    butlerDefaultsVersion: BUTLER_DEFAULTS_VERSION,
  }
}

/** 装完插件和每次开机各套一次；开机那次要在平台连上之前，连上后的名片对账才会把管家的新名片推上去。 */
export function adoptButlerDefaults(store: Pick<PlatformStore, 'view' | 'write'>) {
  const state = store.view()
  if (!state) return
  const next = butlerDefaults(state, strings().platform.settings.butlerBio)
  if (next) store.write(next)
}
