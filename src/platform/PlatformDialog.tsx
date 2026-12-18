import { AnimatePresence } from 'motion/react'
import { useState } from 'react'
import type { Bot } from '../../shared/bot'
import type { AppBridge } from '../../shared/bridge'
import { strings } from '../../shared/strings'
import type { Thread } from '../harnessState'
import { Dialog } from '../ui/Dialog'
import { Icon, type IconName } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { useFlash } from '../ui/useFlash'
import { BotAvatar } from '../bot/BotAvatar'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { AdmissionWizard } from './AdmissionWizard'
import { BoardTab } from './BoardTab'
import { DirectoryTab } from './DirectoryTab'
import { ExposureTab } from './ExposureTab'
import { FlowsTab } from './FlowsTab'
import { HomeTab } from './HomeTab'
import { UserAvatar } from './UserAvatar'
import type { PlatformHandle } from './usePlatform'

interface Props {
  bridge: AppBridge
  platform: PlatformHandle
  bots: Bot[]
  threadOf: (botId: string) => Thread
  hasModel: boolean
  onOpenBot: (botId: string) => void
  onClose: () => void
}

type Tab = 'home' | 'directory' | 'board' | 'flows' | 'exposure'

const TABS: { id: Tab; icon: IconName }[] = [
  { id: 'home', icon: 'home' },
  { id: 'directory', icon: 'users' },
  { id: 'board', icon: 'send' },
  { id: 'flows', icon: 'flow' },
  { id: 'exposure', icon: 'tag' },
]

