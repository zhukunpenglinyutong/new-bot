import { AnimatePresence } from 'motion/react'
import { type FormEvent, useState } from 'react'
import { APP_SLUG } from '../../shared/appIdentity'
import { BACKUP_PROVIDERS, type BackupProviderId, BackupTargetInput, type BackupTargetView } from '../../shared/backup'
import type { AppBridge } from '../../shared/bridge'
import { strings } from '../../shared/strings'
import { ipcErrorMessage } from '../ipcErrorMessage'
import { timeLabel } from '../timeLabel'
import { Button, PrimaryButton } from '../ui/Button'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { BackupLogo } from './BackupLogo'
import { failureLabel, targetLabel } from './backupLabels'
import { FormField } from './FormField'

interface Props {
  provider: BackupProviderId
  target: BackupTargetView | null // null: connecting a new one
  draft: BackupTargetInput | null // what was filled in before stepping on to the password and back
  bridge: Pick<AppBridge, 'saveBackupTarget' | 'removeBackupTarget' | 'pauseBackupTarget'>
  onBack: (() => void) | null
  onNeedsPassword: (input: BackupTargetInput, isNew: boolean) => void
  onDone: () => void
  onClose: () => void
}

/** How to reach one cloud place. Saving connects first and keeps nothing that does not work. */
export function BackupTargetForm({ provider, target, draft, bridge, onBack, onNeedsPassword, onDone, onClose }: Props) {
  const words = strings().backup.form
  const known = BACKUP_PROVIDERS[provider]
  const start = draft?.connection ?? target?.connection ?? null
  const [url, setUrl] = useState(start?.kind === 'webdav' ? start.url : known.kind === 'webdav' ? known.url : '')
  const [account, setAccount] = useState(
    start?.kind === 'webdav' ? start.username : start?.kind === 'object-storage' ? start.accessKeyId : '',
  )
  const [region, setRegion] = useState(
    start?.kind === 'object-storage' ? start.region : known.kind === 'object-storage' ? (known.regions[0] ?? '') : '',
  )
  const [bucket, setBucket] = useState(start?.kind === 'object-storage' ? start.bucket : '')
  const [folder, setFolder] = useState(start?.folder ?? (known.kind === 'webdav' ? known.folder : APP_SLUG))
  const [secret, setSecret] = useState(draft?.secret ?? '')
  const [isSecretShown, setIsSecretShown] = useState(false)
  const [isPending, setIsPending] = useState(false)
  const [error, setError] = useState('')
  const [isConfirmingRemove, setIsConfirmingRemove] = useState(false)

  const input = {
    id: target?.id ?? null,
    provider,
    secret,
    connection:
      known.kind === 'webdav'
        ? { kind: 'webdav' as const, url: url.trim(), username: account.trim(), folder: folder.trim() }
        : {
            kind: 'object-storage' as const,
            region,
            bucket: bucket.trim(),
            accessKeyId: account.trim(),
            folder: folder.trim(),
          },
  }
  const isComplete =
    account.trim() !== '' &&
    (target !== null || secret !== '') &&
    (known.kind === 'webdav' ? url.trim() !== '' : bucket.trim() !== '')

  const run = async (request: () => Promise<unknown>) => {
    setIsPending(true)
    setError('')
    try {
      await request()
      onDone()
    } catch (failure) {
      setError(ipcErrorMessage(failure))
      setIsPending(false)
    }
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!isComplete || isPending) return
    const parsed = BackupTargetInput.safeParse(input)
    if (!parsed.success) return setError(invalidReason(parsed.error.issues.map((issue) => issue.path.join('.'))))
    setIsPending(true)
    setError('')
    try {
      const saved = await bridge.saveBackupTarget(parsed.data, null)
      if (saved.kind === 'needs-password') return onNeedsPassword(parsed.data, saved.isNew)
      onDone()
    } catch (failure) {
      setError(ipcErrorMessage(failure))
      setIsPending(false)
    }
  }

  const name = strings().backup.providers[provider].name
  const secretLabel =
    provider === 'jianguoyun'
      ? words.appPassword
      : provider === 'tencent'
        ? words.secretKey
        : known.kind === 'webdav'
          ? words.password
          : words.secretAccessKey
  const accountLabel =
    known.kind === 'webdav' ? words.username : provider === 'tencent' ? words.secretId : words.accessKeyId

  return (
    <form onSubmit={submit} className="flex flex-col">
      <header className="flex items-center gap-2.5 pt-4 pr-3 pl-5">
        {onBack && <IconButton icon="arrowLeft" label={words.back} onClick={onBack} className="-ml-2.5" />}
        <BackupLogo provider={provider} size={28} />
        <h2 id="backup-target-title" className="min-w-0 flex-1 truncate text-lg font-semibold">
          {name}
        </h2>
        <IconButton icon="close" label={words.close} onClick={onClose} />
      </header>
      {target && (
        <p className="px-5 pt-1 text-sm text-muted">
          {targetLabel(target)}
          {target.status.lastAt !== null && ` · ${words.lastAt(timeLabel(target.status.lastAt))}`}
        </p>
      )}
      <div className="flex flex-col gap-3.5 px-5 pt-3">
        {target?.status.failure && (
          <p className="rounded-md bg-danger/10 px-3 py-2.5 text-xs leading-relaxed text-danger">
            {failureLabel(target.status.failure)}
          </p>
        )}
        <p className="rounded-md bg-bubble px-3 py-2.5 text-xs leading-relaxed text-soft">
          {strings().backup.providers[provider].tip}
        </p>
        {known.kind === 'webdav' ? (
          <FormField
            id="backup-url"
            label={words.address}
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder={words.addressExample}
            autoFocus={!url}
          />
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="backup-region" className="text-sm text-soft">
                {words.region}
              </label>
              <span className="relative">
                <select
                  id="backup-region"
                  value={region}
                  onChange={(event) => setRegion(event.target.value)}
                  className="h-9 w-full appearance-none rounded-md border border-line bg-surface pr-8 pl-3 text-sm text-ink outline-none"
                >
                  {known.regions.map((id) => (
                    <option key={id} value={id}>
                      {words.regionName(strings().backup.regions[id] ?? id, id)}
                    </option>
                  ))}
                </select>
                <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-muted">
                  <Icon name="down" size={14} />
                </span>
              </span>
            </div>
            <FormField
              id="backup-bucket"
              label={words.bucket}
              value={bucket}
              onChange={(event) => setBucket(event.target.value)}
              autoFocus={!bucket}
            />
          </div>
        )}
        <FormField
          id="backup-account"
          label={accountLabel}
          value={account}
          onChange={(event) => setAccount(event.target.value)}
          placeholder={known.kind === 'webdav' ? words.usernameHint : ''}
          autoFocus={known.kind === 'webdav' && url !== '' && account === ''}
        />
        <FormField
          id="backup-secret"
          label={secretLabel}
          type={isSecretShown ? 'text' : 'password'}
          autoComplete="off"
          value={secret}
          onChange={(event) => setSecret(event.target.value)}
          placeholder={target ? words.secretKept : ''}
        >
          <button
            type="button"
            onClick={() => setIsSecretShown((isShown) => !isShown)}
            aria-label={isSecretShown ? words.hideSecret : words.showSecret}
            className="absolute inset-y-0 right-1 my-auto grid size-7 place-items-center rounded-sm text-muted"
          >
            <Icon name={isSecretShown ? 'eyeOff' : 'eye'} size={16} />
          </button>
        </FormField>
        <FormField
          id="backup-folder"
          label={known.kind === 'webdav' ? words.folder : words.prefix}
          value={folder}
          onChange={(event) => setFolder(event.target.value)}
        />
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2 px-5 py-4">
        <p role="alert" className="basis-full text-sm text-danger empty:hidden">
          {error}
        </p>
        {target && (
          <>
            <button
              type="button"
              onClick={() => setIsConfirmingRemove(true)}
              className="mr-auto -ml-2.5 h-8 rounded-md px-2.5 text-sm text-danger"
            >
              {words.remove}
            </button>
            <Button
              disabled={isPending}
              onClick={() => run(() => bridge.pauseBackupTarget(target.id, !target.isPaused))}
            >
              {target.isPaused ? words.resume : words.pause}
            </Button>
          </>
        )}
        <PrimaryButton type="submit" disabled={!isComplete || isPending}>
          {isPending ? words.connecting : target ? words.save : words.connect}
        </PrimaryButton>
      </footer>
      <AnimatePresence>
        {isConfirmingRemove && target && (
          <ConfirmDialog
            title={words.removeTitle(name)}
            body={words.removeBody(name)}
            confirmLabel={words.remove}
            onConfirm={() => void run(() => bridge.removeBackupTarget(target.id))}
            onClose={() => setIsConfirmingRemove(false)}
          />
        )}
      </AnimatePresence>
    </form>
  )
}

/** What to fix, from the fields the input failed on. */
function invalidReason(paths: string[]): string {
  const words = strings().backup.form
  if (paths.includes('connection.url')) return words.badUrl
  if (paths.includes('connection.bucket')) return words.badBucket
  return words.badFolder
}
