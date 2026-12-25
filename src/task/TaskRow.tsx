import type { Bot } from '../../shared/bot'
import { isUnfinished, type TaskView } from '../../shared/bridge'
import { strings } from '../../shared/strings'
import { useNavigation } from '../NavigationContext'
import { durationLabel, isGoing, nowText, taskPhase, tookOf } from '../taskPhase'
import { useTasks } from '../TasksContext'
import { useNow } from '../ui/useNow'
import { PhaseDot } from './PhaseDot'
import { TaskMark } from './TaskMark'

export const TICK_MS = 1000 // a running task's clock and silence count in seconds

interface Props {
  bot: Bot // the bot that runs it
  task: TaskView
}

/** A task in a list or a chat: who works on it, its title, what it does now and for how long; opens its live view. */
export function TaskRow({ bot, task }: Props) {
  if (isUnfinished(task)) return <TickingRow bot={bot} task={task} />
  return <Row bot={bot} task={task} now={task.endedAt ?? task.createdAt} />
}

function TickingRow(props: Props) {
  return <Row {...props} now={useNow(TICK_MS)} />
}

function Row({ bot, task, now }: Props & { now: number }) {
  const { processOf } = useTasks()
  const { openTask } = useNavigation()
  const process = processOf(bot.id, task.id)
  const phase = taskPhase(task, process, now)
  return (
    <button
      type="button"
      aria-label={strings().task.open(task.title)}
      onClick={() => openTask({ botId: bot.id, taskId: task.id })}
      className="flex w-full items-center gap-3 rounded-lg p-2.5 text-left leading-[1.35]"
    >
      <TaskMark bot={bot} task={task} size={28} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-md text-ink">{task.title}</span>
        <span className="flex items-center gap-1.5 text-sm text-muted">
          <PhaseDot phase={phase} />
          <span
            data-phase={phase}
            className="truncate data-[phase=failed]:text-danger data-[phase=stalled]:text-warning"
          >
            {nowText(task, process, phase, now)}
          </span>
        </span>
      </span>
      {isGoing(phase) && (
        <time className="shrink-0 text-sm text-muted tabular-nums">{durationLabel(tookOf(task, now))}</time>
      )}
    </button>
  )
}
