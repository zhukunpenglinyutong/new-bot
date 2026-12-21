import type { Bot } from '../../shared/bot'
import { strings } from '../../shared/strings'
import { PanelTab } from '../bot/BotPanel'
import type { GuideTask } from './guideState'

/** One thing the coach mark can ring: the first element matching `selector` whose text includes `text`. */
export interface CoachTarget {
  selector: string
  text?: string
  tip: string
}

export interface CoachView {
  task: GuideTask
  botId: string
  isGuidePage: boolean
  isPanelOpen: boolean
  panelTab: PanelTab
  seenTabs: PanelTab[]
  mainBot: Bot
  taskBot: Bot
}

const PANEL_TABS = PanelTab.unwrap().options

/** Where the next click of a task goes: candidates from the furthest step to the first, the coach rings the first one on screen. */
export function coachOf(view: CoachView): CoachTarget[] {
  const words = strings().guide.coach
  const send = { selector: `button[aria-label="${strings().chat.composer.send}"]`, tip: words.send }
  switch (view.task) {
    case 'hello':
      return inChat(view, view.mainBot) ?? [send]
    case 'island':
      return inChat(view, view.mainBot) ?? [{ selector: '[data-guide="island"]', tip: words.island }]
    case 'hire':
      return [
        { selector: 'dialog button', text: strings().bot.create.create, tip: words.create },
        { selector: `button[aria-label="${strings().sidebar.list.newBot}"]`, tip: words.newBot },
      ]
    case 'section': {
      const menu = strings().sidebar.menu
      return [
        { selector: '[role="menuitem"]', text: menu.newSection, tip: words.newSection },
        { selector: '[role="menuitem"]', text: menu.moveTo, tip: words.moveTo },
        { selector: `[data-bot="${view.taskBot.id}"]`, tip: words.rightClick },
      ]
    }
    case 'routine':
      return inChat(view, view.taskBot) ?? [send]
    case 'panel':
      return panelSteps(view)
    case 'usage':
      return [
        { selector: 'dialog nav button', text: strings().settings.dialog.pages.usage, tip: words.usage },
        { selector: `button[aria-label="${strings().sidebar.rail.usage}"]`, tip: words.usage },
      ]
    default:
      return view.task satisfies never
  }
}

/** The way into `bot`'s chat, or null once it is open. */
function inChat(view: CoachView, bot: Bot): CoachTarget[] | null {
  const words = strings().guide.coach
  if (view.botId !== bot.id) return [{ selector: `[data-bot="${bot.id}"]`, tip: words.open(bot.name) }]
  if (view.isGuidePage)
    return [{ selector: '[data-guide="main-tabs"] button', text: strings().guide.tabs.chat, tip: words.chatTab }]
  return null
}

function panelSteps(view: CoachView): CoachTarget[] {
  const words = strings().guide.coach
  if (view.isGuidePage) return inChat(view, view.mainBot) ?? []
  if (!view.isPanelOpen)
    return [{ selector: `button[aria-label="${strings().chat.view.showPanel}"]`, tip: words.panel }]
  const next = PANEL_TABS.find((tab) => !view.seenTabs.includes(tab))
  if (!next) return []
  const label = strings().bot.panel.tabs[next]
  const tip = view.seenTabs.includes(view.panelTab)
    ? words.nextTab(words.tabs[view.panelTab], label)
    : words.firstTab(label)
  return [{ selector: `[role="group"][aria-label="${strings().bot.panel.content}"] button`, text: label, tip }]
}
