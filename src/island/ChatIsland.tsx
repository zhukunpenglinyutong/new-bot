import type { Bot } from '../../shared/bot'
import type { AppBridge } from '../../shared/bridge'
import type { Preferences } from '../preferences'
import type { Thread } from '../harnessState'
import type { Decisions } from '../useDecisions'
import type { useIslandNotices } from './useIslandNotices'
import { BotIsland } from './BotIsland'

interface Props {
  bot: Bot
  bots: Bot[]
  thread: Thread
  notices: ReturnType<typeof useIslandNotices>
  preferences: Preferences
  onPreferencesChange: (next: Preferences) => void
  decisions: Decisions
  onOpenPlatform: () => void
  bridge: AppBridge
  onOpen: () => void
}

/** The island of the bot whose chat is open: its props come straight from the open thread and the app's notices. */
export function ChatIsland({
  bot,
  bots,
  thread,
  notices,
  preferences,
  onPreferencesChange,
  decisions,
  onOpenPlatform,
  bridge,
  onOpen,
}: Props) {
  return (
    <BotIsland
      bot={bot}
      bots={bots}
      entries={thread.entries}
      tasks={thread.panel.tasks}
      processes={thread.processes}
      flows={thread.panel.flows}
      isBusy={Boolean(thread.progress)}
      isDebug={preferences.isDebug}
      context={thread.context}
      traces={thread.traces}
      notice={notices.current}
      onDismissNotice={notices.dismiss}
      onOpenPlatform={onOpenPlatform}
      onDebugChange={(isDebug) => onPreferencesChange({ ...preferences, isDebug })}
      decisions={decisions}
      accent={preferences.accent === 'bot' ? bot.color : undefined}
      onAnswerDuty={(offer, isAccepted, isReviewOn) => bridge.answerDutyOffer(bot.id, offer, isAccepted, isReviewOn)}
      onOpen={onOpen}
    />
  )
}
