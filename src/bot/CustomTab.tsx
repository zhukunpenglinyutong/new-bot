import type { Bot } from '../../shared/bot'
import type { AppBridge, BotModels, Entry } from '../../shared/bridge'
import { BotModelTarget } from '../../shared/modelServices'
import { strings } from '../../shared/strings'
import { EMPTY_THREAD, type Thread } from '../harnessState'
import { Icon } from '../ui/Icon'
import { type BotModelBridge, BotModelPicker } from './BotModelPicker'
import { CustomPrompt } from './CustomPrompt'
import type { PromptDrafts } from './promptDrafts'
import { PanelCard, PanelSectionTitle } from './PanelCard'
import { modelWarning } from './PanelModels'

interface Props {
  bot: Bot
  thread: Thread
  bridge: BotModelBridge & Pick<AppBridge, 'getCustomPrompt' | 'setCustomPrompt'>
  onSuggest: (texts: string[]) => void
  promptDrafts: PromptDrafts
}

export function CustomTab({ bot, thread, bridge, onSuggest, promptDrafts }: Props) {
  const { panel, entries } = thread
  // A newly created bot joins the roster before its first panel read, not before this component mounts.
  if (panel.models === EMPTY_THREAD.panel.models) return null
  return (
    <>
      <CustomPrompt bot={bot} bridge={bridge} drafts={promptDrafts} />
      <CustomModels botId={bot.id} models={panel.models} entries={entries} bridge={bridge} onSuggest={onSuggest} />
    </>
  )
}

interface ModelsProps {
  botId: string
  models: BotModels
  entries: Entry[]
  bridge: BotModelBridge
  onSuggest: (texts: string[]) => void
}

export function CustomModels({ botId, models, entries, bridge, onSuggest }: ModelsProps) {
  const words = strings().bot.models
  return (
    <>
      <PanelSectionTitle>
        <span className="flex items-center justify-between">
          {words.title}
          <button
            type="button"
            className="-my-1 -mr-1.5 flex items-center gap-1 rounded-sm px-1.5 py-1 text-sm"
            onClick={() => onSuggest(words.examples)}
          >
            <Icon name="chat" size={15} />
            {words.changeInChat}
          </button>
        </span>
      </PanelSectionTitle>
      {!models.main && <p className="mb-2 text-sm text-soft">{words.needsMain}</p>}
      <PanelCard>
        <ul aria-label={words.title} className="divide-y divide-line">
          {BotModelTarget.options.map((target) => {
            const warning = modelWarning(models, target, entries)
            return (
              <li key={target} className="p-1.5">
                <BotModelPicker
                  bridge={bridge}
                  botId={botId}
                  target={target}
                  main={models.main ?? words.notSet}
                  choice={models[target]}
                />
                {warning && <p className="px-1.5 pb-1.5 text-xs text-soft wrap-anywhere">{warning}</p>}
              </li>
            )
          })}
        </ul>
      </PanelCard>
      <p className="mt-2 text-xs text-muted">{words.exceptions}</p>
    </>
  )
}
