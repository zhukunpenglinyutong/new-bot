import { BOT_NAME_MAX, type Bot } from '../../shared/bot'
import { strings } from '../../shared/strings'
import { ELAPSED_REFRESH_MS } from '../elapsedLabel'
import { nextRoutineOf } from '../nextRoutineOf'
import { whenLabel } from '../timeLabel'
import { Icon } from '../ui/Icon'
import { useNow } from '../ui/useNow'
import { InlineRename } from './InlineRename'
import { useBotEntry, useSidebar } from './SidebarContext'
import { StatusAvatar } from './StatusAvatar'
import { StatusLine } from './StatusLine'
import { UnreadBadge } from './UnreadBadge'

export const BOT_DRAG_TYPE = 'application/x-app-bot'

export function BotRow({
  bot,
  dimmed = false,
  id,
  isHighlighted = false,
  onSelect,
}: {
  bot: Bot
  dimmed?: boolean
  id?: string
  isHighlighted?: boolean
  onSelect?: () => void
}) {
  const { thread, openBotMenu } = useSidebar()
  const entry = useBotEntry(bot)
  const now = useNow(ELAPSED_REFRESH_MS)
  const { panel } = thread(bot.id)
  const next = entry.status.kind === 'idle' ? nextRoutineOf(panel.routines) : undefined
  const avatar = (
    <span data-dimmed={dimmed || undefined} className="data-dimmed:opacity-50">
      <StatusAvatar bot={bot} size={36} dotSize={14} status={entry.status} />
    </span>
  )
  const status = <StatusLine status={entry.status} now={now} />
  if (entry.isEditing) {
    return (
      <div className="group flex w-full items-center gap-3 rounded-lg bg-hover px-2.5 py-2">
        {avatar}
        <span className="flex min-w-0 flex-1 flex-col leading-[1.4]">
          <InlineRename
            value={bot.name}
            label={strings().sidebar.list.botName}
            maxLength={BOT_NAME_MAX}
            onDone={entry.rename}
            className="text-md"
          />
          {status}
        </span>
      </div>
    )
  }
  return (
    <button
      id={id}
      data-bot={bot.id}
      data-active={isHighlighted || undefined}
      aria-current={entry.isActive}
      onClick={() => {
        onSelect?.()
        entry.select()
      }}
      onContextMenu={(event) => openBotMenu(event, bot)}
      draggable={!dimmed}
      onDragStart={(event) => {
        event.dataTransfer.setData(BOT_DRAG_TYPE, bot.id)
        event.dataTransfer.effectAllowed = 'move'
      }}
      {...entry.peekHandlers}
      className="group flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors duration-150 aria-current:bg-hover data-active:bg-hover"
    >
      {avatar}
      <span className="flex min-w-0 flex-1 flex-col leading-[1.4]">
        <span className="flex min-w-0 items-center gap-2">
          <span
            data-unread={entry.unread > 0 || undefined}
            data-asleep={entry.status.kind === 'asleep' || undefined}
            className="flex-1 truncate text-md data-asleep:text-soft data-unread:font-semibold"
          >
            {bot.name}
          </span>
          {next && (
            <span className="flex shrink-0 items-center gap-0.5 text-xs text-muted tabular-nums">
              <Icon name="clock" size={12} />
              <span className="sr-only">{strings().sidebar.list.nextRoutine}</span>
              {whenLabel(next.nextRunAt, now)}
            </span>
          )}
          <UnreadBadge count={entry.unread} />
        </span>
        {status}
      </span>
    </button>
  )
}
