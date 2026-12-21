import type { AppBridge, Entry, HarnessEvent, PanelData } from '../../shared/bridge'
import { EMPTY_PANEL } from './demoData'
import { demoContext } from './demoDebug'

export function demoCustomization(
  panels: Map<string, PanelData>,
  transcripts: Map<string, Entry[]>,
  emit: (event: HarnessEvent) => void,
) {
  const prompts = new Map<string, string>()
  const contextOf = (botId: string) =>
    demoContext(transcripts.get(botId) ?? [], prompts.get(botId) ?? '', panels.get(botId)?.models.chat?.model)
  const refresh = (botId: string) => emit({ kind: 'context', botId, context: contextOf(botId) })

  const customization: Pick<AppBridge, 'getCustomPrompt' | 'setCustomPrompt' | 'setBotModel'> = {
    getCustomPrompt: async (botId) => prompts.get(botId) ?? '',
    async setCustomPrompt(botId, text) {
      prompts.set(botId, text.trim() ? text : '')
      refresh(botId)
    },
    async setBotModel(botId, target, choice) {
      const panel = panels.get(botId) ?? EMPTY_PANEL
      const models = { ...panel.models, [target]: choice && { ...choice, isManual: true, isGone: false } }
      panels.set(botId, { ...panel, models })
      emit({ kind: 'models', botId, models })
      refresh(botId)
    },
  }
  return { customization, contextOf, deletePrompt: (botId: string) => prompts.delete(botId) }
}
