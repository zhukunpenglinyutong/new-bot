import { useState } from 'react'
import type { AppBridge } from '../../shared/bridge'
import { type ModelServicesView, TAVILY_ENDPOINT, TavilyInput } from '../../shared/modelServices'
import { strings } from '../../shared/strings'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { ApiKeyField } from './ApiKeyField'
import { ConnectionForm, useConnection } from './ConnectionForm'
import { FormField } from './FormField'

export interface TavilyDraft extends TavilyInput {
  isAddressShown: boolean
}

interface Props {
  bridge: Pick<AppBridge, 'saveTavily' | 'removeTavily'>
  tavily: ModelServicesView['tavily']
  draft: TavilyDraft | undefined
  onDraftChange: (draft: TavilyDraft | undefined) => void
  isActive: boolean
  onDone: (services: ModelServicesView) => void
  onClose: () => void
}

const KEY_PAGE = 'https://app.tavily.com/'

export function TavilyDialog({ bridge, tavily, draft, onDraftChange, isActive, onDone, onClose }: Props) {
  const { account, page, tavily: words, useNames } = strings().models
  const fields = draft ?? {
    endpoint: tavily?.endpoint ?? TAVILY_ENDPOINT,
    apiKey: '',
    isAddressShown: tavily !== null && tavily.endpoint !== TAVILY_ENDPOINT,
  }
  const { endpoint, isAddressShown, apiKey } = fields
  const [isPending, setIsPending] = useState(false)
  const { run, error } = useConnection({
    isPending,
    onPendingChange: setIsPending,
    onDone: (next) => {
      onDraftChange(undefined)
      onDone(next)
    },
  })
  const canonicalEndpoint = TavilyInput.shape.endpoint.safeParse(endpoint).data
  const isOfficial = canonicalEndpoint === TAVILY_ENDPOINT
  const keyPlaceholder = !tavily
    ? account.pasteKey
    : canonicalEndpoint === tavily.endpoint
      ? words.keySaved(tavily.keyHint)
      : account.keyAgain

  const save = () => {
    const result = TavilyInput.safeParse({ endpoint, apiKey })
    if (!result.success) throw new Error(result.error.issues[0].message)
    return bridge.saveTavily(result.data)
  }
  const close = () => {
    if (!isPending) onClose()
  }
  const cancel = () => {
    onDraftChange(undefined)
    onClose()
  }

  return (
    <Dialog labelledBy="tavily-title" onClose={close} className="w-[420px] rounded-2xl bg-canvas">
      <ConnectionForm
        submitLabel={tavily ? account.save : account.connect}
        canSubmit={apiKey.trim() !== '' && endpoint.trim() !== ''}
        error={error}
        isPending={isPending}
        onSave={() => void run(save)}
        onClose={cancel}
        connection={
          tavily && {
            name: words.name,
            warning: words.disconnectWarning(isActive),
            onDisconnect: () => void run(() => bridge.removeTavily()),
          }
        }
      >
        <header className="flex items-center gap-2.5 pt-4 pr-3 pl-5">
          <Icon name="search" size={24} />
          <h2 id="tavily-title" className="flex-1 text-lg font-semibold">
            {tavily ? words.name : account.connectService(words.name)}
          </h2>
          <IconButton icon="close" label={account.close} onClick={cancel} />
        </header>
        <div className="flex flex-col gap-3.5 px-5 pt-3">
          {tavily && (
            <p className="text-sm text-muted">{isActive ? page.usedFor([useNames.search]) : page.connected}</p>
          )}
          {isAddressShown && (
            <>
              <FormField
                id="tavily-address"
                label={account.address}
                inputMode="url"
                autoComplete="off"
                value={endpoint}
                onChange={(event) => onDraftChange({ ...fields, endpoint: event.target.value, apiKey: '' })}
                placeholder={TAVILY_ENDPOINT}
              />
              <p className="-mt-1.5 text-xs text-muted">{words.addressHint}</p>
            </>
          )}
          <ApiKeyField
            key={endpoint}
            id="tavily-key"
            autoFocus={!isAddressShown}
            value={apiKey}
            onChange={(apiKey) => onDraftChange({ ...fields, apiKey })}
            placeholder={keyPlaceholder}
          />
          {isOfficial && (
            <div className="-mt-1.5 flex justify-between text-xs text-muted">
              <a href={KEY_PAGE} target="_blank" rel="noreferrer" className="text-accent">
                {account.getKeyAt(new URL(KEY_PAGE).host)}
              </a>
              {!isAddressShown && (
                <button
                  type="button"
                  onClick={() => onDraftChange({ ...fields, isAddressShown: true })}
                  className="rounded-sm px-1 text-soft"
                >
                  {account.customAddress}
                </button>
              )}
            </div>
          )}
          {canonicalEndpoint && !isOfficial && (
            <p className="rounded-md bg-bubble px-3 py-2.5 text-xs leading-relaxed text-soft">{words.checkHint}</p>
          )}
        </div>
      </ConnectionForm>
    </Dialog>
  )
}
