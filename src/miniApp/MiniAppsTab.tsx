import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import type { TaskView } from '../../shared/bridge'
import {
  isBeingChanged,
  latestVersion,
  matchesMiniAppRevision,
  type MiniApp,
  type MiniAppRevision,
  miniAppRevision,
  miniAppUpdatedAt,
} from '../../shared/miniApp'
import { dateLabel } from '../timeLabel'
import { PanelAddRow } from '../bot/PanelCard'
import { ipcErrorMessage } from '../ipcErrorMessage'
import { useNavigation } from '../NavigationContext'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { IconButton } from '../ui/IconButton'
import { useFlash } from '../ui/useFlash'
import { useNow } from '../ui/useNow'
import type { Run } from './miniAppRuns'
import { MiniAppThumb } from './MiniAppThumb'
import { MiniAppTile } from './MiniAppTile'
import { runStatus } from './runStatus'
import { strings } from '../../shared/strings'

const MAKE_TEXT = strings().miniApp.tab.makeStarter
const STATUS_REFRESH_MS = 15_000

interface Props {
  miniApps: MiniApp[]
  runs: Run[] // of this bot's mini apps that have been opened
  tasks: TaskView[] // its recent tasks: an unfinished one with a mini app is changing it
  onDelete: (app: MiniApp) => Promise<void>
  thumbUrl: (app: MiniApp) => string
  onFill: (text: string) => void // puts a message in the box for the user to finish and send
}

export function MiniAppsTab({ miniApps, runs, tasks, onDelete, thumbUrl, onFill }: Props) {
  const words = strings().miniApp.tab
  const windowWords = strings().miniApp.window
  const { openMiniApp } = useNavigation()
  const [deleting, setDeleting] = useState<{ id: string; revision: MiniAppRevision } | null>(null)
  const confirming =
    deleting && miniApps.find((app) => app.id === deleting.id && matchesMiniAppRevision(app, deleting.revision))
  const [failure, flash] = useFlash<string>()
  const now = useNow(STATUS_REFRESH_MS)
  return (
    <>
      <p className="pt-3.5 pb-2.5 text-sm text-muted">{words.intro}</p>
      {miniApps.length > 0 && (
        <ul aria-label={words.list} className="grid grid-cols-2 gap-2.5">
          {miniApps.map((app) => {
            const latest = latestVersion(app)
            const run = runs.find((candidate) => candidate.miniAppId === app.id)
            const status = run && runStatus(run, latest.version, now)
            const isEditing = isBeingChanged(app.id, tasks)
            return (
              <li
                key={app.id}
                className="relative overflow-hidden rounded-lg bg-surface shadow-ring has-[button:active]:scale-97"
              >
                <MiniAppThumb src={thumbUrl(app)} height={100} />
                <button
                  type="button"
                  onClick={(event) => openMiniApp(app.id, event.currentTarget)}
                  className="flex w-full flex-col gap-0.5 border-t border-line px-2.5 pt-2 pb-2.5 text-left after:absolute after:inset-0 active:scale-none"
                >
                  <span className="flex items-center gap-1.5">
                    <MiniAppTile app={app} size={20} />
                    <span className="min-w-0 flex-1 truncate text-md font-semibold">{app.name}</span>
                    <span className="shrink-0 rounded-sm bg-bubble px-1 text-xs font-semibold text-soft tabular-nums">
                      v{latest.version}
                    </span>
                  </span>
                  <small
                    data-status={isEditing ? 'editing' : status?.kind}
                    className="truncate text-xs text-muted data-[status=editing]:text-accent data-[status=update]:text-accent"
                  >
                    {isEditing ? words.changing : (status?.text ?? words.updated(dateLabel(miniAppUpdatedAt(app))))}
                  </small>
                </button>
                <IconButton
                  icon="trash"
                  iconSize={18}
                  label={words.deleteApp(app.name)}
                  variant="raised"
                  className="absolute top-1.5 right-1.5 z-1"
                  onClick={() => setDeleting({ id: app.id, revision: miniAppRevision(app) })}
                />
              </li>
            )
          })}
        </ul>
      )}
      <PanelAddRow title={words.make} hint={words.makeHint} onClick={() => onFill(MAKE_TEXT)} />
      <AnimatePresence>
        {confirming && (
          <ConfirmDialog
            title={windowWords.deleteTitle(confirming.name)}
            body={windowWords.deleteBody}
            confirmLabel={windowWords.delete}
            onConfirm={() =>
              onDelete(confirming).catch((error) => flash(windowWords.deleteFailed(ipcErrorMessage(error))))
            }
            onClose={() => setDeleting(null)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {failure && (
          <motion.p
            role="alert"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none sticky bottom-2 z-10 rounded-md bg-ink/90 px-3 py-2 text-center text-sm wrap-anywhere text-canvas"
          >
            {failure}
          </motion.p>
        )}
      </AnimatePresence>
    </>
  )
}
