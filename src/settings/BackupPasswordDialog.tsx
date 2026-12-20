import { type FormEvent, useState } from 'react'
import { BackupPassword } from '../../shared/backup'
import type { AppBridge } from '../../shared/bridge'
import { strings } from '../../shared/strings'
import { ipcErrorMessage } from '../ipcErrorMessage'
import { PrimaryButton } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { IconButton } from '../ui/IconButton'
import { FormField } from './FormField'

interface Props {
  bridge: Pick<AppBridge, 'changeBackupPassword'>
  onDone: () => void
  onClose: () => void
}

/** Changing the backup password: the backups stay as they are, only the key that opens them is sealed again. */
export function BackupPasswordDialog({ bridge, onDone, onClose }: Props) {
  const words = strings().backup.password
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [isPending, setIsPending] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (isPending) return
    if (!BackupPassword.safeParse(next).success) return setError(words.tooShort)
    if (again !== next) return setError(words.mismatch)
    setIsPending(true)
    setError('')
    try {
      await bridge.changeBackupPassword(current, next)
      onDone()
    } catch (failure) {
      setError(ipcErrorMessage(failure))
      setIsPending(false)
    }
  }

  return (
    <Dialog labelledBy="backup-password-title" onClose={onClose} className="w-[400px] rounded-2xl bg-canvas">
      <form onSubmit={submit} className="flex flex-col">
        <header className="flex items-center gap-2.5 pt-4 pr-3 pl-5">
          <h2 id="backup-password-title" className="flex-1 text-lg font-semibold">
            {words.changeTitle}
          </h2>
          <IconButton icon="close" label={strings().backup.form.close} onClick={onClose} />
        </header>
        <div className="flex flex-col gap-3.5 px-5 pt-3">
          <p className="rounded-md bg-bubble px-3 py-2.5 text-xs leading-relaxed text-soft">{words.changeIntro}</p>
          <FormField
            id="backup-password-current"
            label={words.current}
            type="password"
            autoFocus
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
          />
          <FormField
            id="backup-password-next"
            label={words.next}
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(event) => setNext(event.target.value)}
            placeholder={words.atLeast}
          />
          <FormField
            id="backup-password-again"
            label={words.again}
            type="password"
            autoComplete="new-password"
            value={again}
            onChange={(event) => setAgain(event.target.value)}
          />
        </div>
        <footer className="flex flex-wrap items-center justify-end gap-2 px-5 py-4">
          <p role="alert" className="basis-full text-sm text-danger empty:hidden">
            {error}
          </p>
          <PrimaryButton type="submit" disabled={isPending || current === '' || next === ''}>
            {words.save}
          </PrimaryButton>
        </footer>
      </form>
    </Dialog>
  )
}
