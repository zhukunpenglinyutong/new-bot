import { createContext, useContext } from 'react'
import type { Bot } from '../../shared/bot'
import type { Thread } from '../harnessState'

export interface AbilitiesContextValue {
  bot: Bot
  bots: Bot[]
  thread: Thread
  isOkrOn: boolean
  accent?: string
  onFill: (text: string) => void
  onPlanDuty: (text: string) => void
  onAnswerDuty?: (offer: string, isAccepted: boolean, isReviewOn: boolean) => Promise<void>
}

export const AbilitiesContext = createContext<AbilitiesContextValue | null>(null)

export function useAbilities(): AbilitiesContextValue {
  const value = useContext(AbilitiesContext)
  if (!value) throw new Error('useAbilities needs an <AbilitiesContext> above it')
  return value
}
