import type { Bot } from '../../shared/bot'
import type { TaskStatus, TaskView } from '../../shared/bridge'
import { strings } from '../../shared/strings'
import { useNavigation } from '../NavigationContext'
import { runnerOf } from '../taskPhase'
import { useTasks } from '../TasksContext'
import { Icon, type IconName } from '../ui/Icon'
import { TaskMark } from './TaskMark'

interface Props {
  bot: Bot // the bot that ran it
  task: TaskView
  origin: string // a routine's, or whose request; '' for none
  time: string // when it ended
}

const END_ICON: Record<TaskStatus, IconName> = {
  waiting: 'clock',
  running: 'clock',
  done: 'check',
  failed: 'close',
  stopped: 'stop',
  interrupted: 'stop',
}

/** A task that is over: how it ended, who did it on what model, and when; opens what it did. */
export function TaskHistoryRow({ bot, task, origin, time }: Props) {
  const { mainModel } = useTasks()
  const { openTask } = useNavigation()
  const runner = runnerOf(task, mainModel)
  const by = [runner.name, runner.model].filter(Boolean).join(' · ')
  return (
    <button
      type="button"
      aria-label={strings().task.open(task.title)}
      onClick={() => openTask({ botId: bot.id, taskId: task.id })}
      className="flex w-full items-center gap-3 rounded-lg p-2.5 text-left leading-[1.35]"
    >
      <TaskMark bot={bot} task={task} size={28}>
        <span
          role="img"
          aria-label={strings().common.taskStatus[task.status]}
          data-status={task.status}
          className="absolute -right-1 -bottom-1 grid size-3.5 place-items-center rounded-full bg-muted text-white ring-2 ring-surface data-[status=done]:bg-working data-[status=failed]:bg-danger"
        >
          <Icon name={END_ICON[task.status]} size={9} />
        </span>
      </TaskMark>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-md text-ink">{task.title}</span>
        <small className="truncate text-xs text-muted">{[origin, by].filter(Boolean).join(' · ')}</small>
      </span>
      <time className="shrink-0 text-sm text-muted tabular-nums">{time}</time>
      <span className="shrink-0 text-muted">
        <Icon name="chevron" size={16} />
      </span>
    </button>
  )
}
