import type { Bot } from '../../shared/bot'
import type { TaskView } from '../../shared/bridge'
import type { Decision } from '../../shared/decisions'
import { strings } from '../../shared/strings'
import type { TaskProcess } from '../../shared/taskProcess'
import { ASK_KINDS, askTitle } from '../askLabels'
import { TaskMark } from '../task/TaskMark'
import { TICK_MS } from '../task/TaskRow'
import { durationLabel, isGoing, nowText, type TaskPhase, taskPhase, tookOf } from '../taskPhase'
import { useNow } from '../ui/useNow'
import { AskDot } from './AskCard'

interface Props {
  asks: Decision[] // waiting on the user, oldest first
  tasks: TaskView[] // the unfinished ones
  bots: Bot[] // whose duty or skills a card is about
  chatBotId: string
  processOf: (taskId: string) => TaskProcess | undefined
  onOpen: () => void // its one thing, or the list of them all
}

/**
 * After the bot on the resting island: what it has on hand, in one line. What waits on the user takes the words, and
 * the tasks beside it fold to a turning mark; without an ask, the tasks take them. One button: the one thing, or the
 * list of several.
 */
export function AgendaTail({ asks, tasks, bots, chatBotId, processOf, onOpen }: Props) {
  const [first] = asks
  const bot = bots.find((candidate) => candidate.id === chatBotId)
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex h-[30px] items-center gap-2 pr-3.5 text-md whitespace-nowrap"
    >
      <span className="h-3.5 w-px bg-white/20" />
      {first ? (
        <>
          <AskDot icon={asks.length === 1 ? ASK_KINDS[first.ask.kind].icon : 'help'} />
          <span className="max-w-[220px] truncate">
            {asks.length === 1 ? askTitle(first.ask, bots, chatBotId) : strings().island.asks.waiting(asks.length)}
          </span>
          {tasks.length > 0 && (
            <>
              <span className="h-3.5 w-px bg-white/20" />
              <FoldedTasks bot={bot} tasks={tasks} processOf={processOf} />
            </>
          )}
        </>
      ) : (
        <TasksLine bot={bot} tasks={tasks} processOf={processOf} />
      )}
    </button>
  )
}

type TasksProps = Pick<Props, 'tasks' | 'processOf'> & { bot: Bot | undefined }

/** The tasks alone: the one it runs, its title (or that it waits or is silent) and for how long; or how many of each. */
function TasksLine({ bot, tasks, processOf }: TasksProps) {
  const now = useNow(TICK_MS)
  const phases = tasks.map((task) => ({ task, phase: taskPhase(task, processOf(task.id), now) }))
  const [only] = phases
  if (only && phases.length === 1)
    return (
      <>
        <TaskMark bot={bot} task={only.task} size={18} />
        <span
          data-phase={only.phase}
          className="max-w-[220px] truncate text-sm text-white/60 data-[phase=stalled]:text-warning"
        >
          {only.phase === 'running' ? only.task.title : nowText(only.task, processOf(only.task.id), only.phase, now)}
        </span>
        {isGoing(only.phase) && (
          <time className="text-sm text-white/60 tabular-nums">{durationLabel(tookOf(only.task, now))}</time>
        )}
      </>
    )
  return (
    <>
      <span className="flex -space-x-1.5">
        {tasks.slice(0, 3).map((task) => (
          <span key={task.id} className="rounded-sm ring-2 ring-black">
            <TaskMark bot={bot} task={task} size={18} />
          </span>
        ))}
      </span>
      <span className="text-sm text-white/60">{countsLabel(phases.map(({ phase }) => phase))}</span>
    </>
  )
}

/**
 * The tasks beside an ask, folded: the first one's mark in a ring that turns while they run (orange once one is silent,
 * dashed while they all wait), then its time, or how many there are.
 */
function FoldedTasks({ bot, tasks, processOf }: TasksProps) {
  const now = useNow(TICK_MS)
  const phases = tasks.map((task) => taskPhase(task, processOf(task.id), now))
  const [first] = tasks
  const [firstPhase] = phases
  if (!first || !firstPhase) return null
  return (
    <>
      <span className="relative grid size-[26px] shrink-0 place-items-center">
        <span
          data-phase={ringOf(phases)}
          className="absolute inset-0 rounded-full border-2 border-working border-t-transparent motion-safe:animate-spin data-[phase=stalled]:animate-none data-[phase=stalled]:border-warning data-[phase=waiting]:animate-none data-[phase=waiting]:border-dashed data-[phase=waiting]:border-white/40"
        />
        <TaskMark bot={bot} task={first} size={14} />
        <span className="sr-only">{countsLabel(phases)}</span>
        {tasks.length > 1 && (
          <span
            aria-hidden="true"
            className="absolute -top-1 -right-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-white px-1 text-xs leading-none font-bold text-black tabular-nums ring-2 ring-black"
          >
            {tasks.length}
          </span>
        )}
      </span>
      {tasks.length === 1 && isGoing(firstPhase) && (
        <time className="text-sm text-white/60 tabular-nums">{durationLabel(tookOf(first, now))}</time>
      )}
    </>
  )
}

function ringOf(phases: TaskPhase[]): TaskPhase {
  if (phases.includes('stalled')) return 'stalled'
  if (phases.includes('running')) return 'running'
  return phases.includes('stopping') ? 'stopping' : 'waiting'
}

// "2 个在跑 · 1 个排队 · 1 个没动静"
function countsLabel(phases: TaskPhase[]): string {
  const words = strings().island.notices
  const going = phases.filter(isGoing).length
  const waiting = phases.filter((phase) => phase === 'waiting').length
  const stopping = phases.filter((phase) => phase === 'stopping').length
  const stalled = phases.filter((phase) => phase === 'stalled').length
  return [
    going > 0 && words.tasksGoing(going),
    waiting > 0 && words.tasksWaiting(waiting),
    stopping > 0 && words.tasksStopping(stopping),
    stalled > 0 && words.tasksStalled(stalled),
  ]
    .filter(Boolean)
    .join(' · ')
}
