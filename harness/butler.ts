import type { NewBot } from '../shared/bot'
import type { HarnessEvent } from '../shared/bridge'
import { strings } from '../shared/strings'
import type { Store } from './store'

// 平台管家：装插件附带创建的预置 bot，固定 id 才找得到（secretary 同款做法）
export const BUTLER_ID = 'platform-butler'

interface Options {
  store: Store
  emit: (event: HarnessEvent) => void
  /** 行删掉之后扫尾：停掉它的回复与任务（tasks.stopDeleted 只停 bot 已经不在了的）。 */
  onRemoved: () => void
}

/** 平台管家：装插件时创建，卸载时移除；预置职责跟着版本走，开机时把没被用户定过的那份换成最新文案。 */
export function createButler(options: Options) {
  const { store, emit, onRemoved } = options
  return {
    create() {
      const purpose = strings().harness.butler.purpose
      const existing = store.get().bots[BUTLER_ID]
      if (existing) {
        // version 1 is the preset itself, in whatever wording ships now; a later version was agreed with the user and stays theirs
        if (existing.duty.version !== 1 || existing.duty.purpose === purpose) return BUTLER_ID
        store.updateBot(BUTLER_ID, { duty: { ...existing.duty, purpose } })
        emit({
          kind: 'entry',
          botId: BUTLER_ID,
          entry: store.append(BUTLER_ID, { kind: 'bot', text: strings().harness.butler.upgraded }),
        })
        return BUTLER_ID
      }
      const bot: NewBot = { id: BUTLER_ID, name: strings().harness.butler.name, shape: 'bell', color: '#4A8CFF' }
      store.addBot(bot, strings().harness.butler.purpose)
      store.updateBot(BUTLER_ID, { duty: { ...store.get().bots[BUTLER_ID].duty, version: 1 } }) // 职责是预置的，不走定职责流程
      emit({ kind: 'bot-created', bot })
      emit({
        kind: 'entry',
        botId: BUTLER_ID,
        entry: store.append(BUTLER_ID, { kind: 'bot', text: strings().harness.butler.greeting }),
      })
      return BUTLER_ID
    },
    remove() {
      if (!store.get().bots[BUTLER_ID]) return
      store.update((s) => ({ ...s, roster: s.roster.filter((id) => id !== BUTLER_ID) }))
      store.deleteBot(BUTLER_ID)
      onRemoved()
      // the sidebar syncs its bots back into the roster on every save, so it has to drop the deleted one itself
      emit({ kind: 'bot-deleted', botId: BUTLER_ID })
    },
  }
}
