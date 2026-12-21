import type { BotModels, Entry } from '../../shared/bridge'
import { BotModelTarget } from '../../shared/modelServices'
import { strings } from '../../shared/strings'
import { ModelLogo } from '../settings/ModelLogo'
import { Icon } from '../ui/Icon'
import { PanelCard, PanelSectionTitle } from './PanelCard'

interface Props {
  models: BotModels
  entries: Entry[]
}

export function PanelModels({ models, entries }: Props) {
  const words = strings().bot.models
  const main = models.main ?? words.notSet

  function row(target: BotModelTarget) {
    const choice = models[target]
    const label = words[target]
    const model = choice?.model ?? main
    const warning = modelWarning(models, target, entries)
    const note = target === 'chat' ? words.askedInChat : words.tasksAskedInChat
    const defaultNote = target === 'chat' ? words.followsMain : words.tasksFollowMain
    return (
      <li key={target} className="flex items-center gap-3 p-3 leading-[1.35]">
        <ModelLogo model={model} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-md text-ink">
            {label} · <span className="font-mono">{model}</span>
          </span>
          <small className="truncate text-sm text-muted">
            {warning ?? (choice?.isManual ? words.manual : choice ? note : defaultNote)}
          </small>
        </span>
      </li>
    )
  }

  return (
    <>
      <PanelSectionTitle>{words.title}</PanelSectionTitle>
      <PanelCard>
        <ul aria-label={words.title} className="divide-y divide-line">
          {BotModelTarget.options.map(row)}
        </ul>
        <p className="border-t border-line px-3 py-2.5 text-xs text-muted">{words.switchHint}</p>
      </PanelCard>
    </>
  )
}

export function modelWarning(models: BotModels, target: BotModelTarget, entries: Entry[]) {
  const choice = models[target]
  if (!choice) return
  const words = strings().bot.models
  if (choice.isGone) return words.accountGone(models.main)
  if (target !== 'chat') return
  const last = entries.findLast((entry) => entry.kind === 'bot')
  if (last?.kind === 'bot' && last.fallbackFrom === choice.model)
    return words.fellBack(last.model ?? models.main ?? words.notSet)
}

/** The model a task, routine or flow is set to, where its row says what it runs on: no tag means the 后台任务 row's. */
export function ModelTag({ model }: { model: string }) {
  return (
    <span className="mt-1 flex max-w-full items-center gap-1 self-start rounded-sm bg-bubble py-0.5 pr-1.5 pl-1 text-xs text-soft">
      <Icon name="cube" size={13} />
      <span className="truncate font-mono">{model}</span>
    </span>
  )
}
