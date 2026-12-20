import { AnimatePresence } from 'motion/react'
import { type ReactNode, useState } from 'react'
import { BACKUP_KEEP_DAYS, type BackupTargetView, type BackupView, LOCAL_BACKUP } from '../../shared/backup'
import type { AppBridge } from '../../shared/bridge'
import { strings } from '../../shared/strings'
import { ipcErrorMessage } from '../ipcErrorMessage'
import { timeLabel } from '../timeLabel'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { useFlash } from '../ui/useFlash'
import { BackupLogo } from './BackupLogo'
import { BackupPasswordDialog } from './BackupPasswordDialog'
import { BackupTargetDialog } from './BackupTargetDialog'
import { failureLabel, targetLabel } from './backupLabels'
import { SettingsRow, SettingsSection } from './SettingsSection'

type Bridge = Pick<
  AppBridge,
  | 'runBackup'
  | 'openBackupDir'
  | 'moveBackupDir'
  | 'saveBackupTarget'
  | 'removeBackupTarget'
  | 'pauseBackupTarget'
  | 'changeBackupPassword'
>

type Editing = { kind: 'add' } | { kind: 'edit'; target: BackupTargetView } | { kind: 'password' }

/** 自动备份 on the 数据 page: the day's backup to this computer and to each cloud place, and how each went. */
export function BackupSection({ bridge, backup }: { bridge: Bridge; backup: BackupView }) {
  const words = strings().backup.page
  const [editing, setEditing] = useState<Editing | null>(null)
  const [failure, setFailure] = useState('')
  const [flash, say] = useFlash<{ row: 'summary' | 'local' | 'password'; text: string }>()
  const isBusy = backup.progress !== null

  const act = async (action: () => Promise<unknown>, done?: { row: 'summary' | 'local'; text: string }) => {
    setFailure('')
    try {
      const result = await action()
      if (done && result !== null) say(done)
    } catch (error) {
      setFailure(ipcErrorMessage(error))
    }
  }

  return (
    <SettingsSection title={words.title}>
      <SettingsRow
        label={words.daily(BACKUP_KEEP_DAYS)}
        hint={<Summary backup={backup} flash={flash?.row === 'summary' ? flash.text : null} />}
      >
        <Button disabled={isBusy} onClick={() => act(bridge.runBackup, { row: 'summary', text: words.done })}>
          {words.backupNow}
        </Button>
      </SettingsRow>
      <div className="flex items-center gap-3 px-4 py-3">
        <BackupLogo provider={null} size={30} />
        <div className="min-w-0 flex-1">
          <p className="text-md">
            {words.local}
            {backup.local.lastAt !== null && (
              <span className="ml-1.5 text-xs text-muted">{words.lastAt(timeLabel(backup.local.lastAt))}</span>
            )}
          </p>
          <PlaceHint backup={backup} id={LOCAL_BACKUP} flash={flash?.row === 'local' ? flash.text : null}>
            <span className="break-all font-mono">{backup.localDir}</span>
          </PlaceHint>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button aria-label={words.openLabel} onClick={() => act(bridge.openBackupDir)}>
            {words.open}
          </Button>
          <Button
            aria-label={words.changeLabel}
            disabled={isBusy}
            onClick={() => act(bridge.moveBackupDir, { row: 'local', text: words.moved })}
          >
            {words.change}
          </Button>
        </div>
      </div>
      {backup.targets.map((target) => (
        <TargetRow
          key={target.id}
          backup={backup}
          target={target}
          onOpen={() => setEditing({ kind: 'edit', target })}
        />
      ))}
      <div className="p-1.5">
        <button
          type="button"
          onClick={() => setEditing({ kind: 'add' })}
          className="flex h-10 w-full items-center gap-2.5 rounded-md px-3 text-md text-soft"
        >
          <Icon name="plus" size={16} />
          {words.addTarget}
        </button>
      </div>
      {backup.targets.length > 0 && backup.hasPassword && (
        <SettingsRow
          label={words.password}
          hint={flash?.row === 'password' ? <span className="text-ink">{flash.text}</span> : words.passwordHint}
        >
          <Button onClick={() => setEditing({ kind: 'password' })}>{words.changePassword}</Button>
        </SettingsRow>
      )}
      {failure && (
        <p role="alert" className="px-5 py-3 text-sm text-danger">
          {failure}
        </p>
      )}
      <AnimatePresence>
        {(editing?.kind === 'add' || editing?.kind === 'edit') && (
          <BackupTargetDialog
            target={editing.kind === 'edit' ? editing.target : null}
            bridge={bridge}
            onClose={() => setEditing(null)}
          />
        )}
        {editing?.kind === 'password' && (
          <BackupPasswordDialog
            bridge={bridge}
            onDone={() => {
              setEditing(null)
              say({ row: 'password', text: words.passwordChanged })
            }}
            onClose={() => setEditing(null)}
          />
        )}
      </AnimatePresence>
    </SettingsSection>
  )
}

