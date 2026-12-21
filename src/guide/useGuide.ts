import { useState } from 'react'
import { type Bot, MAIN_BOT_ID } from '../../shared/bot'
import { strings } from '../../shared/strings'
import type { PanelTab } from '../bot/BotPanel'
import { celebrate, celebrateAll } from '../ui/confetti'
import { usePersistentState } from '../ui/usePersistentState'
import type { MainPage } from './GuideTabs'
import { GUIDE_TASKS, Guide, type GuideTask, nextTask, taskBotOf, withDone, withSeenTab } from './guideState'

/** What the island-style card above the chat shows: one task just done, or all of them. */
export type Reward =
  | { kind: 'cheer'; id: number; task: GuideTask; count: number }
  | { kind: 'finale'; id: number; tookMs: number }

interface Options {
  bots: Bot[]
  isPaused: boolean
  isViewingUsage: boolean
  openBot: (botId: string) => void
  fill: (botId: string, text: string) => void
  openRepository: () => Promise<void>
}

/** 新手指引: what is done (kept across launches), the main bot's page, the task being shown how, and the reward on screen. */
export function useGuide({ bots, isPaused, isViewingUsage, openBot, fill, openRepository }: Options) {
  const [guide, setGuide] = usePersistentState('guide', Guide)
  const [page, setPage] = useState<MainPage>('chat')
  const [active, setActive] = useState<GuideTask | null>(null)
  const [opened, setOpened] = useState<GuideTask | null | undefined>(undefined)
  const [reward, setReward] = useState<Reward | null>(null)
  const [pendingReward, setPendingReward] = useState<GuideTask | null>(null)
  const [isOpeningRepository, setOpeningRepository] = useState(false)
  const isOn = !guide.isGraduated
  const shownOpened = opened === undefined ? (nextTask(guide) ?? null) : opened
  const taskBotId = taskBotOf(guide, bots)

  const showReward = (task: GuideTask, next: Guide) => {
    const at = Date.now()
    if (next.done.length < GUIDE_TASKS.length) {
      setReward({ kind: 'cheer', id: at, task, count: next.done.length })
      return celebrate(next.done.length)
    }
    setReward({ kind: 'finale', id: at, tookMs: at - guide.startedAt })
    celebrateAll()
  }

  const advance = (next: Guide) => {
    if (isPaused || !isOn) return
    setGuide(next)
    const task = next.done.find((each) => !guide.done.includes(each))
    if (!task) return
    setActive((current) => (current && next.done.includes(current) ? null : current))
    setOpened(undefined)
    if (task === 'usage' || pendingReward) return setPendingReward(task)
    showReward(task, next)
  }

  if (isViewingUsage && !guide.done.includes('usage')) advance(withDone(guide, 'usage'))

  return {
    guide,
    isOn,
    page: isOn ? page : 'chat',
    active: isOn ? active : null,
    opened: shownOpened,
    reward,
    complete: (task: GuideTask) => advance(withDone(guide, task)),
    finishUsageVisit() {
      if (!pendingReward) return
      setPendingReward(null)
      showReward(pendingReward, guide)
    },
    isOpeningRepository,
    async openRepository() {
      setOpeningRepository(true)
      try {
        await openRepository()
        setGuide((current) => ({ ...current, hasOpenedRepository: true }))
      } finally {
        setOpeningRepository(false)
      }
    },
    seeTab: (tab: PanelTab) => advance(withSeenTab(guide, tab)),
    changePage(next: MainPage) {
      setPage(next)
      if (next === 'guide') setActive(null)
    },
    toggle: (task: GuideTask) => setOpened(shownOpened === task ? null : task),
    taskBotId,
    start(task: GuideTask) {
      const words = strings().guide
      setActive(task)
      setReward(null)
      setPage('chat')
      switch (task) {
        case 'hello':
          openBot(MAIN_BOT_ID)
          return fill(MAIN_BOT_ID, words.helloAsk)
        case 'island':
          return openBot(MAIN_BOT_ID)
        case 'routine':
          openBot(taskBotId)
          return fill(taskBotId, words.routineAsk)
        case 'hire':
        case 'section':
        case 'panel':
        case 'usage':
          return
        default:
          return task satisfies never
      }
    },
    dismiss: () => setReward(null),
    lookAround() {
      setReward(null)
      setPage('guide')
    },
    graduate() {
      setGuide({ ...guide, isGraduated: true })
      setReward(null)
      setActive(null)
    },
  }
}