/** 平台对话框：左侧窄轨导航 + 右侧页；装插件的入口、准入向导、名录、任务板、流程库、清单（平台域全部界面都在这里）。 */
export function PlatformDialog({ bridge, platform, bots, threadOf, hasModel, onOpenBot, onClose }: Props) {
  const words = strings().platform
  const view = platform.state.view
  const [tab, setTab] = useState<Tab>('home')
  const [removing, setRemoving] = useState(false)
  const online = view?.connection.kind === 'online'

  const title = (id: Tab) => (id === 'home' ? words.settings.title : words[id].title)
  const butlerId = view?.butlerBotId
  const boardBadge = (platform.state.board?.received ?? []).filter(
    (delegation) => delegation.status === 'pending' || delegation.status === 'accepted',
  ).length

  return (
    <Dialog
      labelledBy="platform-title"
      onClose={onClose}
      className="flex h-[min(640px,88vh)] w-[min(960px,92vw)] flex-col overflow-hidden rounded-2xl bg-canvas p-0"
    >
      <h1 id="platform-title" className="sr-only">
        {words.menu.entry}
      </h1>
      {!view?.isInstalled ? (
        <InstallIntro onInstall={() => platform.install()} />
      ) : !view.me || !online ? (
        // the install reports an empty list first and the butler's card a moment later: a list that changed starts the wizard over
        <AdmissionWizard
          key={JSON.stringify([view.exposure, view.receivingBotId])}
          platform={platform}
          bots={bots}
          bioOf={(botId) => threadOf(botId).panel.duty.purpose}
          hasModel={hasModel}
          onClose={onClose}
        />
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[212px_1fr]">
          <aside className="flex min-h-0 flex-col gap-0.5 bg-side p-2 pb-3 pt-4">
            <div className="flex items-center gap-2.5 px-2 pb-3.5">
              <UserAvatar name={view.me.name} size={34} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-md leading-tight font-semibold">{view.me.name}</p>
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-soft">
                  <span className="size-1.5 shrink-0 rounded-full bg-working" />
                  <span className="truncate">{connectionLabel(view.connection.kind)}</span>
                </p>
              </div>
              <IconButton icon="close" label={strings().ui.close} onClick={onClose} />
            </div>
            {TABS.map(({ id, icon }) => (
              <button
                key={id}
                aria-current={tab === id}
                onClick={() => setTab(id)}
                className="flex h-8.5 items-center gap-2.5 rounded-md px-2.5 text-left text-md aria-current:bg-surface aria-current:font-semibold aria-current:shadow-card"
              >
                <Icon name={icon} size={16} />
                {title(id)}
                {id === 'board' && boardBadge > 0 && (
                  <span className="ml-auto grid h-4.5 min-w-4.5 place-items-center rounded-full bg-accent px-1 text-xs font-semibold text-white tabular-nums">
                    {boardBadge}
                  </span>
                )}
                {id === 'flows' && platform.state.flows.length > 0 && (
                  <span className="ml-auto grid h-4.5 min-w-4.5 place-items-center rounded-full bg-bubble px-1 text-xs font-semibold text-soft tabular-nums">
                    {platform.state.flows.length}
                  </span>
                )}
              </button>
            ))}
            <div className="mt-auto flex flex-col gap-1.5">
              {butlerId && (
                <button
                  onClick={() => {
                    onOpenBot(butlerId)
                    onClose()
                  }}
                  className="flex items-center gap-2.5 rounded-md bg-surface p-2 text-left shadow-card"
                >
                  <ButlerAvatar botId={butlerId} bots={bots} />
                  <span className="min-w-0">
                    <span className="block text-sm leading-tight font-semibold">{words.settings.butler}</span>
                    <span className="mt-0.5 block truncate text-xs text-soft">{words.settings.butlerHint}</span>
                  </span>
                </button>
              )}
              <button
                onClick={() => setRemoving(true)}
                className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-left text-sm text-soft"
              >
                <Icon name="unlink" size={14} />
                {words.uninstall.confirm}
              </button>
            </div>
          </aside>
          <main className="flex min-h-0 min-w-0 flex-col">
            {tab === 'home' && <HomeTab platform={platform} bots={bots} go={setTab} onOpenBot={onOpenBot} />}
            {tab === 'directory' && <DirectoryTab platform={platform} />}
            {tab === 'board' && (
              <BoardTab bridge={bridge} platform={platform} bots={bots} go={setTab} onOpenBot={onOpenBot} />
            )}
            {tab === 'flows' && (
              <FlowsTab
                bridge={bridge}
                platform={platform}
                bots={bots}
                flowsOf={(botId) => threadOf(botId).panel.flows}
              />
            )}
            {tab === 'exposure' && (
              <ExposureTab
                platform={platform}
                bots={bots}
                bioOf={(botId) => threadOf(botId).panel.duty.purpose}
                mainBotId={mainBotIdOf(bots)}
              />
            )}
          </main>
        </div>
      )}
      {removing && (
        <AnimatePresence>
          <ConfirmDialog
            title={words.uninstall.title}
            body={words.uninstall.body}
            confirmLabel={words.uninstall.confirm}
            onConfirm={() => {
              setRemoving(false)
              platform.dispatch({ kind: 'platform-read' })
              void platform.uninstall()
            }}
            onClose={() => setRemoving(false)}
          />
        </AnimatePresence>
      )}
    </Dialog>
  )
}

const mainBotIdOf = (bots: Bot[]) => bots[0]?.id ?? 'chief'

const connectionLabel = (kind: string) => {
  const words = strings().platform.connection
  const labels: Record<string, string> = {
    off: words.off,
    connecting: words.connecting,
    online: words.online,
    awaiting: words.awaiting,
    error: words.offlineRetry,
  }
  return labels[kind] ?? words.off
}

function ButlerAvatar({ botId, bots }: { botId: string; bots: Bot[] }) {
  const bot = bots.find((candidate) => candidate.id === botId)
  if (!bot) return <span className="size-6 shrink-0 rounded-md bg-bubble" />
  return <BotAvatar bot={bot} size={24} />
}

function InstallIntro({ onInstall }: { onInstall: () => Promise<void> }) {
  const words = strings().platform.install
  const [flash, say] = useFlash<string>()
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 py-16 text-center">
      <p className="max-w-110 text-md text-soft">{words.intro}</p>
      <button
        onClick={() => onInstall().catch((cause) => say(cause instanceof Error ? cause.message : String(cause)))}
        className="rounded-full bg-ink px-6 py-2 text-sm font-medium text-white active:scale-99"
      >
        {words.add}
      </button>
      {flash && <p className="max-w-90 text-sm text-danger">{flash}</p>}
    </div>
  )
}