function Summary({ backup, flash }: { backup: BackupView; flash: string | null }) {
  const words = strings().backup.page
  const { progress } = backup
  if (progress?.kind === 'backup') {
    const percents = Object.values(progress.percents)
    const overall = percents.reduce((sum, percent) => sum + percent, 0) / (percents.length || 1)
    return (
      <>
        {words.running(percents.filter((percent) => percent === 100).length, percents.length)}
        <span className="mt-2 block h-1 w-64 overflow-hidden rounded-full bg-bubble">
          <span className="block h-full rounded-full bg-accent transition-[width]" style={{ width: `${overall}%` }} />
        </span>
      </>
    )
  }
  const failing = [
    ...(backup.local.failure ? [words.local] : []),
    ...backup.targets
      .filter((target) => !target.isPaused && target.status.failure)
      .map((target) => strings().backup.providers[target.provider].name),
  ]
  if (failing.length > 0) return <span className="text-danger">{words.failing(words.names(failing))}</span>
  if (flash) return <span className="text-ink">{flash}</span>
  if (backup.local.lastAt === null) return words.never
  const time = timeLabel(backup.local.lastAt)
  return backup.targets.length > 0 ? words.allOk(time) : words.lastAt(time)
}

/** Under a place's name: how far the backup running there is, or why the last one did not go through, or `children`. */
function PlaceHint({
  backup,
  id,
  flash,
  children,
}: {
  backup: BackupView
  id: string
  flash?: string | null
  children: ReactNode
}) {
  const words = strings().backup.page
  const percent = backup.progress?.kind === 'backup' ? backup.progress.percents[id] : undefined
  const status = id === LOCAL_BACKUP ? backup.local : backup.targets.find((target) => target.id === id)?.status
  const text = (() => {
    if (percent === 0) return words.queued
    if (percent !== undefined && percent < 100) return words.percent(percent)
    if (flash && percent === undefined) return <span className="text-ink">{flash}</span>
    if (status?.failure) return <span className="text-danger">{failureLabel(status.failure)}</span>
    if (percent === 100) return <span className="text-ink">{words.justNow}</span>
    return children
  })()
  return <span className="mt-0.5 block text-xs text-muted">{text}</span>
}

function TargetRow({ backup, target, onOpen }: { backup: BackupView; target: BackupTargetView; onOpen: () => void }) {
  const words = strings().backup.page
  const { lastAt } = target.status
  const state = target.isPaused ? 'paused' : target.status.failure ? 'failing' : 'ok'
  return (
    <div className="p-1.5">
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-3 rounded-md px-2.5 py-1.5 text-left"
      >
        <BackupLogo provider={target.provider} size={30} />
        <span className="min-w-0 flex-1">
          <span className="block text-md">{strings().backup.providers[target.provider].name}</span>
          <PlaceHint backup={backup} id={target.id}>
            {target.isPaused
              ? words.paused
              : `${targetLabel(target)} · ${lastAt === null ? words.neverHere : words.lastAt(timeLabel(lastAt))}`}
          </PlaceHint>
        </span>
        <span
          data-state={state}
          className="size-1.5 shrink-0 rounded-full bg-online data-[state=failing]:bg-danger data-[state=paused]:bg-muted"
        />
        <span className="text-muted">
          <Icon name="chevron" size={16} />
        </span>
      </button>
    </div>
  )
}
