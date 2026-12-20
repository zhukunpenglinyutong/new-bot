import { AnimatePresence } from 'motion/react'
import { Fragment, useState } from 'react'
import { pendingDecisions } from '../../shared/decisions'
import { latestReport, type Okr, okrRatio } from '../../shared/duty'
import { cycleLabel, cycleProgress, daysLeft } from '../../shared/okrCycle'
import { strings } from '../../shared/strings'
import { ELAPSED_REFRESH_MS } from '../elapsedLabel'
import { AskDialog } from '../island/AskDialog'
import { useNavigation } from '../NavigationContext'
import { Icon } from '../ui/Icon'
import { useNow } from '../ui/useNow'
import { useAbilities } from './AbilitiesContext'
import { OkrBar, percent, VerdictLabel } from './OkrParts'
import { PanelAddRow, PanelCard } from './PanelCard'

/**
 * The panel's 职责: why the bot is there and what it does, when; while OKR mode is on, how far its OKR has come. Each card
 * opens the duty dialog, where the rest is.
 */
export function DutyTab() {
  const { bot, bots, thread, onAnswerDuty, accent } = useAbilities()
  const { duty } = thread.panel
  const [looking, setLooking] = useState<number>()
  const pending = !duty.version
    ? pendingDecisions(thread.entries, Date.now()).find(({ ask }) => ask.kind === 'duty' && ask.offer.botId === bot.id)
    : undefined
  return (
    <>
      {duty.version ? (
        <Agreed />
      ) : pending?.ask.kind === 'duty' ? (
        <button
          type="button"
          className="mt-3.5 flex w-full items-center gap-3 rounded-lg bg-surface px-3.5 py-3 text-left shadow-ring"
          onClick={() => setLooking(pending.seq)}
        >
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-md font-medium">{strings().bot.duty.review}</span>
            <small className="text-sm text-soft wrap-anywhere">{pending.ask.offer.plan.purpose}</small>
          </span>
          <Icon name="chevron" size={16} />
        </button>
      ) : (
        <NotSet />
      )}
      <AnimatePresence>
        {pending && looking === pending.seq && (
          <AskDialog
            decision={pending}
            bot={bot}
            bots={bots}
            accent={accent}
            onAnswerDuty={onAnswerDuty}
            onClose={() => setLooking(undefined)}
          />
        )}
      </AnimatePresence>
    </>
  )
}

function Agreed() {
  const { bot, thread, isOkrOn, onFill } = useAbilities()
  const { duty } = thread.panel
  const words = strings().bot.duty
  const { openDuty } = useNavigation()
  return (
    <>
      <SectionHead title={words.title} note={words.version(duty.version)} />
      <button
        type="button"
        onClick={() => openDuty(bot.id, { kind: 'duty' })}
        className="flex w-full flex-col rounded-lg bg-surface px-3.5 pt-3.5 pb-3 text-left shadow-ring"
      >
        <span className="flex items-start gap-3">
          <span className="min-w-0 flex-1 text-lg leading-normal font-medium text-balance break-keep wrap-anywhere text-ink">
            {duty.purpose}
          </span>
          <span className="mt-1 text-muted">
            <Icon name="chevron" size={16} />
          </span>
        </span>
        {duty.responsibilities.length > 0 && (
          <span className="mt-3 grid grid-cols-[fit-content(40%)_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1.5 border-t border-line pt-3 text-md leading-normal">
            {duty.responsibilities.map((responsibility) => (
              <Fragment key={`${responsibility.when}-${responsibility.what}`}>
                <span className="text-sm whitespace-nowrap text-muted">{responsibility.when}</span>
                <span className="text-ink">{responsibility.what}</span>
              </Fragment>
            ))}
          </span>
        )}
      </button>
      {isOkrOn && <OkrSection okr={duty.okr} onOpen={() => openDuty(bot.id, { kind: 'overview' })} onFill={onFill} />}
      <PanelAddRow title={words.adjust} hint={words.adjustHint} onClick={() => onFill(words.adjustStarter)} />
    </>
  )
}

/** A section's name, and on the right what version or cycle its card is of. */
function SectionHead({ title, note }: { title: string; note?: string }) {
  return (
    <h5 className="flex items-baseline justify-between gap-3 pt-[18px] pb-2 text-md">
      <span className="font-semibold text-ink">{title}</span>
      {note && <small className="truncate text-sm text-muted">{note}</small>}
    </h5>
  )
}

