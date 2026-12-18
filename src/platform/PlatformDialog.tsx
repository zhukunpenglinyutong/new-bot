import { AnimatePresence } from 'motion/react'
import { useState } from 'react'
import type { Bot } from '../../shared/bot'
import { strings } from '../../shared/strings'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { useFlash } from '../ui/useFlash'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { AdmissionWizard } from './AdmissionWizard'
import { HomeTab } from './HomeTab'
import { UserAvatar } from './UserAvatar'
import type { PlatformHandle } from './usePlatform'

interface Props {
  platform: PlatformHandle
  bots: Bot[]
  bioOf: (botId: string) => string
  hasModel: boolean
  onClose: () => void
}

/** 平台对话框：装插件的入口、准入向导和连接设置（平台域的其余页签随各自的功能进来）。 */
export function PlatformDialog({ platform, bots, bioOf, hasModel, onClose }: Props) {
  const words = strings().platform
  const view = platform.state.view
  const [removing, setRemoving] = useState(false)
  const online = view?.connection.kind === 'online'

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
          bioOf={bioOf}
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
            <div className="mt-auto flex flex-col gap-1.5">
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
            <HomeTab platform={platform} />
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
