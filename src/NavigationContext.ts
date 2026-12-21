import { createContext, useContext } from 'react'
import type { DutyPage } from './bot/DutyDialog'
import type { SkillFilesTarget } from './skills/SkillFilesDialog'

/** Where a click deep in the chat, the island or the panel takes the user; the desktop and a device each go there their own way. */
export interface Navigation {
  openBot: (botId: string) => void
  openMessage: (botId: string, seq: number, query?: string) => void // opens the bot, scrolls to that message, and highlights matched terms
  openDuty: (botId: string, page: DutyPage) => void // in a dialog over the app
  openFlow: (botId: string, flowId: string) => void // in a dialog over the app, among the bot's other flows
  openFlows: () => void // the list of the open bot's flows, in the panel's abilities tab
  openSkill: (botId: string, name: string) => void // in a dialog over the app, among the skills the open bot can use
  openSkillFiles: (target: SkillFilesTarget) => void // a skill an install card offers
  openMiniApp: (miniAppId: string, from: Element) => void // from: what it was opened from, its window grows out of it
  openTask: (task: TaskRef | null) => void // its live view in the panel's 近况; null: the list of the open bot's tasks
}

/** A task of some bot: a chat's card may show one another bot runs. */
export interface TaskRef {
  botId: string
  taskId: string
}

export interface MessageFocus {
  seq: number
  query?: string
  nonce: number
}

export const NavigationContext = createContext<Navigation | null>(null)

export function useNavigation(): Navigation {
  const value = useContext(NavigationContext)
  if (!value) throw new Error('useNavigation needs a <NavigationContext> above it')
  return value
}
