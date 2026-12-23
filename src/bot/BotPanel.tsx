import { motion } from 'motion/react'
import type { ReactElement } from 'react'
import { z } from 'zod'
import type { OutfitId } from '../../shared/outfit'
import type { MiniApp } from '../../shared/miniApp'
import type { Run } from '../miniApp/miniAppRuns'
import type { TaskRef } from '../NavigationContext'
import { TaskLive } from '../task/TaskLive'
import { useTasks } from '../TasksContext'
import type { IconName } from '../ui/Icon'
import { Segmented } from '../ui/Segmented'
import { BotBadge } from './BotBadge'
import { type Ability, AbilitiesTab } from './AbilitiesTab'
import { AbilitiesContext, type AbilitiesContextValue } from './AbilitiesContext'
import { FeedTab } from './FeedTab'
import { LibraryTab } from './LibraryTab'
import type { Look } from './LookPicker'
import { PanelModels } from './PanelModels'
import { strings } from '../../shared/strings'

interface Props extends AbilitiesContextValue {
  customTab?: ReactElement
  tab: PanelTab
  task: TaskRef | null // shown live in place of the panel, while it is one of this bot's
  ability: Ability // what the Bot 核心 tab shows
  onTab: (tab: PanelTab) => void
  onAbility: (ability: Ability) => void
  miniAppRuns: Run[] // of its mini apps that have been opened: how each is doing
  onDeleteMiniApp: (miniAppId: string) => Promise<void>
  thumbUrl: (app: MiniApp) => string
  onToggleRoutine: (routineId: string, isEnabled: boolean) => void
  onOpenLibraryItem: (path: string) => void
  onRename?: (name: string) => void // absent: shown, not changed
  onPickLook?: (look: Look) => void
  onPickAvatar?: (avatar: string | undefined) => void
  onPickOutfit?: (outfit: OutfitId[]) => void
}

export const PanelTab = z
  .enum(['feed', 'abilities', 'custom', 'library'])
  .catch(({ input }) => (input === 'miniApps' ? 'library' : 'feed'))
export type PanelTab = z.infer<typeof PanelTab>

const TABS = [
  { id: 'feed', label: strings().bot.panel.tabs.feed, icon: 'pulse' },
  { id: 'abilities', label: strings().bot.panel.tabs.abilities, icon: 'skill' },
  { id: 'custom', label: strings().bot.panel.tabs.custom, icon: 'sliders' },
  { id: 'library', label: strings().bot.panel.tabs.library, icon: 'folder' },
] as const satisfies readonly { id: PanelTab; label: string; icon: IconName }[]

const DEVICE_TABS = TABS.filter((tab) => tab.id !== 'custom')

export function BotPanel({
  bot,
  bots,
  thread,
  customTab,
  tab: selectedTab,
  task,
  ability,
  isOkrOn,
  accent,
  onPlanDuty,
  onAnswerDuty,
  onTab,
  onAbility,
  onFill,
  miniAppRuns,
  onDeleteMiniApp,
  thumbUrl,
  onToggleRoutine,
  onOpenLibraryItem,
  onRename,
  onPickLook,
  onPickAvatar,
  onPickOutfit,
}: Props) {
  const { entries, panel } = thread
  const tab = selectedTab === 'custom' && !customTab ? 'feed' : selectedTab
  const content = () => {
    switch (tab) {
      case 'feed':
        return (
          <>
            {!customTab && <PanelModels models={panel.models} entries={entries} />}
            <FeedTab botId={bot.id} panel={panel} bots={bots} onToggleRoutine={onToggleRoutine} />
          </>
        )
      case 'abilities':
        return (
          <AbilitiesContext value={{ bot, bots, thread, isOkrOn, accent, onFill, onPlanDuty, onAnswerDuty }}>
            <AbilitiesTab ability={ability} onAbility={onAbility} />
          </AbilitiesContext>
        )
      case 'custom':
        return customTab
      case 'library':
        return (
          <LibraryTab
            panel={panel}
            runs={miniAppRuns}
            onDeleteMiniApp={onDeleteMiniApp}
            onOpen={onOpenLibraryItem}
            thumbUrl={thumbUrl}
            onFill={onFill}
          />
        )
      default:
        return tab satisfies never
    }
  }

  const { taskOf } = useTasks()
  const live = task?.botId === bot.id ? taskOf(bot.id, task.taskId) : undefined
  if (live)
    return (
      <aside aria-label={strings().bot.panel.details} className="h-full bg-canvas">
        <TaskLive
          key={live.id}
          botId={bot.id}
          task={live}
          tasks={panel.tasks}
          flow={panel.flows.find((flow) => flow.id === live.flowId)}
          onFill={onFill}
        />
      </aside>
    )

  return (
    <aside
      aria-label={strings().bot.panel.details}
      className="@container relative h-full overflow-x-hidden overflow-y-auto bg-canvas"
    >
      <header className="relative z-20 px-[18px] pb-7">
        <BotBadge
          bot={bot}
          entries={entries}
          panel={panel}
          onRename={onRename}
          onPickLook={onPickLook}
          onPickAvatar={onPickAvatar}
          onPickOutfit={onPickOutfit}
          onOpenTab={onTab}
        />
      </header>
      <nav className="sticky top-0 z-10 flex justify-center bg-canvas py-1 @max-[25em]:[&_button]:px-2 @max-[22em]:[&_svg]:hidden">
        <Segmented
          label={strings().bot.panel.content}
          options={customTab ? TABS : DEVICE_TABS}
          value={tab}
          onChange={onTab}
        />
      </nav>
      <motion.div
        key={tab}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.15 }}
        className="px-[18px] pb-6"
      >
        {content()}
      </motion.div>
    </aside>
  )
}
