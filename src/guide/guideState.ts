import { z } from 'zod'
import { type Bot, botCreatedAt, MAIN_BOT_ID } from '../../shared/bot'
import { strings } from '../../shared/strings'
import { PanelTab } from '../bot/BotPanel'

export const GUIDE_TASKS = ['hello', 'island', 'hire', 'section', 'routine', 'panel', 'usage'] as const
export type GuideTask = (typeof GUIDE_TASKS)[number]

export const TASK_SECONDS: Record<GuideTask, number> = {
  hello: 10,
  island: 10,
  hire: 30,
  section: 20,
  routine: 30,
  panel: 20,
  usage: 10,
}

const PANEL_TABS = PanelTab.unwrap().options

const Fields = z.object({
  startedAt: z.number().catch(() => Date.now()),
  done: z
    .array(z.enum([...GUIDE_TASKS, 'theme']))
    .transform((tasks) => [...new Set(tasks.map((task) => (task === 'theme' ? 'usage' : task)))])
    .catch([]),
  seenTabs: z
    .array(z.enum([...PANEL_TABS, 'miniApps']))
    .transform((tabs) => tabs.filter((tab) => tab !== 'miniApps'))
    .catch([]),
  isGraduated: z.boolean().catch(false),
  hasOpenedRepository: z.boolean().catch(false),
})

/** How far the user got through 新手指引, kept across launches. Each field falls back on its own. */
export const Guide = Fields.catch(() => Fields.parse({}))
export type Guide = z.infer<typeof Guide>

export const withDone = (guide: Guide, task: GuideTask): Guide =>
  guide.done.includes(task) ? guide : { ...guide, done: [...guide.done, task] }

export function withSeenTab(guide: Guide, tab: PanelTab): Guide {
  const seenTabs = guide.seenTabs.includes(tab) ? guide.seenTabs : [...guide.seenTabs, tab]
  const seen = { ...guide, seenTabs }
  return PANEL_TABS.every((each) => seenTabs.includes(each)) ? withDone(seen, 'panel') : seen
}

export const nextTask = (guide: Guide) => GUIDE_TASKS.find((task) => !guide.done.includes(task))

export const minutesLeft = (guide: Guide) =>
  Math.ceil(
    GUIDE_TASKS.filter((task) => !guide.done.includes(task)).reduce((sum, task) => sum + TASK_SECONDS[task], 0) / 60,
  )

/** The bot the later tasks use: the newest one made since the guide started, else the secretary, else the main bot. */
export function taskBotOf(guide: Guide, bots: Bot[]): string {
  const made = bots
    .map((bot) => ({ id: bot.id, at: botCreatedAt(bot.id) ?? 0 }))
    .filter(({ at }) => at >= guide.startedAt)
    .sort((one, other) => other.at - one.at)
  return made[0]?.id ?? bots.find((bot) => bot.id === 'secretary')?.id ?? MAIN_BOT_ID
}

export function tookLabel(ms: number): string {
  const words = strings().guide.took
  const seconds = Math.round(ms / 1000)
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  if (seconds < 60) return words.seconds(seconds)
  if (minutes < 60) return words.minutes(minutes, seconds % 60)
  if (hours < 24) return words.hours(hours, minutes % 60)
  return words.days(Math.floor(hours / 24))
}
