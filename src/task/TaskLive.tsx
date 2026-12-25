import { useRef, useState } from 'react'
import type { Bot } from '../../shared/bot'
import { isUnfinished, type TaskView } from '../../shared/bridge'
import type { Flow } from '../../shared/flow'
import { strings } from '../../shared/strings'
import { FlowLink } from '../bot/FlowLink'
import { useNavigation } from '../NavigationContext'
import { amendmentStatus, runnerOf, STALL_AFTER_MS, silenceOf, taskPhase } from '../taskPhase'
import { useTasks } from '../TasksContext'
import { BackButton } from '../ui/BackButton'
import { Segmented } from '../ui/Segmented'
import { useNow } from '../ui/useNow'
import { useStickToBottom } from '../ui/useStickToBottom'
import { earlierInSession } from './earlierInSession'
import { EarlierTasks } from './EarlierTasks'
import { PhaseDot } from './PhaseDot'
import { TaskFacts } from './TaskFacts'
import { TaskFooter } from './TaskFooter'
import { TaskMark } from './TaskMark'
import { TICK_MS } from './TaskRow'
import { TaskSteps } from './TaskSteps'
import { TaskTerminal } from './TaskTerminal'

type View = 'steps' | 'terminal'

interface Props {
  bot: Bot
  task: TaskView
  tasks: TaskView[] // the bot's, to hop between the ones it is running
  flow: Flow | undefined // the one it follows
  onFill: (text: string) => void // puts a message in the chat box for the user to finish and send
}

// once it chose to wait, it is called stuck again only after that much more silence, or at once after new output
interface Snooze {
  heardAt: number | undefined
  stallAfterMs: number
}

/** One task as it happens: who works on it, whether it is alive, what it did step by step, and a way to stop it. */
export function TaskLive({ bot, task, tasks, flow, onFill }: Props) {
  const botId = bot.id
  const now = useNow(TICK_MS)
  const { processOf, mainModel, runningLimit, stop } = useTasks()
  const [snooze, setSnooze] = useState<Snooze | null>(null)
  const [view, setView] = useState<View>('steps')
  const [isConfirming, setIsConfirming] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  useStickToBottom(scrollRef, `${task.id}-${view}`)
  const process = processOf(botId, task.id)
  const stallAfterMs = snooze && snooze.heardAt === task.heardAt ? snooze.stallAfterMs : STALL_AFTER_MS
  const phase = taskPhase(task, process, now, stallAfterMs)
  const runner = runnerOf(task, mainModel)
  const earlier = earlierInSession(tasks, task)
  const words = strings().task
  return (
    <section aria-label={task.title} className="flex h-full flex-col">
      <header className="flex items-center gap-2 px-4 pt-3">
        <TaskNav bot={bot} task={task} tasks={tasks} now={now} />
      </header>
      <div className="px-4 pt-3 pb-1">
        <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
          <TaskMark bot={bot} task={task} size={16} />
          <span className="truncate">{[runner.name, runner.model, task.agent?.dir].filter(Boolean).join(' · ')}</span>
        </p>
        <h2 className="mt-1.5 text-lg font-semibold text-ink">{task.title}</h2>
        <FlowLink botId={botId} flow={flow} />
        <TaskFacts
          task={task}
          process={process}
          phase={phase}
          now={now}
          runningLimit={runningLimit}
          onWait={() => setSnooze({ heardAt: task.heardAt, stallAfterMs: silenceOf(task, now) + STALL_AFTER_MS })}
          onStop={() => setIsConfirming(true)}
        />
      </div>
      <div className="flex items-center gap-2 px-4 pt-3 pb-2">
        {task.agent ? (
          <Segmented
            label={words.views.label}
            options={[
              { id: 'steps', label: words.views.steps },
              { id: 'terminal', label: words.views.terminal },
            ]}
            value={view}
            onChange={setView}
          />
        ) : (
          <h3 className="text-sm font-semibold text-soft">{words.process}</h3>
        )}
        {view === 'terminal' && <small className="ml-auto text-xs text-muted">{words.readOnly}</small>}
      </div>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <div>
          {task.agent && view === 'terminal' ? (
            <TaskTerminal
              task={task}
              agent={task.agent}
              process={process}
              phase={phase}
              now={now}
              earlier={earlier.map((other) => ({ task: other, process: processOf(botId, other.id) }))}
            />
          ) : (
            <>
              {earlier.length > 0 && <EarlierTasks bot={bot} tasks={earlier} at={task.startedAt ?? task.createdAt} />}
              <TaskSteps
                task={task}
                process={process}
                phase={phase}
                now={now}
                model={task.model ?? mainModel}
                runningLimit={runningLimit}
              />
            </>
          )}
        </div>
      </div>
      {task.amendments?.length ? (
        <div aria-live="polite" className="max-h-32 shrink-0 overflow-y-auto border-t border-line px-4 py-2">
          {task.amendments.toReversed().map(({ text, isDelivered }, index, list) => (
            <div key={list.length - index} className="flex items-baseline gap-2 py-1">
              <span className="shrink-0 text-xs text-muted">{amendmentStatus(task, isDelivered)}</span>
              <p className="min-w-0 text-sm whitespace-pre-wrap text-ink wrap-anywhere">{text}</p>
            </div>
          ))}
        </div>
      ) : null}
      <TaskFooter
        botId={botId}
        task={task}
        phase={phase}
        name={runner.name}
        isConfirming={isConfirming && (phase === 'waiting' || phase === 'running' || phase === 'stalled')}
        onConfirming={setIsConfirming}
        onStop={() => {
          stop(botId, task.id)
          setIsConfirming(false)
        }}
        onFill={onFill}
      />
    </section>
  )
}

interface NavProps {
  bot: Bot
  task: TaskView
  tasks: TaskView[]
  now: number
}

// back to the bot's activity, and the other tasks it is running; the open one stays even once it is over
function TaskNav({ bot, task, tasks, now }: NavProps) {
  const botId = bot.id
  const { openTask } = useNavigation()
  const { processOf } = useTasks()
  const going = tasks.filter((other) => isUnfinished(other) || other.id === task.id)
  return (
    <>
      <BackButton onClick={() => openTask(null)}>{strings().task.back}</BackButton>
      {going.length > 1 && (
        <nav aria-label={strings().task.others} className="ml-auto flex gap-1">
          {going.map((other) => (
            <button
              key={other.id}
              type="button"
              aria-label={other.title}
              aria-current={other.id === task.id}
              onClick={() => openTask({ botId, taskId: other.id })}
              className="relative rounded-md p-1 aria-current:bg-hover"
            >
              <TaskMark bot={bot} task={other} size={20} />
              <span className="absolute right-0.5 bottom-0.5 grid size-2.5 place-items-center rounded-full bg-canvas">
                <PhaseDot phase={taskPhase(other, processOf(botId, other.id), now)} />
              </span>
            </button>
          ))}
        </nav>
      )}
    </>
  )
}
