import { useState } from 'react'
import { MODEL_PROTOCOLS, type ModelProtocol } from '../../shared/modelServices'
import { strings } from '../../shared/strings'
import { Button, PrimaryButton } from '../ui/Button'
import { Dialog } from '../ui/Dialog'

interface Props {
  name: string
  baseURL: string
  protocol: ModelProtocol
  models: string[]
  preferred?: string
  isPending: boolean
  onSend: (model: string) => void
  onClose: () => void
}

export function TestAccountDialog({ name, baseURL, protocol, models, preferred, isPending, onSend, onClose }: Props) {
  const words = strings().models.account
  const [model, setModel] = useState(preferred && models.includes(preferred) ? preferred : models[0])
  const endpoint = MODEL_PROTOCOLS[protocol]
  return (
    <Dialog
      labelledBy="test-account-title"
      onClose={() => {
        if (!isPending) onClose()
      }}
      className="w-[420px] rounded-2xl bg-canvas p-5"
    >
      <h2 id="test-account-title" className="text-lg font-semibold">
        {words.test}
      </h2>
      <p className="mt-3 truncate text-md">
        {name} · {endpoint.name}
      </p>
      <p className="mt-1 font-mono text-xs text-muted wrap-anywhere">
        {baseURL}
        {endpoint.path}
      </p>
      <div className="mt-4 flex flex-col gap-1.5">
        <label htmlFor="test-model" className="text-sm text-soft">
          {words.testModel}
        </label>
        <select
          id="test-model"
          value={model}
          onChange={(event) => setModel(event.target.value)}
          disabled={isPending}
          className="h-9 w-full rounded-md border border-line bg-surface px-3 font-mono text-sm"
        >
          {models.map((id) => (
            <option key={id} value={id}>
              {id}
            </option>
          ))}
        </select>
      </div>
      <p className="mt-3 text-sm text-soft">{words.testHint}</p>
      <footer className="mt-4 flex justify-end gap-2">
        <Button onClick={onClose} disabled={isPending}>
          {words.cancel}
        </Button>
        <PrimaryButton onClick={() => onSend(model)} disabled={isPending}>
          {isPending ? words.testing : words.sendTest}
        </PrimaryButton>
      </footer>
    </Dialog>
  )
}
