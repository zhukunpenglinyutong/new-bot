import type { Bot } from '../../shared/bot'
import { strings } from '../../shared/strings'
import { Icon } from '../ui/Icon'
import { Pill } from '../ui/Pill'
import { useFlash } from '../ui/useFlash'
import { BotAvatar } from '../bot/BotAvatar'
import { PaneHead } from './PaneHead'
import type { PlatformHandle } from './usePlatform'
import type { PlatformDialogProps } from './platformTabs'

/** 首页：连接卡（身份、清单、组织）、偏好，和一条「数据仍在本机」的提醒（今天的委派随任务板进来）。 */
export function HomeTab({ platform, bots, go, onOpenBot }: PlatformDialogProps & { platform: PlatformHandle }) {
  const words = strings().platform.home
  const view = platform.state.view
  const [flash, say] = useFlash<string>()
  if (!view) return null
  const receivingName =
    (view.receivingBotId ? bots.find((bot) => bot.id === view.receivingBotId)?.name : undefined) ?? '—'
  const org = [
    view.org?.admitMode === 'open' ? words.admitOpen : words.admitApproval,
    view.org?.flowReview ? words.reviewOn : words.reviewOff,
    view.org?.allowTaskCommands ? words.commandsOn : words.commandsOff,
  ].join(' · ')
  const check = async () => {
    try {
      await platform.refresh()
      say(words.checkDone)
    } catch (cause) {
      say(words.checkFailed(cause instanceof Error ? cause.message : String(cause)))
    }
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-5">
      <PaneHead title={strings().platform.settings.title} sub={words.sub} />
      <div className="grid grid-cols-2 items-start gap-3 px-5">
        <section className="flex flex-col gap-2.5 rounded-lg bg-surface p-4 shadow-card">
          <p className="flex items-center gap-2 text-base font-semibold">
            <span className="size-1.5 rounded-full bg-working motion-safe:animate-pulse" />
            {view.orgName ? words.connectedTo(view.orgName) : strings().platform.connection.online}
          </p>
          {view.serverUrl && <p className="font-mono text-xs text-soft">{view.serverUrl}</p>}
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
            <dt className="text-soft">{words.identity}</dt>
            <dd>
              {view.me?.name} ·{' '}
              {view.me?.role === 'admin' ? strings().platform.settings.roleAdmin : strings().platform.settings.roleUser}{' '}
              · <span className="font-mono text-xs">{view.me?.userId}</span>
            </dd>
            <dt className="text-soft">{words.exposure}</dt>
            <dd>{words.exposureLine(view.exposure.length, receivingName)}</dd>
            <dt className="text-soft">{words.orgLine}</dt>
            <dd>{org}</dd>
          </dl>
          <div className="mt-1 flex gap-2">
            <button
              onClick={() => go('exposure')}
              className="flex items-center gap-1.5 rounded-full bg-surface py-1 pr-3 pl-3.5 text-sm shadow-ring"
            >
              {strings().platform.exposure.title}
              <Icon name="chevron" size={14} />
            </button>
            <button onClick={() => void check()} className="rounded-full px-3.5 py-1 text-sm text-soft">
              {flash ?? words.checkConnection}
            </button>
          </div>
        </section>
        <PrefsCard platform={platform} bots={bots} onOpenBot={onOpenBot} />
      </div>
      <p className="mx-6 mt-3 flex items-center gap-1.5 text-xs text-soft">
        <Icon name="shield" size={14} />
        {strings().platform.settings.exportNote}
      </p>
    </div>
  )
}

/** 偏好卡：管理 Bot 只在管理员许可选；管家一行点开它的聊天（用量上报的开关随用量上报进来）。 */
function PrefsCard({
  platform,
  bots,
  onOpenBot,
}: {
  platform: PlatformHandle
  bots: Bot[]
  onOpenBot: (botId: string) => void
}) {
  const words = strings().platform
  const view = platform.state.view
  const [flash, say] = useFlash<string>()
  if (!view) return null
  const myCards = platform.state.directory?.users.find((user) => user.userId === view.me?.userId)?.cards ?? []
  const butler = bots.find((bot) => bot.id === view.butlerBotId)
  const save = async (prefs: Parameters<PlatformHandle['setPrefs']>[0]) => {
    try {
      await platform.setPrefs(prefs)
      say(words.settings.saved)
    } catch (cause) {
      say(cause instanceof Error ? cause.message : String(cause))
    }
  }
  return (
    <section className="rounded-lg bg-surface shadow-card">
      <p className="px-3.5 pt-3 text-sm font-semibold">{words.home.prefs}</p>
      <p className="px-3.5 text-xs text-soft">{words.home.prefsNote}</p>
      <div className="flex items-center gap-2.5 border-t border-line px-3.5 py-3">
        <span className="min-w-0 flex-1">
          <span className="block text-md font-medium">{words.settings.adminBot}</span>
          <span className="mt-0.5 block text-xs text-soft">{words.settings.adminBotHint}</span>
        </span>
        {view.me?.role === 'admin' ? (
          <select
            value={view.adminBotId ?? ''}
            onChange={(event) => void save({ adminBotId: event.target.value || null })}
            className="shrink-0 rounded-md border border-line bg-surface px-2 py-1 text-sm"
          >
            <option value="">{words.settings.adminBotNone}</option>
            {myCards.map((card) => (
              <option key={card.localBotId} value={card.localBotId}>
                {card.name}
              </option>
            ))}
          </select>
        ) : (
          <Pill tone="quiet">{words.home.adminOnly}</Pill>
        )}
      </div>
      {butler && (
        <button
          onClick={() => {
            onOpenBot(butler.id)
            say(words.home.openButler)
          }}
          className="flex w-full items-center gap-2.5 border-t border-line px-3.5 py-3 text-left active:scale-none"
        >
          <BotAvatar bot={butler} size={24} />
          <span className="min-w-0 flex-1">
            <span className="block text-md font-medium">{words.settings.butler}</span>
            <span className="mt-0.5 block truncate text-xs text-soft">{words.settings.butlerHint}</span>
          </span>
          <Icon name="chat" size={14} className="shrink-0 text-soft" />
        </button>
      )}
      {flash && <p className="border-t border-line px-3.5 py-2 text-sm text-accent">{flash}</p>}
    </section>
  )
}
