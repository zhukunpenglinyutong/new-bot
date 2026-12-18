import { AnimatePresence } from 'motion/react'
import { type ReactNode, useMemo, useRef, useState } from 'react'
import type { Bot } from '../../shared/bot'
import { type Entry, isUnfinished, type TaskView } from '../../shared/bridge'
import type { ContextView, Trace } from '../../shared/debug'
import type { Decision } from '../../shared/decisions'
import type { Flow } from '../../shared/flow'
import type { TaskProcess } from '../../shared/taskProcess'
import { askTitle } from '../askLabels'
import type { Decisions } from '../useDecisions'
import { useAutoDismiss } from '../ui/useAutoDismiss'
import { useFlash } from '../ui/useFlash'
import { useKeyDown } from '../ui/useKeyDown'
import { useLightDismiss } from '../ui/useLightDismiss'
import { type Navigation, useNavigation } from '../NavigationContext'
import { AskCard } from './AskCard'
import { AskDialog } from './AskDialog'
import { AgendaCard } from './AgendaCard'
import { AgendaTail } from './AgendaTail'
import { contextTokens, liveTokens } from './contextTokens'
import { DebugCard, type DebugTab } from './DebugCard'
import { DetailCard } from './DetailCard'
import { Island } from './Island'
import type { Notice } from './islandNotices'
import { AvatarRow, BusyRow, FlowSavedRow, IdleRow, NoticeRow, SkillLearnedRow, TaskEndedRow } from './IslandRows'
import { LevelUpCard } from './LevelUpCard'
import { ReplyCard } from './ReplyCard'
import { trustOf } from '../../shared/trust'
import { asleepLabel } from '../asleep'
import { strings } from '../../shared/strings'

const NOTICE_MS: Record<Notice['kind'], number> = {
  task: 2600,
  reply: 5000,
  'level-up': 4400,
  learned: 5000,
  'skill-learned': 5000,
  platform: 6000,
  remembered: 3200,
  compacted: 3200,
  'out-of-steps': 5000,
  ask: 6000,
  woke: 3200,
}

interface Props {
  bot: Bot
  bots: Bot[]
  entries: Entry[]
  tasks: TaskView[]
  processes: Record<string, TaskProcess> // by task id: what its tasks did, for the one it runs
  flows: Flow[]
  isBusy: boolean // a turn of its chat is running
  isDebug: boolean // shows the context, the runs and the changes; see DebugCard
  context: ContextView | null
  traces: Trace[]
  notice: Notice | undefined // the first of the queue; it waits while the island is open
  onDismissNotice: (id: number) => void
  onOpenPlatform?: () => void // a platform notice's button: the tasks live in the platform dialog
  onDebugChange: (isDebug: boolean) => void
  decisions: Decisions // what waits on the user in this chat: a tail on the resting island, a card once opened
  accent?: string // the colour of the user's bubbles, on a card looked at in full
  onAnswerDuty?: (offer: string, isAccepted: boolean, isReviewOn: boolean) => Promise<void>
  onOpen?: () => void
}

interface View {
  key: string
  content: ReactNode
}

type AskNotice = Extract<Notice, { kind: 'ask' }>

/**
 * The island of one bot's chat: its level at rest, news as it comes, the details on a click, and what it has on hand
 * (what waits on the user, its background tasks): one line after its avatar at rest, a list once opened, one ask at a
 * time on a card.
 */
