import { useState } from 'react'
import { strings } from '../../shared/strings'
import { ipcErrorMessage } from '../ipcErrorMessage'
import { useTasks } from '../TasksContext'
import { PrimaryButton } from '../ui/Button'

interface Props {
  botId: string
  taskId: string
  revision: number
  text: string
  label: string
  onSent?: () => void
}

export function AmendTaskButton({ botId, taskId, revision, text, label, onSent }: Props) {
  const { amend } = useTasks()
  const [error, setError] = useState('')
  const [isSending, setIsSending] = useState(false)
  if (!amend) return <span className="text-sm text-muted">{strings().task.amendments.desktop}</span>
  const send = async () => {
    setError('')
    setIsSending(true)
    try {
      await amend(botId, taskId, text.trim(), revision)
      onSent?.()
    } catch (error) {
      setError(ipcErrorMessage(error))
    } finally {
      setIsSending(false)
    }
  }
  return (
    <>
      {error && (
        <span role="alert" className="min-w-0 text-sm wrap-anywhere text-danger">
          {error}
        </span>
      )}
      <PrimaryButton disabled={isSending || !text.trim()} onClick={send}>
        {label}
      </PrimaryButton>
    </>
  )
}
