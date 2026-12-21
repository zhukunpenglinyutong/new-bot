import { AnimatePresence } from 'motion/react'
import { type FormEvent, type ReactNode, useState } from 'react'
import type { ModelServicesView } from '../../shared/modelServices'
import { strings } from '../../shared/strings'
import { ipcErrorMessage } from '../ipcErrorMessage'
import { Button, PrimaryButton } from '../ui/Button'
import { ConfirmDialog } from '../ui/ConfirmDialog'

interface Props {
  children: ReactNode
  submitLabel: string
  canSubmit: boolean
  isPending: boolean
  onPendingChange: (pending: boolean) => void
  onSave: () => Promise<ModelServicesView>
  onDone: (services: ModelServicesView) => void
  onClose: () => void
  connection: { name: string; usedFor: string[]; onDisconnect: () => Promise<ModelServicesView> } | null
}

export function ConnectionForm({
  children,
  submitLabel,
  canSubmit,
  isPending,
  onPendingChange,
  onSave,
  onDone,
  onClose,
  connection,
}: Props) {
  const words = strings().models.account
  const [isConfirmingRemove, setIsConfirmingRemove] = useState(false)
  const [error, setError] = useState('')

  const run = async (request: () => Promise<ModelServicesView>) => {
    if (isPending) return
    onPendingChange(true)
    setError('')
    try {
      onDone(await request())
    } catch (failure) {
      setError(ipcErrorMessage(failure))
      onPendingChange(false)
    }
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (canSubmit) void run(onSave)
  }

  return (
    <form onSubmit={submit}>
      <fieldset disabled={isPending} className="flex min-w-0 flex-col">
        {children}
        <footer className="flex flex-wrap items-center justify-end gap-2 px-5 py-4">
          <p role="alert" className="basis-full text-sm wrap-anywhere text-danger empty:hidden">
            {error}
          </p>
          {connection && (
            <button
              type="button"
              onClick={() => setIsConfirmingRemove(true)}
              className="mr-auto -ml-2.5 h-8 rounded-md px-2.5 text-sm text-danger"
            >
              {words.disconnect}
            </button>
          )}
          <Button onClick={onClose}>{words.cancel}</Button>
          <PrimaryButton type="submit" disabled={!canSubmit || isPending}>
            {isPending ? words.checking : submitLabel}
          </PrimaryButton>
        </footer>
      </fieldset>
      <AnimatePresence>
        {isConfirmingRemove && connection && (
          <ConfirmDialog
            title={words.disconnectTitle(connection.name)}
            body={words.disconnectWarning(connection.usedFor)}
            confirmLabel={words.disconnect}
            onConfirm={() => void run(connection.onDisconnect)}
            onClose={() => setIsConfirmingRemove(false)}
          />
        )}
      </AnimatePresence>
    </form>
  )
}
