import type { Bot } from '../../shared/bot'
import type { TaskView } from '../../shared/bridge'
import { strings } from '../../shared/strings'
import { PanelCard } from '../bot/PanelCard'
import { clockLabel } from './TaskFacts'
import { TaskRow } from './TaskRow'

interface Props {
  bot: Bot
  tasks: TaskView[] // the ones before it in its coding agent session, oldest first
  at: number // when it took the session up
}

/** Above a task's steps, the tasks it went on from in the same session: the session reads as one conversation. */
export function EarlierTasks({ bot, tasks, at }: Props) {
  const words = strings().task
  return (
    <section aria-label={words.earlier}>
      <h3 className="px-1 pb-1.5 text-xs text-muted">{words.earlier}</h3>
      <PanelCard className="p-1.5">
        <ul>
          {tasks.map((task) => (
            <li key={task.id}>
              <TaskRow bot={bot} task={task} />
            </li>
          ))}
        </ul>
      </PanelCard>
      <p className="flex items-center gap-2 py-3 text-xs text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
        {words.goOnAt(clockLabel(at))}
      </p>
    </section>
  )
}
