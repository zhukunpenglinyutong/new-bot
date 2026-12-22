import { AnimatePresence } from 'motion/react'
import { type FormEvent, type ReactNode, useState } from 'react'
import type { ModelServicesView } from '../../shared/modelServices'
import { strings } from '../../shared/strings'
import { ipcErrorMessage } from '../ipcErrorMessage'
import { Button, PrimaryButton } from '../ui/Button'
import { ConfirmDialog } from '../ui/ConfirmDialog'

interface ConnectionProps {
  isPending: boolean
  onPendingChange: (pending: boolean) => void
  onDone: (services: ModelServicesView) => void
}

type Request = () => Promise<ModelServicesView | void>

export function useConnection({ isPending, onPendingChange, onDone }: ConnectionProps) {
  const [error, setError] = useState('')

  const run = async (request: Request) => {
    if (isPending) return
    onPendingChange(true)
    setError('')
    try {
      const next = await request()
      if (next) return onDone(next)
    } catch (failure) {
      setError(ipcErrorMessage(failure))
    }
    onPendingChange(false)
  }
  return { error, run, clearError: () => setError('') }
}

interface Props {
  children: ReactNode
  action?: ReactNode
  submitLabel: string
  canSubmit: boolean
  error: string
  isPending: boolean
  onSave: () => void
  onClose: () => void
  connection: { name: string; warning: string; onDisconnect: () => void } | null
}

export function ConnectionForm({
  children,
  action,
  submitLabel,
  canSubmit,
  error,
  isPending,
  onSave,
  onClose,
  connection,
}: Props) {
  const words = strings().models.account
  const [isConfirmingRemove, setIsConfirmingRemove] = useState(false)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (canSubmit) onSave()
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
              className="-ml-2.5 h-8 rounded-md px-2.5 text-sm text-danger"
            >
              {words.disconnect}
            </button>
          )}
          {action}
          <span className="flex-1" />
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
            body={connection.warning}
            confirmLabel={words.disconnect}
            onConfirm={connection.onDisconnect}
            onClose={() => setIsConfirmingRemove(false)}
          />
        )}
      </AnimatePresence>
    </form>
  )
}
