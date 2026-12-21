import { type ReactNode, useState } from 'react'
import { canControlTask, TASK_AMENDMENT_MAX_CHARS, type TaskView } from '../../shared/bridge'
import { useTasks } from '../TasksContext'
import { AmendTaskButton } from './AmendTaskButton'
import { strings } from '../../shared/strings'
import type { TaskPhase } from '../taskPhase'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { clockLabel } from './TaskFacts'

const SESSION_CHARS = 8 // enough to tell sessions apart; the terminal shows it whole

interface Props {
  botId: string
  task: TaskView
  phase: TaskPhase
  name: string // who works on it: its coding agent, or the app
  isConfirming: boolean
  onConfirming: (isConfirming: boolean) => void
  onStop: () => void
  onFill: (text: string) => void // puts a message in the chat box for the user to finish and send
}

/** The live view's last line: when it stops at the latest and a way to stop it now, or how to go on once it is over. */
export function TaskFooter({ botId, task, phase, name, isConfirming, onConfirming, onStop, onFill }: Props) {
  const words = strings().task.footer
  const changes = strings().task.amendments
  const { amend } = useTasks()
  const [draft, setDraft] = useState<{ text: string; revision: number } | null>(null)
  const revision = task.amendments?.length ?? 0
  if (isConfirming)
    return (
      <Bar>
        <span className="min-w-0 flex-1 text-ink">{words.confirm(name)}</span>
        <Button onClick={() => onConfirming(false)}>{words.cancel}</Button>
        <button type="button" onClick={onStop} className="h-8 shrink-0 rounded-md bg-danger px-3.5 text-sm text-white">
          {words.stop}
        </button>
      </Bar>
    )
  if (draft) {
    const isEnded = !canControlTask(task)
    const isStale = draft.revision !== revision
    return (
      <footer className="shrink-0 space-y-2 border-t border-line px-4 py-3">
        <textarea
          autoFocus
          aria-label={changes.label}
          placeholder={changes.placeholder}
          maxLength={TASK_AMENDMENT_MAX_CHARS}
          rows={3}
          value={draft.text}
          onChange={(event) => setDraft({ ...draft, text: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
              event.stopPropagation()
              setDraft(null)
            }
          }}
          className="block w-full resize-none rounded-lg border border-line bg-surface px-3 py-2 text-md text-ink focus:border-accent"
        />
        <p className="text-xs text-muted">
          {isEnded ? changes.ended : isStale ? strings().harness.tasks.revisionChanged : changes.hint}
        </p>
        <div className="flex items-center justify-end gap-2">
          <Button onClick={() => setDraft(null)}>{words.cancel}</Button>
          {isEnded ? (
            <Button
              disabled={!draft.text.trim()}
              onClick={() => {
                onFill(words.goOnText(task.title) + draft.text.trim())
                setDraft(null)
              }}
            >
              {changes.replaceDraft}
            </Button>
          ) : isStale ? (
            <Button onClick={() => setDraft({ ...draft, revision })}>{changes.review}</Button>
          ) : (
            <AmendTaskButton
              botId={botId}
              taskId={task.id}
              revision={draft.revision}
              text={draft.text}
              label={changes.send}
              onSent={() => setDraft(null)}
            />
          )}
        </div>
      </footer>
    )
  }
  const session = task.agent?.sessionId ? words.session(task.agent.sessionId.slice(0, SESSION_CHARS)) : null
  const line = (...parts: (string | null)[]) => (
    <span className="min-w-0 flex-1 truncate">{parts.filter(Boolean).join(' · ')}</span>
  )
  const missed = task.amendments?.filter((change) => !change.isDelivered).map((change) => change.text)
  const goOn = missed?.length ? (
    <Button onClick={() => onFill(changes.recover(task.title, task.id, missed.join('\n')))}>
      {changes.replaceDraft}
    </Button>
  ) : (
    session && <Button onClick={() => onFill(words.goOnText(task.title))}>{words.goOn}</Button>
  )
  switch (phase) {
    case 'waiting':
    case 'running':
    case 'stalled':
      return (
        <Bar>
          {line(phase === 'waiting' ? words.waiting : task.deadline ? words.deadline(clockLabel(task.deadline)) : null)}
          {amend && <Button onClick={() => setDraft({ text: '', revision })}>{changes.edit}</Button>}
          <button
            type="button"
            onClick={() => onConfirming(true)}
            className="flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-surface pr-3.5 pl-3 text-sm text-danger shadow-ring"
          >
            <Icon name="stop" size={14} />
            {words.stop}
          </button>
        </Bar>
      )
    case 'stopping':
      return <Bar>{line(words.stopping)}</Bar>
    case 'stopped':
    case 'interrupted':
    case 'failed':
      return (
        <Bar>
          {line(session)}
          {goOn}
        </Bar>
      )
    case 'done':
      return (
        <Bar>
          {line(words.delivered, session)}
          {goOn}
        </Bar>
      )
    default:
      return phase satisfies never
  }
}

const Bar = ({ children }: { children: ReactNode }) => (
  <footer className="flex min-h-[52px] shrink-0 items-center gap-2 border-t border-line px-4 py-2.5 text-sm text-muted">
    {children}
  </footer>
)
