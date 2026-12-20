import { type FormEvent, useState } from 'react'
import { BackupPassword, type BackupTargetInput } from '../../shared/backup'
import type { AppBridge } from '../../shared/bridge'
import { strings } from '../../shared/strings'
import { ipcErrorMessage } from '../ipcErrorMessage'
import { PrimaryButton } from '../ui/Button'
import { IconButton } from '../ui/IconButton'
import { FormField } from './FormField'

interface Props {
  input: BackupTargetInput // the place it is for, already connected once
  isNew: boolean // true: there is no backup password yet, so this sets one
  bridge: Pick<AppBridge, 'saveBackupTarget'>
  onBack: () => void
  onDone: () => void
  onClose: () => void
}

/** The last step of adding the first cloud place: set the backup password, or enter the one its backups were made with. */
export function BackupPasswordStep({ input, isNew, bridge, onBack, onDone, onClose }: Props) {
  const words = strings().backup.password
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [isRemembered, setIsRemembered] = useState(false)
  const [isPending, setIsPending] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (isPending) return
    if (!BackupPassword.safeParse(password).success) return setError(words.tooShort)
    if (isNew && again !== password) return setError(words.mismatch)
    if (isNew && !isRemembered) return setError(words.notRemembered)
    setIsPending(true)
    setError('')
    try {
      const saved = await bridge.saveBackupTarget(input, password)
      if (saved.kind === 'saved') return onDone()
      setError(strings().backup.errors.wrongPassword)
    } catch (failure) {
      setError(ipcErrorMessage(failure))
    }
    setIsPending(false)
  }

  return (
    <form onSubmit={submit} className="flex flex-col">
      <header className="flex items-center gap-2.5 pt-4 pr-3 pl-5">
        <IconButton icon="arrowLeft" label={strings().backup.form.back} onClick={onBack} className="-ml-2.5" />
        <h2 id="backup-target-title" className="min-w-0 flex-1 truncate text-lg font-semibold">
          {isNew ? words.newTitle : words.existingTitle}
        </h2>
        <IconButton icon="close" label={strings().backup.form.close} onClick={onClose} />
      </header>
      <div className="flex flex-col gap-3.5 px-5 pt-3">
        <p className="rounded-md bg-bubble px-3 py-2.5 text-xs leading-relaxed text-soft">
          {isNew ? words.newIntro : words.existingIntro}
        </p>
        <FormField
          id="backup-password"
          label={words.password}
          type="password"
          autoFocus
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder={isNew ? words.atLeast : ''}
        />
        {isNew && (
          <>
            <FormField
              id="backup-password-again"
              label={words.again}
              type="password"
              autoComplete="new-password"
              value={again}
              onChange={(event) => setAgain(event.target.value)}
            />
            <label className="flex items-start gap-2 text-sm text-soft">
              <input
                type="checkbox"
                checked={isRemembered}
                onChange={(event) => setIsRemembered(event.target.checked)}
                className="mt-1 accent-ink"
              />
              {words.remembered}
            </label>
          </>
        )}
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2 px-5 py-4">
        <p role="alert" className="basis-full text-sm text-danger empty:hidden">
          {error}
        </p>
        <PrimaryButton type="submit" disabled={isPending || password === ''}>
          {isPending ? strings().backup.form.connecting : isNew ? words.start : words.confirm}
        </PrimaryButton>
      </footer>
    </form>
  )
}