export function BotIsland(props: Props) {
  const {
    bot,
    bots,
    entries,
    tasks,
    processes,
    flows,
    isBusy,
    isDebug,
    context,
    traces,
    notice,
    onDismissNotice,
    onOpenPlatform,
    onDebugChange,
  } = props
  const { decisions, accent, onAnswerDuty, onOpen } = props
  const navigation = useNavigation()
  // the card the island opened on, in whose chat: the island stays as the chat turns to another bot
  const [opened, setOpened] = useState<{ botId: string; card: 'details' | 'agenda' } | null>(null)
  const [tab, setTab] = useState<DebugTab>('context')
  const [toggledDebug, flashToggledDebug] = useFlash<boolean>() // what debug mode was just turned to
  const [settledBotId, flashAllSettled] = useFlash<string>() // the bot whose last ask was just answered
  const [looking, setLooking] = useState<{ botId: string; seq: number } | null>(null) // a card in full, in a dialog
  const ref = useRef<HTMLDivElement>(null)
  const trust = useMemo(() => trustOf(entries), [entries])
  const running = tasks.filter(isUnfinished)
  const { pending, shown, ignored } = decisions
  const looked = looking?.botId === bot.id ? pending.find(({ seq }) => seq === looking.seq) : undefined
  const isAllSettled = settledBotId === bot.id && pending.length === 0
  const isIgnoredLast = ignored !== undefined && pending.length === 0
  const hasAgenda = pending.length + running.length > 0
  const isStale = opened !== null && (opened.botId !== bot.id || (opened.card === 'agenda' && !hasAgenda))
  if (isStale) setOpened(null)
  const card = isStale ? null : (opened?.card ?? null)
  const isHeld = card !== null || shown !== undefined || isAllSettled || isIgnoredLast || toggledDebug !== undefined
  const shownNotice = isHeld ? undefined : notice
  // a new ask of another chat, or one no longer waiting, has nothing to show: it goes at once
  const isGone =
    shownNotice?.kind === 'ask' && (shownNotice.botId !== bot.id || !pending.some(({ seq }) => seq === shownNotice.seq))
  useAutoDismiss(shownNotice?.id, shownNotice && !isGone ? NOTICE_MS[shownNotice.kind] : 0, onDismissNotice)
  useLightDismiss(ref, card !== null || shown !== undefined, () => {
    setOpened(null)
    decisions.show(null)
  })
  useKeyDown(shown !== undefined, (event) => {
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    const next = step && pending[pending.findIndex(({ seq }) => seq === shown?.seq) + step]
    if (next) decisions.show(next.seq)
  })

  const toggleDebug = (isOn: boolean) => {
    onDebugChange(isOn)
    setOpened(null)
    flashToggledDebug(isOn)
  }
  const openOn = (next: DebugTab) => {
    setTab(next)
    setOpened({ botId: bot.id, card: 'details' })
  }
  const expand = () => {
    onOpen?.()
    openOn('context')
  }
  const openTrace = () => openOn('trace')
  const chatTrace = traces.find((trace) => trace.id === bot.id)
  // onReach: on a card that opened by itself, reaching for it keeps it open; the same wrapper either way, so the
  // button under the pointer stays the one clicked
  const askCard = (decision: Decision, onReach?: () => void) => (
    // biome-ignore lint/a11y/noStaticElementInteractions: reaching for a card is no control of its own; its buttons are
    <div onPointerEnter={onReach} onFocus={onReach}>
      <AskCard
        decision={decision}
        pending={pending}
        bots={bots}
        chatBotId={bot.id}
        onShow={decisions.show}
        onAnswer={(answer) => {
          if (decisions.answer(decision.seq, answer) && pending.length === 1) flashAllSettled(bot.id)
        }}
        onLook={() => {
          decisions.show(null)
          setLooking({ botId: bot.id, seq: decision.seq })
        }}
        onIgnore={() => decisions.ignore(decision.seq)}
        onUndo={ignored && decisions.undoIgnore}
      />
    </div>
  )
  const newAsk = ({ id, botId, seq }: AskNotice): View | undefined => {
    const decision = botId === bot.id ? pending.find((candidate) => candidate.seq === seq) : undefined
    const keep = () => {
      decisions.show(seq)
      onDismissNotice(id)
    }
    return decision && { key: `ask-${seq}`, content: askCard(decision, keep) }
  }
  const processOf = (taskId: string) => processes[taskId]
  const openTask = (taskId: string) => navigation.openTask({ botId: bot.id, taskId })
  const openAgenda = () => {
    onOpen?.()
    const [ask] = pending
    const [task] = running
    if (pending.length + running.length > 1) return setOpened({ botId: bot.id, card: 'agenda' })
    if (ask) return decisions.show(ask.seq)
    if (task) openTask(task.id)
  }
  const tail = hasAgenda && (
    <AgendaTail
      asks={pending}
      tasks={running}
      bots={bots}
      chatBotId={bot.id}
      processOf={processOf}
      onOpen={openAgenda}
    />
  )
  const withTail = ({ key, content }: View): View => ({
    key,
    content: (
      <span className="flex items-center">
        {content}
        {tail}
      </span>
    ),
  })

  const view = (): View => {
    if (toggledDebug !== undefined) {
      const words = strings().island.notices
      const row = toggledDebug
        ? { icon: 'check' as const, title: words.debugOn, detail: words.debugOnDetail }
        : { icon: 'close' as const, title: words.debugOff, detail: words.debugOffDetail }
      return { key: `debug-toggled-${toggledDebug}`, content: <NoticeRow {...row} tone="quiet" /> }
    }
    if (card === 'details' && isDebug) {
      const card = { bot, trust, entries, context, traces, tab, onTab: setTab, onDebugChange: toggleDebug }
      return { key: 'detail', content: <DebugCard {...card} /> }
    }
    if (card === 'details') {
      const openFlows = () => {
        setOpened(null)
        navigation.openFlows()
      }
      const card = { bot, trust, flowCount: flows.length, onOpenFlows: openFlows, onDebugChange: toggleDebug }
      return { key: 'detail', content: <DetailCard {...card} /> }
    }
    if (card === 'agenda') {
      const close = () => setOpened(null)
      const agenda = { bot, trust, bots, asks: pending, tasks: running, processOf }
      const onAsk = (seq: number) => {
        close()
        decisions.show(seq)
      }
      const onTask = (taskId: string) => {
        close()
        openTask(taskId)
      }
      return { key: 'agenda', content: <AgendaCard {...agenda} onAsk={onAsk} onTask={onTask} /> }
    }
    if (shown) return { key: `ask-${shown.seq}`, content: askCard(shown) }
    if (isAllSettled)
      return { key: 'all-settled', content: <NoticeRow icon="check" title={strings().island.asks.allDone} /> }
    if (ignored && pending.length === 0) return ignoredView(ignored, bots, bot.id, decisions.undoIgnore)
    const actions = { ...navigation, bot, bots, onDismissNotice, onOpenTrace: openTrace, onOpenPlatform, onAsk: newAsk }
    const news = shownNotice && noticeView(shownNotice, actions)
    if (news) return news
    if (isDebug && isBusy) {
      const live = chatTrace?.endedAt === null ? chatTrace : undefined
      const step = live?.steps.length ?? 0
      const tokens = liveTokens(live, context)
      const fill = context && tokens !== undefined ? { tokens, windowTokens: context.windowTokens } : undefined
      const busy = { bot, trust, step, maxSteps: live?.maxSteps, fill }
      return withTail({ key: 'busy', content: <BusyRow {...busy} onClick={openTrace} /> })
    }
    const fill =
      isDebug && context ? { tokens: contextTokens(context).total, windowTokens: context.windowTokens } : undefined
    if (hasAgenda)
      return withTail({ key: 'avatar', content: <AvatarRow bot={bot} trust={trust} fill={fill} onClick={expand} /> })
    return { key: 'idle', content: <IdleRow bot={bot} trust={trust} fill={fill} onClick={expand} /> }
  }
  const { key, content } = view()

  return (
    <div ref={ref} data-guide="island">
      <Island view={key}>{content}</Island>
      <AnimatePresence>
        {looked && (
          <AskDialog
            decision={looked}
            bot={bot}
            bots={bots}
            accent={accent}
            onAnswerDuty={onAnswerDuty}
            onClose={() => setLooking(null)}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

/** The last ask waiting was just ignored: the island says so, with a way back, for as long as that way stays open. */
function ignoredView(decision: Decision, bots: Bot[], chatBotId: string, onUndo: () => void): View {
  const words = strings().island.asks
  return {
    key: `ignored-${decision.seq}`,
    content: (
      <NoticeRow icon="eyeOff" tone="quiet" title={words.ignored} detail={askTitle(decision.ask, bots, chatBotId)}>
        <button
          type="button"
          onClick={onUndo}
          className="rounded-full bg-white/20 px-2.5 text-xs leading-[22px] font-semibold"
        >
          {words.undo}
        </button>
      </NoticeRow>
    ),
  }
}

type NoticeActions = Pick<Props, 'bot' | 'bots' | 'onDismissNotice'> &
  Pick<Navigation, 'openBot' | 'openFlow' | 'openSkill'> & {
    onOpenTrace: () => void
    onOpenPlatform?: () => void
    onAsk: (notice: AskNotice) => View | undefined // the card of an ask still waiting in this chat
  }

function noticeView(
  notice: Notice,
  { bot, bots, onDismissNotice, openBot, openFlow, openSkill, onOpenTrace, onOpenPlatform, onAsk }: NoticeActions,
): View | undefined {
  const key = `notice-${notice.id}`
  switch (notice.kind) {
    case 'task':
      return {
        key,
        content: (
          <TaskEndedRow
            title={notice.title}
            isDone={notice.isDone}
            points={notice.points}
            fallbackFrom={notice.fallbackFrom}
            onClick={() => onDismissNotice(notice.id)}
          />
        ),
      }
    case 'reply': {
      const sender = bots.find((candidate) => candidate.id === notice.botId)
      return (
        sender && {
          key,
          content: (
            <ReplyCard
              sender={sender}
              text={notice.text}
              onOpen={() => openBot(sender.id)}
              onLater={() => onDismissNotice(notice.id)}
            />
          ),
        }
      )
    }
    case 'level-up':
      return {
        key,
        content: (
          <LevelUpCard
            bot={bots.find((candidate) => candidate.id === notice.botId) ?? bot}
            from={notice.from}
            level={notice.level}
          />
        ),
      }
    case 'learned':
      return {
        key,
        content: (
          <FlowSavedRow
            name={notice.name}
            isNew={notice.isNew}
            points={notice.points}
            onClick={() => {
              onDismissNotice(notice.id)
              openBot(notice.botId)
              openFlow(notice.botId, notice.flowId)
            }}
          />
        ),
      }
    case 'platform':
      return {
        key,
        content: (
          <NoticeRow icon="team" title={notice.text} onClick={() => onDismissNotice(notice.id)}>
            {onOpenPlatform && (
              <button
                type="button"
                onClick={() => {
                  onDismissNotice(notice.id)
                  onOpenPlatform()
                }}
                className="rounded-full bg-white/20 px-2.5 text-xs leading-[22px] font-semibold"
              >
                {strings().platform.board.title}
              </button>
            )}
          </NoticeRow>
        ),
      }
    case 'skill-learned': {
      const owner = bots.find((candidate) => candidate.id === notice.botId)
      const title =
        notice.botId === bot.id
          ? strings().island.notices.skillLearned
          : strings().island.notices.skillLearnedBy(owner?.name ?? notice.botId)
      return {
        key,
        content: (
          <SkillLearnedRow
            title={title}
            name={strings().skills.names(notice.names)}
            onClick={() => {
              onDismissNotice(notice.id)
              const [first] = notice.names
              if (first) openSkill(notice.botId, first)
            }}
          />
        ),
      }
    }
    case 'woke':
      return {
        key,
        content: (
          <NoticeRow
            icon="sun"
            title={strings().island.notices.woke}
            detail={asleepLabel(notice.asleep, notice.at)}
            onClick={() => onDismissNotice(notice.id)}
          />
        ),
      }
    case 'remembered':
      return {
        key,
        content: <NoticeRow icon="pin" tone="quiet" title={strings().island.notices.remembered} detail={notice.text} />,
      }
    case 'compacted':
      return {
        key,
        content: (
          <NoticeRow
            icon="down"
            tone="quiet"
            title={strings().island.notices.compacted}
            detail={strings().island.notices.compactedDetail(notice.folded)}
          />
        ),
      }
    case 'out-of-steps':
      return {
        key,
        content: (
          <NoticeRow
            icon="stop"
            tone="warning"
            title={strings().island.notices.outOfSteps}
            detail={strings().island.notices.outOfStepsDetail(notice.maxSteps)}
          >
            <button
              type="button"
              onClick={() => {
                onDismissNotice(notice.id)
                onOpenTrace()
              }}
              className="rounded-full bg-white/20 px-2.5 text-xs leading-[22px] font-semibold"
            >
              {strings().island.notices.seeTurn}
            </button>
          </NoticeRow>
        ),
      }
    case 'ask':
      return onAsk(notice)
    default:
      return notice satisfies never
  }
}
