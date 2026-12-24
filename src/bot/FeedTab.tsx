import { useState } from 'react'
import type { Collaboration } from '../../shared/collaboration'
import type { Bot } from '../../shared/bot'
import { isUnfinished, type PanelData, type RoutineView, type TaskView } from '../../shared/bridge'
import type { Flow } from '../../shared/flow'
import { locale } from '../../shared/language'
import { strings } from '../../shared/strings'
import { calendarDay, TIMEZONE } from '../../shared/timezone'
import { CollaborationCard } from '../CollaborationCard'
import { useCollaborations } from '../TasksContext'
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
  const collaborations = useCollaborations()
  const unfinished = panel.tasks.filter(isUnfinished)
  const ended = panel.tasks.filter((task) => !isUnfinished(task))
  return (
    <>
      {panel.tasks.length + panel.routines.length + collaborations.length === 0 && (
        <PanelEmpty>{strings().bot.panel.noActivity}</PanelEmpty>
      )}
      {unfinished.length > 0 && <RunningTasks botId={botId} tasks={unfinished} />}
      {collaborations.length > 0 && <CollaborationHistory items={collaborations} botId={botId} bots={bots} />}
      {panel.routines.length > 0 && (
        <Routines botId={botId} routines={panel.routines} flows={panel.flows} onToggle={onToggleRoutine} />
      )}
      {ended.length > 0 && <RecentTasks botId={botId} tasks={ended} bots={bots} />}
    </>
  )
}

function CollaborationHistory({ items, botId, bots }: { items: Collaboration[]; botId: string; bots: Bot[] }) {
  const words = strings().collaboration
  const [isFull, setFull] = useState(false)
  const priority = (item: Collaboration) => {
    switch (item.status) {
      case 'pending':
      case 'review':
        return 0
      case 'running':
      case 'waiting':
        return 1
      default:
        return 2
    }
  }
  const ordered = items.toSorted((left, right) => priority(left) - priority(right) || right.updatedAt - left.updatedAt)
  const shown = ordered.filter((item, index) => index < 3 || priority(item) < 2)
  return (
    <>
      <PanelSectionTitle>{words.history}</PanelSectionTitle>
      <ul aria-label={words.history} className="space-y-2">
        {(isFull ? ordered : shown).map((item) => (
          <li key={item.id}>
            <CollaborationCard item={item} botId={botId} bots={bots} inPanel />
          </li>
        ))}
      </ul>
      {shown.length < items.length && (
        <button
          type="button"
          aria-expanded={isFull}
          className="mt-1.5 rounded-sm px-1 text-sm text-soft"
          onClick={() => setFull(!isFull)}
        >
          {isFull ? words.collapse : words.all(items.length)}
        </button>
      )}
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
