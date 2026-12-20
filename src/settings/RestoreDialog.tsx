import { useState } from 'react'
import { type BackupSnapshotView, type BackupView, LOCAL_BACKUP } from '../../shared/backup'
import type { AppBridge } from '../../shared/bridge'
import { strings } from '../../shared/strings'
import { ipcErrorMessage, type Loaded, settle } from '../ipcErrorMessage'
import { dateTimeLabel, timeLabel } from '../timeLabel'
import { PrimaryButton } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { Segmented } from '../ui/Segmented'
import { useReadOnMount } from '../ui/useReadOnMount'
import { sizeLabel } from './backupLabels'
import { DialogPages } from './DialogPages'

interface Props {
  backup: BackupView
  bridge: Pick<AppBridge, 'backupSnapshots' | 'restoreBackup'>
  onClose: () => void
}

/** 从备份恢复: the days each place holds, then the one picked replaces the data and the app restarts. */
export function RestoreDialog({ backup, bridge, onClose }: Props) {
  const words = strings().backup.restore
  const [source, setSource] = useState(LOCAL_BACKUP)
  const [snapshots, setSnapshots] = useState<Record<string, Loaded<BackupSnapshotView[]>>>({})
  const [chosen, setChosen] = useState<BackupSnapshotView | null>(null)
  const [error, setError] = useState('')
  const [isStarting, setIsStarting] = useState(false)

  const keep = (id: string) => (loaded: Loaded<BackupSnapshotView[]>) =>
    setSnapshots((current) => ({ ...current, [id]: loaded }))
  const load = (id: string) => settle(bridge.backupSnapshots(id)).then(keep(id))
  useReadOnMount(
    () => settle(bridge.backupSnapshots(LOCAL_BACKUP)),
    keep(LOCAL_BACKUP),
    (failure) => keep(LOCAL_BACKUP)({ kind: 'failed', message: ipcErrorMessage(failure) }),
  )
  const sources = [
    { id: LOCAL_BACKUP, label: strings().backup.page.local },
    ...backup.targets.map((target) => ({ id: target.id, label: strings().backup.providers[target.provider].name })),
  ]
  const restoring = backup.progress?.kind === 'restore' ? backup.progress : null

  const restore = async (snapshot: BackupSnapshotView) => {
    setIsStarting(true)
    setError('')
    try {
      await bridge.restoreBackup(source, snapshot.id) // on success the app restarts
    } catch (failure) {
      setError(ipcErrorMessage(failure))
      setIsStarting(false)
    }
  }

  const page = restoring ? 'restoring' : chosen ? 'confirm' : 'list'
  return (
    <Dialog labelledBy="restore-title" onClose={onClose} className="w-[440px] rounded-2xl bg-canvas">
      <DialogPages page={page} side={page === 'list' ? 'left' : 'right'}>
        <header className="flex items-center gap-2.5 pt-4 pr-3 pl-5">
          {page === 'confirm' && (
            <IconButton
              icon="arrowLeft"
              label={strings().backup.form.back}
              onClick={() => setChosen(null)}
              className="-ml-2.5"
            />
          )}
          <h2 id="restore-title" className="min-w-0 flex-1 truncate text-lg font-semibold">
            {chosen && page === 'confirm' ? words.confirmTitle(dateTimeLabel(chosen.at)) : words.title}
          </h2>
          <IconButton icon="close" label={strings().backup.form.close} onClick={onClose} />
        </header>
        {page === 'list' && (
          <>
            {sources.length > 1 && (
              <div className="px-5 pt-3">
                <Segmented
                  label={words.sources}
                  options={sources}
                  value={source}
                  onChange={(id) => {
                    setSource(id)
                    if (!snapshots[id]) void load(id)
                  }}
                />
              </div>
            )}
            <SnapshotList loaded={snapshots[source]} onPick={setChosen} />
            <p className="px-5 pt-1 pb-4 text-xs text-muted">{words.elsewhere}</p>
          </>
        )}
        {page === 'confirm' && (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              if (chosen && !isStarting) void restore(chosen)
            }}
          >
            <div className="flex flex-col gap-2.5 px-5 pt-3">
              <p className="rounded-md bg-bubble px-3 py-2.5 text-xs leading-relaxed text-soft">{words.confirmBody}</p>
              {source !== LOCAL_BACKUP && (
                <p className="rounded-md bg-bubble px-3 py-2.5 text-xs leading-relaxed text-soft">
                  {words.keysNotIncluded}
                </p>
              )}
            </div>
            <footer className="flex flex-wrap items-center justify-end gap-2 px-5 py-4">
              <p role="alert" className="basis-full text-sm text-danger empty:hidden">
                {error}
              </p>
              <PrimaryButton type="submit" disabled={isStarting}>
                {words.restore}
              </PrimaryButton>
            </footer>
          </form>
        )}
        {restoring && (
          <div role="status" className="px-5 pt-6 pb-7">
            <p className="text-md">
              {restoring.step === 'download' ? words.downloading(restoring.percent) : words.replacing}
            </p>
            <span className="mt-3 block h-1.5 overflow-hidden rounded-full bg-bubble">
              <span
                className="block h-full rounded-full bg-accent transition-[width]"
                style={{ width: `${restoring.percent}%` }}
              />
            </span>
            <p className="mt-2 text-xs text-muted">{words.wait}</p>
          </div>
        )}
      </DialogPages>
    </Dialog>
  )
}

function SnapshotList({
  loaded,
  onPick,
}: {
  loaded: Loaded<BackupSnapshotView[]> | undefined
  onPick: (snapshot: BackupSnapshotView) => void
}) {
  if (!loaded) return <p className="px-5 py-6 text-center text-sm text-muted">{strings().backup.restore.loading}</p>
  if (loaded.kind === 'failed') return <p className="px-5 py-6 text-sm text-danger">{loaded.message}</p>
  if (loaded.value.length === 0)
    return <p className="px-5 py-6 text-center text-sm text-muted">{strings().backup.errors.noBackups}</p>
  const isFromSeveral = loaded.value.some((snapshot) => snapshot.computer !== null)
  return (
    <ul className="max-h-[360px] overflow-y-auto px-3 pt-2 pb-1">
      {loaded.value.map((snapshot) => (
        <li key={snapshot.id}>
          <button
            type="button"
            onClick={() => onPick(snapshot)}
            className="flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left"
          >
            <span className="min-w-0 flex-1 truncate text-md">
              {timeLabel(snapshot.at)}
              {isFromSeveral && (
                <span className="ml-2 text-xs text-muted">
                  {snapshot.computer ?? strings().backup.restore.thisComputer}
                </span>
              )}
            </span>
            <span className="text-xs text-muted">{sizeLabel(snapshot.bytes)}</span>
            <span className="text-muted">
              <Icon name="chevron" size={16} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
