import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'
import { strings } from '../../shared/strings'
import { PrimaryButton } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { EASE_SHARP } from '../ui/motion'
import { GUIDE_TASKS, type Guide, type GuideTask, minutesLeft, nextTask, TASK_SECONDS } from './guideState'
import { StarTask } from './StarTask'

interface Props {
  guide: Guide
  mainName: string
  opened: GuideTask | null
  tabs: ReactNode
  onToggle: (task: GuideTask) => void
  onStart: (task: GuideTask) => void
  onGraduate: () => void
  isOpeningRepository: boolean
  openRepository: () => Promise<void>
}

/** 新手指引: seven small tasks as one checklist; a row unfolds to say what it is about and how to do it. */
export function GuidePage({
  guide,
  mainName,
  opened,
  tabs,
  onToggle,
  onStart,
  onGraduate,
  isOpeningRepository,
  openRepository,
}: Props) {
  const words = strings().guide.page
  const total = GUIDE_TASKS.length
  const done = guide.done.length
  const isAllDone = done === total
  return (
    <main className="relative flex min-w-0 flex-1 flex-col">
      <div className="drag pointer-events-none absolute inset-x-0 top-0 h-[52px]" />
      {tabs}
      <div className="flex-1 overflow-y-auto">
        <section aria-labelledby="guide-title" className="mx-auto w-full max-w-[560px] px-6 pt-20 pb-10">
          <header className="flex items-end gap-6">
            <div className="min-w-0 flex-1">
              <h2 id="guide-title" className="text-xl font-semibold">
                {isAllDone ? words.allDone(total) : strings().guide.title}
              </h2>
              <p className="mt-1 text-sm text-balance break-keep text-soft">
                {isAllDone ? words.from(mainName) : words.intro(total, minutesLeft(guide))}
              </p>
            </div>
            {isAllDone ? (
              <PrimaryButton onClick={onGraduate}>{words.graduate}</PrimaryButton>
            ) : (
              <div className="flex shrink-0 items-center gap-2.5 pb-0.5 text-sm text-soft tabular-nums">
                <span className="h-1 w-[120px] overflow-hidden rounded-full bg-line">
                  <motion.span
                    className="block h-full rounded-full bg-ink"
                    initial={false}
                    animate={{ width: `${(done / total) * 100}%` }}
                    transition={{ duration: 0.6, ease: EASE_SHARP }}
                  />
                </span>
                {done} / {total}
              </div>
            )}
          </header>
          <ol className="mt-5 overflow-hidden rounded-xl bg-surface shadow-card">
            {GUIDE_TASKS.map((task) => (
              <TaskRow
                key={task}
                task={task}
                mainName={mainName}
                state={guide.done.includes(task) ? 'done' : task === nextTask(guide) ? 'next' : 'todo'}
                isOpen={opened === task}
                onToggle={() => onToggle(task)}
                onStart={() => onStart(task)}
              />
            ))}
          </ol>
          <StarTask
            hasOpenedRepository={guide.hasOpenedRepository}
            isOpening={isOpeningRepository}
            openRepository={openRepository}
          />
        </section>
      </div>
    </main>
  )
}

interface RowProps {
  task: GuideTask
  mainName: string
  state: 'done' | 'next' | 'todo'
  isOpen: boolean
  onToggle: () => void
  onStart: () => void
}

function TaskRow({ task, mainName, state, isOpen, onToggle, onStart }: RowProps) {
  const words = strings().guide
  const about = words.tasks[task]
  return (
    <li data-state={state} className="group border-t border-line first:border-t-0">
      <div className="p-1.5">
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={onToggle}
          className="flex h-11 w-full items-center gap-3 rounded-md px-2.5 text-left"
        >
          <span className="grid size-[22px] shrink-0 place-items-center rounded-full border-[1.5px] border-line text-canvas group-data-[state=done]:border-ink group-data-[state=done]:bg-ink group-data-[state=next]:border-ink">
            {state === 'done' && <Icon name="check" size={14} />}
          </span>
          <span className="min-w-0 flex-1 truncate text-md group-data-[state=done]:text-muted">
            {about.title(mainName)}
          </span>
          <span className="shrink-0 text-xs text-muted tabular-nums">
            {state === 'done' ? words.page.done : words.page.about(TASK_SECONDS[task])}
          </span>
          <span
            data-open={isOpen || undefined}
            className="shrink-0 text-muted transition-transform duration-200 data-open:rotate-90"
          >
            <Icon name="chevron" size={16} />
          </span>
        </button>
      </div>
      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: EASE_SHARP }}
            className="overflow-hidden"
          >
            <div className="pr-5 pb-4 pl-[52px]">
              <p className="text-sm text-soft">{about.intro(mainName)}</p>
              <ol className="mt-3 flex flex-col gap-2 text-sm">
                {about.how.map((step, index) => (
                  <li key={step} className="flex items-start gap-2.5">
                    <span className="grid size-5 shrink-0 place-items-center rounded-full bg-bubble text-xs text-soft tabular-nums">
                      {index + 1}
                    </span>
                    {step}
                  </li>
                ))}
              </ol>
              {state !== 'done' && (
                <div className="mt-4">
                  <PrimaryButton onClick={onStart}>{words.page.start}</PrimaryButton>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  )
}
