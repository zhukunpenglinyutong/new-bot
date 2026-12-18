import { AnimatePresence } from 'motion/react'
import { useState } from 'react'
import type { BotCard } from '../../shared/platform/botCard'
import type { DirectoryUser } from '../../shared/platform/directory'
import { strings } from '../../shared/strings'
import { BotAvatar } from '../bot/BotAvatar'
import { Icon } from '../ui/Icon'
import { Pill } from '../ui/Pill'
import { ComposeDialog } from './ComposeDialog'
import { PaneHead } from './PaneHead'
import { UserAvatar } from './UserAvatar'
import type { PlatformHandle } from './usePlatform'

/** 名录页：成员卡片两列网格，一张卡一个人、列出它暴露的 Bot；点「委派」发一单。 */
export function DirectoryTab({ platform }: { platform: PlatformHandle }) {
  const words = strings().platform.directory
  const view = platform.state.view
  const [needle, setNeedle] = useState('')
  const [delegating, setDelegating] = useState<{ userId: string; userName: string; botId: string | null } | null>(null)
  const me = view?.me?.userId
  const users = platform.state.directory?.users.filter((user) => user.userId !== me) ?? []
  const low = needle.trim().toLowerCase()
  const matches = low
    ? users
        .map((user) => ({
          ...user,
          cards: user.cards.filter((card) => `${user.name}/${card.name}/${card.bio}`.toLowerCase().includes(low)),
        }))
        .filter((user) => user.cards.length || user.name.toLowerCase().includes(low))
    : users
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PaneHead title={words.title}>
        <label className="flex h-8.5 w-65 items-center gap-2 rounded-md bg-surface px-2.5 shadow-ring">
          <Icon name="search" size={15} className="shrink-0 text-soft" />
          <input
            value={needle}
            onChange={(event) => setNeedle(event.target.value)}
            placeholder={words.search}
            className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-muted"
          />
        </label>
      </PaneHead>
      <div className="grid min-h-0 flex-1 grid-cols-2 content-start gap-3 overflow-y-auto px-5 pb-5">
        {matches.length === 0 && <p className="col-span-2 py-12 text-center text-sm text-muted">{words.empty}</p>}
        {matches.map((user) => (
          <MemberCard key={user.userId} user={user} onDelegate={setDelegating} />
        ))}
      </div>
      {delegating && (
        <AnimatePresence>
          <ComposeDialog
            platform={platform}
            bots={users.find((user) => user.userId === delegating.userId)?.cards ?? []}
            target={{ userId: delegating.userId, userName: delegating.userName, botId: delegating.botId }}
            onClose={() => setDelegating(null)}
          />
        </AnimatePresence>
      )}
    </div>
  )
}

function MemberCard({
  user,
  onDelegate,
}: {
  user: DirectoryUser
  onDelegate: (target: { userId: string; userName: string; botId: string | null }) => void
}) {
  const words = strings().platform.directory
  const receivingWords = strings().platform.exposure
  return (
    <section className="rounded-lg bg-surface p-3.5 pb-2 shadow-card">
      <header className="flex items-center gap-2.5 pb-2">
        <UserAvatar name={user.name} size={28} />
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-md font-semibold">
            <span className="truncate">{user.name}</span>
            <span className={`size-1.5 shrink-0 rounded-full ${user.isOnline ? 'bg-working' : 'bg-muted'}`} />
          </p>
          <p className="text-xs text-soft">{strings().platform.home.exposureCount(user.cards.length)}</p>
        </div>
      </header>
      {user.cards.length === 0 ? (
        <p className="border-t border-line py-3 text-sm text-muted">{words.noBots}</p>
      ) : (
        user.cards.map((card) => (
          <div
            key={card.platformBotId}
            className="grid grid-cols-[24px_1fr_auto] items-center gap-2.5 border-t border-line py-2"
          >
            <CardAvatar card={card} size={24} />
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-sm font-medium">
                <span className="truncate">{card.name}</span>
                {card.isDefaultReceiving && <Pill tone="ok">{receivingWords.receivingTag}</Pill>}
              </p>
              <p className="truncate text-xs text-soft">{card.bio}</p>
              <CapabilityLine card={card} />
            </div>
            <button
              onClick={() => onDelegate({ userId: user.userId, userName: user.name, botId: card.platformBotId })}
              className="rounded-full bg-surface px-2.5 py-1 text-xs shadow-ring"
            >
              {words.delegate}
            </button>
          </div>
        ))
      )}
    </section>
  )
}

/** 名片头像：远端 Bot 只有形状与颜色，画它自己的外形，不用本机的活动状态。 */
function CardAvatar({ card, size }: { card: BotCard; size: number }) {
  const words = strings().platform.directory
  const tone = card.isOnline ? 'bg-working' : 'bg-muted'
  return (
    <span className="relative shrink-0">
      <BotAvatar
        bot={{ ...card, id: card.localBotId, avatar: undefined, outfit: undefined }}
        size={size}
        animated={false}
      />
      <span
        title={card.isOnline ? words.online : words.offline}
        className={`absolute -right-0.5 -bottom-0.5 size-2 rounded-full border-2 border-surface ${tone}`}
      />
    </span>
  )
}

function CapabilityLine({ card }: { card: BotCard }) {
  const words = strings().platform.directory
  const line = words.capabilityJoin([
    card.capabilities.hasWebSearch ? words.capabilityWeb : '',
    card.capabilities.mcpServers.length
      ? words.capabilityMcp(words.capabilityMcpList(card.capabilities.mcpServers))
      : '',
    card.capabilities.flowNames.length
      ? words.capabilityFlows(words.capabilityFlowList(card.capabilities.flowNames))
      : '',
  ])
  if (!line) return null
  return <p className="mt-0.5 truncate text-xs text-muted">{line}</p>
}
