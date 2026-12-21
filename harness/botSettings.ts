import type { BotModels, HarnessEvent } from '../shared/bridge'
import { CUSTOM_PROMPT_MAX_CHARS } from '../shared/limits'
import type { BotModelTarget, ModelChoice } from '../shared/modelServices'
import { strings } from '../shared/strings'
import { checkModel } from './modelTools'
import { type ModelChoices, type ModelObject, modelIdOf } from './runModel'
import type { Store } from './store'
import type { BotBrain } from './types'

interface Options {
  store: Store
  getModel: () => ModelObject | null
  models: ModelChoices
  emit: (event: HarnessEvent) => void
  onChange: (botId: string) => void
}

/** The panel can edit both settings. Chat tools get only the model switch. */
export function createBotSettings({ store, getModel, models, emit, onChange }: Options) {
  const pending = new Map<string, Promise<unknown>>()

  function activeBot(botId: string) {
    const { roster, bots } = store.get()
    if (!roster.includes(botId) || !bots[botId]) throw new Error(strings().harness.unknownBot(botId))
    return bots[botId]
  }

  function botModels(botId: string): BotModels {
    const main = getModel()
    const bot = store.get().bots[botId]
    const shown = (choice: BotBrain['model']) =>
      choice ? { ...choice, isGone: models.modelOf(choice) === null } : null
    return { main: main && modelIdOf(main), chat: shown(bot?.model), tasks: shown(bot?.taskModel) }
  }

  function showModels(botId: string) {
    emit({ kind: 'models', botId, models: botModels(botId) })
  }

  async function switchModel(botId: string, target: BotModelTarget, model: BotBrain['model']) {
    activeBot(botId)
    const key = `${target}:${botId}`
    if (model) {
      const check = checkModel(models, model).catch((error: unknown) => ({ error }))
      pending.set(key, check)
      const failure = await check
      if (pending.get(key) !== check) throw new Error(strings().harness.modelList.superseded)
      pending.delete(key)
      if (failure) throw failure.error
      activeBot(botId) // the bot could have left while the account listed its models
    } else pending.delete(key)
    store.updateBot(botId, target === 'chat' ? { model } : { taskModel: model })
    showModels(botId)
    onChange(botId)
  }

  return {
    botModels,
    switchModel,
    modelsChanged() {
      for (const botId of store.get().roster) showModels(botId)
    },
    setBotModel(botId: string, target: BotModelTarget, choice: ModelChoice | null) {
      return switchModel(botId, target, choice ? { ...choice, isManual: true } : undefined)
    },
    getCustomPrompt(botId: string) {
      return activeBot(botId).customPrompt ?? ''
    },
    setCustomPrompt(botId: string, text: string) {
      activeBot(botId)
      if (text.length > CUSTOM_PROMPT_MAX_CHARS)
        throw new Error(strings().harness.customPromptTooLong(CUSTOM_PROMPT_MAX_CHARS))
      store.updateBot(botId, { customPrompt: text.trim() ? text : undefined })
      onChange(botId)
    },
  }
}