function OkrSection({
  okr,
  onOpen,
  onFill,
}: {
  okr: Okr | undefined
  onOpen: () => void
  onFill: (text: string) => void
}) {
  const words = strings().bot.okr
  const now = useNow(ELAPSED_REFRESH_MS)
  if (!okr)
    return (
      <>
        <SectionHead title={words.title} />
        <DraftCard title={words.notSet} hint={words.notSetHint} onClick={() => onFill(words.draftStarter)} />
      </>
    )
  const label = cycleLabel(okr.cycle)
  const left = daysLeft(okr.cycle, now)
  if (!left)
    return (
      <>
        <SectionHead title={words.title} note={words.cycleEnded(label)} />
        <DraftCard title={words.ended} hint={words.endedHint} onClick={() => onFill(words.nextStarter)} />
      </>
    )
  const ratio = okrRatio(okr)
  return (
    <>
      <SectionHead title={words.title} note={words.cycleLeft(label, left)} />
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full flex-col gap-2.5 rounded-lg bg-surface px-3.5 pt-3.5 pb-3 text-left shadow-ring"
      >
        <span className="flex items-baseline gap-2">
          <b className="text-lg font-semibold tabular-nums">{percent(ratio)}</b>
          <small className="flex-1 text-sm text-soft">{words.overall}</small>
          <span className="self-center text-muted">
            <Icon name="chevron" size={16} />
          </span>
        </span>
        <span className="flex">
          <OkrBar ratio={ratio} elapsed={cycleProgress(okr.cycle, now)} />
        </span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-soft">
          <span className="whitespace-nowrap">
            {words.counts(okr.objectives.length, okr.objectives.flatMap((objective) => objective.keyResults).length)}
          </span>
          <NeedsYou okr={okr} />
        </span>
      </button>
    </>
  )
}

/** How many key results are behind or at risk, the ones to look at; all on track when none. */
function NeedsYou({ okr }: { okr: Okr }) {
  const words = strings().bot.okr
  const verdicts = okr.objectives.flatMap((objective) =>
    objective.keyResults.flatMap((keyResult) => latestReport(keyResult)?.verdict ?? []),
  )
  const shown = (['behind', 'atRisk'] as const).filter((verdict) => verdicts.includes(verdict))
  if (!shown.length) return verdicts.length ? <VerdictLabel verdict="onTrack">{words.allOnTrack}</VerdictLabel> : null
  return shown.map((verdict) => (
    <VerdictLabel key={verdict} verdict={verdict}>
      {words.verdictCount(verdicts.filter((each) => each === verdict).length, words.verdicts[verdict])}
    </VerdictLabel>
  ))
}

function DraftCard({ title, hint, onClick }: { title: string; hint: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-lg bg-surface px-3.5 py-3 text-left leading-[1.35] shadow-ring"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-md text-soft">{title}</span>
        <small className="text-sm text-muted">{hint}</small>
      </span>
      <span className="text-muted">
        <Icon name="plus" size={16} />
      </span>
    </button>
  )
}

function NotSet() {
  const { thread, onPlanDuty } = useAbilities()
  const { purpose } = thread.panel.duty
  const words = strings().bot.duty
  if (thread.dutyRequest === 'pending')
    return (
      <p role="status" className="py-6 text-center text-md text-soft">
        {words.planning}
      </p>
    )
  return (
    <>
      <p className="pt-3.5 pb-2.5 text-sm text-muted">{words.intro}</p>
      {purpose && (
        <PanelCard className="px-3.5 py-3">
          <small className="text-xs text-muted">{words.onlyPurpose}</small>
          <div className="mt-1 flex flex-col gap-2 text-md leading-normal text-ink">
            {purpose
              .split('\n')
              .filter((line) => line.trim())
              .map((line) => (
                <p key={line}>{line}</p>
              ))}
          </div>
        </PanelCard>
      )}
      <p className="mt-2.5 flex items-start gap-2.5 rounded-lg bg-bubble p-3 text-sm leading-normal text-soft">
        <Icon name="warning" size={17} />
        <span className="flex flex-col">
          <span className="text-md text-ink">{words.notSet}</span>
          {words.notSetHint}
        </span>
      </p>
      <PanelAddRow title={words.plan} hint={words.planHint} onClick={() => onPlanDuty(words.planStarter)} />
      {thread.dutyRequest && (
        <p role="alert" className="mt-2 text-sm wrap-anywhere text-danger">
          {thread.dutyRequest.error}
        </p>
      )}
    </>
  )
}
