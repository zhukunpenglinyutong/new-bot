import { useState } from 'react'
import type { Bot } from '../shared/bot'
import type { Collaboration, FollowUpCondition } from '../shared/collaboration'
import type { Flow } from '../shared/flow'
import { locale } from '../shared/language'
import { strings } from '../shared/strings'
import { TIMEZONE } from '../shared/timezone'
import { ipcErrorMessage } from './ipcErrorMessage'
import { lineDiff } from './lineDiff'
import { useNavigation } from './NavigationContext'
import { useTasks } from './TasksContext'
import { timeLabel } from './timeLabel'
import { Button, PrimaryButton } from './ui/Button'
import { Icon } from './ui/Icon'

interface Props {
  item: Collaboration
  botId: string
  bots: Bot[]
  inPanel?: boolean
}

export function CollaborationCard({ item, botId, bots, inPanel }: Props) {
  const words = strings().collaboration
  const { openMessage, openTask } = useNavigation()
  const { answerCollaboration } = useTasks()
  const { from, to, status } = item
  const [expanded, setOpen] = useState<boolean>()
  const isOpen = expanded ?? (!inPanel && (status === 'pending' || status === 'review'))
  const [isSaving, setSaving] = useState(false)
  const [failure, setFailure] = useState('')
  const name = (id: string) => bots.find((bot) => bot.id === id)?.name ?? id
  const isSender = botId === from
  const actions = isSender && answerCollaboration ? buttons(item) : undefined
  const taskId = item.kind === 'follow-up' && item.taskId
  const title = item.kind === 'flow-change' ? words.change(item.after?.name ?? item.flowName) : item.title
  const state = item.kind === 'flow-change' && status === 'running' ? words.drafting : words[status]
  async function answer(isAccepted: boolean) {
    if (!answerCollaboration || isSaving) return
    setOpen(true)
    setSaving(true)
    setFailure('')
    try {
      await answerCollaboration(botId, item.id, isAccepted, status)
    } catch (error) {
      setFailure(ipcErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }
  return (
    <article className="rounded-lg bg-surface p-1.5 text-sm wrap-anywhere shadow-ring">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setOpen(!isOpen)}
        className="group flex w-full flex-col gap-1 rounded-md px-2 py-1.5 text-left"
      >
        <span className="flex w-full items-center gap-2 text-xs text-muted">
          <span className="min-w-0 flex-1 truncate">{isSender ? words.to(name(to)) : words.from(name(from))}</span>
          <span
            role="status"
            data-status={status}
            className="shrink-0 text-soft data-[status=pending]:text-accent data-[status=review]:text-accent data-[status=failed]:text-danger data-[status=applied]:text-added data-[status=done]:text-added"
          >
            {state}
          </span>
        </span>
        <span className="flex w-full items-center gap-2 text-md">
          <Icon name={item.kind === 'flow-change' ? 'flow' : 'clock'} size={16} />
          <span className="min-w-0 flex-1 font-medium">{title}</span>
          <span className="text-muted transition-transform duration-150 group-aria-expanded:rotate-90">
            <Icon name="chevron" size={14} />
          </span>
        </span>
      </button>
      {item.problem && <p className="px-2 py-1 text-danger">{item.problem}</p>}
      {isOpen && (
        <div className="space-y-2 border-t border-line px-2 py-2">
          {item.kind === 'follow-up' && <p className="text-soft">{triggerLabel(item.condition)}</p>}
          {item.kind === 'follow-up' && item.isRestored && status === 'pending' && isSender && (
            <p className="font-medium">{words.restored}</p>
          )}
          {item.kind === 'follow-up' && item.status === 'waiting' && item.nextCheckAt && (
            <p className="text-xs text-muted">{words.nextCheck(timeLabel(item.nextCheckAt))}</p>
          )}
          <p className="max-h-44 overflow-y-auto whitespace-pre-wrap">{item.request}</p>
          {item.kind === 'flow-change' && item.after && (
            <FlowDiff owner={name(to)} before={item.before} after={item.after} />
          )}
          {item.kind === 'flow-change' && item.own && <FlowDiff owner={name(from)} {...item.own} />}
          {item.kind === 'follow-up' && item.result && (
            <p className="max-h-44 overflow-y-auto rounded-md bg-canvas p-2 whitespace-pre-wrap">{item.result}</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <time>{timeLabel(item.updatedAt)}</time>
            {taskId && (
              <button
                type="button"
                className="rounded-sm px-1 text-accent"
                onClick={() => openTask({ botId: to, taskId })}
              >
                {words.seeTask}
              </button>
            )}
            {inPanel && !item.isSourceDeleted && (
              <button
                type="button"
                className="rounded-sm px-1 text-accent"
                onClick={() => openMessage(from, item.sourceSeq)}
              >
                {words.source}
              </button>
            )}
          </div>
          {actions && (
            <div className="flex flex-wrap justify-end gap-2">
              <Button disabled={isSaving} onClick={() => answer(false)}>
                {actions.reject}
              </Button>
              {actions.accept && (
                <PrimaryButton disabled={isSaving} onClick={() => answer(true)}>
                  {actions.accept}
                </PrimaryButton>
              )}
            </div>
          )}
          {failure && failure !== item.problem && (
            <p role="alert" className="text-danger">
              {failure}
            </p>
          )}
        </div>
      )}
    </article>
  )
}

function buttons(item: Collaboration) {
  const words = strings().collaboration
  switch (item.status) {
    case 'pending':
      return item.kind === 'flow-change'
        ? { accept: words.confirm, reject: words.decline }
        : { accept: words.run, reject: words.skip }
    case 'waiting':
      return { reject: words.cancel }
    case 'review':
      return { accept: words.confirmDone, reject: words.incomplete }
    default:
      return
  }
}

function triggerLabel(condition: FollowUpCondition) {
  const words = strings().collaboration
  switch (condition.kind) {
    case 'github-release':
      return words.release(condition.repository, condition.tag)
    case 'time':
      return words.at(new Date(condition.at).toLocaleString(locale(), { timeZone: TIMEZONE, hour12: false }))
    case 'task':
      return words.task(condition.taskId)
    default:
      return condition satisfies never
  }
}

function FlowDiff({ owner, before, after }: { owner: string; before?: Flow; after: Flow }) {
  const words = strings().collaboration
  const [isFull, setFull] = useState(false)
  const sections = [
    { title: strings().bot.flows.when, previous: before ? [before.when] : [], current: [after.when] },
    { title: words.steps, previous: before?.steps ?? [], current: after.steps },
    { title: words.notes, previous: before?.notes ?? [], current: after.notes },
  ]
  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2">
        <h6 className="font-medium">{words.changeFor(owner, after.name)}</h6>
        <button
          type="button"
          aria-expanded={isFull}
          className="rounded-sm px-1 text-xs text-accent"
          onClick={() => setFull(!isFull)}
        >
          {isFull ? words.changesOnly : words.full}
        </button>
      </div>
      <div className="max-h-48 overflow-y-auto rounded-md bg-canvas py-1">
        {sections.map(({ title, previous, current }) => {
          const lines = lineDiff(previous, current).filter((line) => line.text && (isFull || line.kind !== 'same'))
          if (!lines.length) return null
          return (
            <fieldset key={title} className="min-w-0">
              <legend className="px-2 py-1 text-xs text-muted">{title}</legend>
              {lines.map(({ kind, text }, index) => (
                <div
                  key={index}
                  data-kind={kind}
                  className="px-2 py-0.5 whitespace-pre-wrap data-[kind=added]:bg-added/10 data-[kind=removed]:bg-danger/10 data-[kind=removed]:text-danger data-[kind=same]:text-soft"
                >
                  {{ same: '  ', added: '+ ', removed: '− ' }[kind]}
                  {text.replace(/\r\n?|\n/g, ' ↵\n')}
                </div>
              ))}
            </fieldset>
          )
        })}
      </div>
    </div>
  )
}
