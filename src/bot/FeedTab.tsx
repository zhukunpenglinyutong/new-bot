import type { Bot } from '../../shared/bot'
import { isUnfinished, type PanelData, type RoutineView, type TaskView } from '../../shared/bridge'
import type { Flow } from '../../shared/flow'
import { locale } from '../../shared/language'
import { strings } from '../../shared/strings'
import { calendarDay, TIMEZONE } from '../../shared/timezone'
import { ELAPSED_REFRESH_MS } from '../elapsedLabel'
import { TaskHistoryRow } from '../task/TaskHistoryRow'
import { TaskRow } from '../task/TaskRow'
import { Icon } from '../ui/Icon'
import { Switch } from '../ui/Switch'
import { useNow } from '../ui/useNow'
import { FlowLink } from './FlowLink'
import { PanelCard, PanelEmpty, PanelSectionTitle } from './PanelCard'
import { ModelTag } from './PanelModels'

interface FeedTabProps {
  botId: string
  panel: PanelData
  bots: Bot[]
  onToggleRoutine: (routineId: string, isEnabled: boolean) => void
}

export function FeedTab({ botId, panel, bots, onToggleRoutine }: FeedTabProps) {
  const unfinished = panel.tasks.filter(isUnfinished)
  const ended = panel.tasks.filter((task) => !isUnfinished(task))
  return (
    <>
      {unfinished.length + panel.routines.length + ended.length === 0 && (
        <PanelEmpty>{strings().bot.panel.noActivity}</PanelEmpty>
      )}
      {unfinished.length > 0 && <RunningTasks botId={botId} tasks={unfinished} />}
      {panel.routines.length > 0 && (
        <Routines botId={botId} routines={panel.routines} flows={panel.flows} onToggle={onToggleRoutine} />
      )}
      {ended.length > 0 && <RecentTasks botId={botId} tasks={ended} bots={bots} />}
    </>
  )
}

function RunningTasks({ botId, tasks }: { botId: string; tasks: TaskView[] }) {
  const words = strings().bot.panel
  return (
    <>
      <PanelSectionTitle>{words.inProgress}</PanelSectionTitle>
      <PanelCard className="p-1.5">
        <ul aria-label={words.inProgress}>
          {tasks.map((task) => (
            <li key={task.id}>
              <TaskRow botId={botId} task={task} />
            </li>
          ))}
        </ul>
      </PanelCard>
    </>
  )
}

function RecentTasks({ botId, tasks, bots }: { botId: string; tasks: TaskView[]; bots: Bot[] }) {
  const words = strings().bot.panel
  const today = calendarDay(useNow(ELAPSED_REFRESH_MS))
  return (
    <>
      <PanelSectionTitle>{words.recentTasks}</PanelSectionTitle>
      <PanelCard className="p-1.5">
        <ul aria-label={words.recentTasks}>
          {byDay(tasks).map(({ day, tasks: ofDay }) => (
            <li key={day}>
              <h6 className="px-2.5 pt-1.5 pb-0.5 text-xs text-muted">
                {day === today ? words.today : timeLabel(endedAt(ofDay[0]), { month: 'numeric', day: 'numeric' })}
              </h6>
              <ul>
                {ofDay.map((task) => (
                  <li key={task.id}>
                    <TaskHistoryRow
                      botId={botId}
                      task={task}
                      origin={originLabel(task, bots)}
                      time={timeLabel(endedAt(task), { hour: '2-digit', minute: '2-digit', hour12: false })}
                    />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </PanelCard>
    </>
  )
}

const endedAt = (task: TaskView) => task.endedAt ?? task.createdAt

/** Tasks by when they ended, latest first, cut where the day on TIMEZONE's calendar changes. */
function byDay(tasks: TaskView[]): { day: number; tasks: TaskView[] }[] {
  // listed by when they started: one interrupted by a restart ends days later, among older ones
  return tasks
    .toSorted((a, b) => endedAt(b) - endedAt(a))
    .reduce<{ day: number; tasks: TaskView[] }[]>((groups, task) => {
      const day = calendarDay(endedAt(task))
      const last = groups.at(-1)
      if (last?.day !== day) return [...groups, { day, tasks: [task] }]
      return [...groups.slice(0, -1), { day, tasks: [...last.tasks, task] }]
    }, [])
}

function originLabel(task: TaskView, bots: Bot[]): string {
  const requester = task.requestedBy && (bots.find((bot) => bot.id === task.requestedBy)?.name ?? task.requestedBy)
  return [task.isRoutine && strings().bot.panel.routine, requester && strings().bot.panel.from(requester)]
    .filter(Boolean)
    .join(' · ')
}

const timeLabel = (at: number, format: Intl.DateTimeFormatOptions) =>
  new Date(at).toLocaleString(locale(), { timeZone: TIMEZONE, ...format })

interface RoutinesProps {
  botId: string
  routines: RoutineView[]
  flows: Flow[]
  onToggle: (id: string, isEnabled: boolean) => void
}

function Routines({ botId, routines, flows, onToggle }: RoutinesProps) {
  return (
    <>
      <PanelSectionTitle>{strings().bot.panel.comingUp}</PanelSectionTitle>
      <PanelCard>
        {routines.map((routine) => (
          <div key={routine.id} className="flex w-full items-center gap-3 p-3 text-left leading-[1.35] text-soft">
            <Icon name="clock" size={20} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-md text-ink">{routine.name}</span>
              <small className="truncate text-sm text-muted">{scheduleLabel(routine)}</small>
              <span className="flex flex-wrap gap-x-1">
                <FlowLink botId={botId} flow={flows.find((flow) => flow.id === routine.flowId)} />
                {routine.model && <ModelTag model={routine.model} />}
              </span>
            </span>
            <Switch
              label={routine.name}
              isOn={routine.isEnabled}
              onChange={(isEnabled) => onToggle(routine.id, isEnabled)}
            />
          </div>
        ))}
      </PanelCard>
    </>
  )
}

function scheduleLabel(routine: RoutineView): string {
  const words = strings().bot.panel
  if (!routine.isEnabled) return words.paused
  if (routine.nextRunAt === null) return words.willNotRun
  const at = new Date(routine.nextRunAt).toLocaleString(locale(), {
    timeZone: routine.timezone,
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
  return routine.timezone === TIMEZONE ? words.next(at) : words.nextIn(at, routine.timezone)
}
