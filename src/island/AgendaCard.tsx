import type { ReactNode } from 'react'
import type { Bot } from '../../shared/bot'
import type { TaskView } from '../../shared/bridge'
import type { Decision } from '../../shared/decisions'
import { strings } from '../../shared/strings'
import type { TaskProcess } from '../../shared/taskProcess'
import type { Trust } from '../../shared/trust'
import { ASK_KINDS, askTitle } from '../askLabels'
import { TaskMark } from '../task/TaskMark'
import { TICK_MS } from '../task/TaskRow'
import { durationLabel, isGoing, taskPhase, tookOf } from '../taskPhase'
import { useNow } from '../ui/useNow'
import { AskDot } from './AskCard'
import { BotMark } from './IslandRows'
import { LevelBadge } from './LevelBadge'

interface Props {
  bot: Bot
  trust: Trust
  bots: Bot[] // whose duty or skills a card is about
  asks: Decision[] // waiting on the user, oldest first
  tasks: TaskView[] // the unfinished ones
  processOf: (taskId: string) => TaskProcess | undefined
  onAsk: (seq: number) => void // that ask, opened on the island
  onTask: (taskId: string) => void // its live view
}

/** The island opened on what the bot has on hand: the bot on top, what waits on the user, then its tasks; a row opens its thing. */
export function AgendaCard({ bot, trust, bots, asks, tasks, processOf, onAsk, onTask }: Props) {
  const words = strings().island.agenda
  const now = useNow(TICK_MS)
  return (
    <div className="w-[400px] max-w-[calc(100vw-24px)] p-2">
      <div className="flex h-[34px] items-center gap-2 pr-2.5 pl-0.5 text-md whitespace-nowrap">
        <BotMark bot={bot} trust={trust} />
        <span className="min-w-0 truncate">{bot.name}</span>
        <LevelBadge level={trust.level} />
        <span className="ml-auto shrink-0 text-sm text-white/60">{words.count(asks.length + tasks.length)}</span>
      </div>
      {asks.map((decision) => (
        <Row key={decision.seq} onClick={() => onAsk(decision.seq)}>
          <AskDot icon={ASK_KINDS[decision.ask.kind].icon} />
          <span className="min-w-0 flex-1 truncate">{askTitle(decision.ask, bots, bot.id)}</span>
          <span className="shrink-0 rounded-full bg-accent px-2 text-xs leading-5 font-semibold">{words.decide}</span>
        </Row>
      ))}
      {tasks.map((task) => {
        const phase = taskPhase(task, processOf(task.id), now)
        return (
          <Row key={task.id} onClick={() => onTask(task.id)}>
            <TaskMark bot={bot} task={task} size={18} />
            <span data-phase={phase} className="min-w-0 flex-1 truncate data-[phase=stalled]:text-warning">
              {task.title}
            </span>
            {isGoing(phase) ? (
              <time className="shrink-0 text-sm text-white/60 tabular-nums">{durationLabel(tookOf(task, now))}</time>
            ) : (
              <span className="shrink-0 rounded-full bg-white/12 px-2 text-xs leading-5 font-semibold">
                {strings().common.taskStatus.waiting}
              </span>
            )}
          </Row>
        )
      })}
    </div>
  )
}

function Row({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-2.5 rounded-2xl px-2.5 py-2 text-left text-md whitespace-nowrap"
    >
      {children}
    </button>
  )
}
