import { AnimatePresence } from 'motion/react'
import { useState } from 'react'
import type { AppBridge } from '../../shared/bridge'
import {
  ACCOUNT_NAME_MAX,
  AccountInput,
  accountProtocol,
  type AccountUse,
  type AccountView,
  MODEL_PROTOCOLS,
  type ModelProtocol,
  type ModelServicesView,
  type Service,
  splitModelAddress,
} from '../../shared/modelServices'
import { strings } from '../../shared/strings'
import { ProtocolField } from '../ProtocolField'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { IconButton } from '../ui/IconButton'
import { TextInput } from '../ui/TextInput'
import { ApiKeyField } from './ApiKeyField'
import { ConnectionForm, useConnection } from './ConnectionForm'
import { FormField } from './FormField'
import { ServiceLogo } from './ModelLogo'
import { TestAccountDialog } from './TestAccountDialog'
import { usesOf } from './usesOf'

export interface AccountDraft extends Pick<AccountInput, 'name' | 'baseURL' | 'apiKey' | 'protocol' | 'manualModel'> {
  isAddressShown: boolean
  isTypingAddress?: boolean
}

interface Props {
  service: Service
  account: AccountView | null
  draft: AccountDraft | undefined
  onDraftChange: (draft: AccountDraft) => void
  services: ModelServicesView
  use: AccountUse | null
  bridge: Pick<AppBridge, 'saveAccount' | 'removeAccount' | 'previewAccount' | 'testAccount'>
  onBack: (() => void) | null
  isPending: boolean
  onPendingChange: (pending: boolean) => void
  onDone: (services: ModelServicesView) => void
  onClose: () => void
}

type Feedback = { kind: 'reply'; model: string } | { kind: 'protocol'; protocol: ModelProtocol }

export function AccountForm({
  service,
  account,
  draft,
  onDraftChange,
  services,
  use,
  bridge,
  onBack,
  isPending,
  onPendingChange,
  onDone,
  onClose,
}: Props) {
  const words = strings().models.account
  const { run, error, clearError } = useConnection({ isPending, onPendingChange, onDone })
  const [feedback, setFeedback] = useState<Feedback>()
  const [preview, setPreview] = useState<{ input: AccountInput; models: string[] }>()
  const [replacement, setReplacement] = useState<string>()
  const fields: AccountDraft = draft ?? {
    name: account?.name ?? '',
    baseURL: account?.baseURL ?? service.baseURL,
    apiKey: '',
    protocol: account?.protocol,
    manualModel: account?.manualModel,
    isAddressShown: service.kind !== 'key' || (account !== null && account.baseURL !== service.baseURL),
  }
  const usedFor = account ? usesOf(services, account) : []
  const isCustom = service.kind === 'custom'
  const endpoint = fields.isTypingAddress ? splitModelAddress(fields.baseURL) : null
  const { name, apiKey, isAddressShown, manualModel } = fields
  const { baseURL, protocol = 'chat' } = endpoint ?? fields
  const keepsKey = account !== null && baseURL === account.baseURL
  const isChanged =
    !account ||
    apiKey.trim() !== '' ||
    !keepsKey ||
    name.trim() !== account.name ||
    protocol !== (account.protocol ?? 'chat') ||
    manualModel?.trim() !== account.manualModel
  const isComplete =
    baseURL.trim() !== '' &&
    (keepsKey || apiKey.trim() !== '' || (service.kind !== 'key' && !account?.keyHint)) &&
    (!isCustom || (name.trim() !== '' && manualModel?.trim() !== ''))

  const update = (changes: Partial<AccountDraft>) => {
    clearError()
    setFeedback(undefined)
    onDraftChange({ ...fields, ...changes })
  }
  const input = () => {
    const result = AccountInput.safeParse({
      id: account?.id ?? null,
      service: service.id,
      name,
      baseURL,
      apiKey,
      ...(isCustom && { protocol }),
      ...(manualModel !== undefined && { manualModel }),
    })
    if (!result.success) throw new Error(result.error.issues[0].message)
    return result.data
  }
  const save = async (replaceModel?: string) => {
    const result = await bridge.saveAccount({ ...input(), ...(replaceModel && { replaceModel }) }, use)
    if (!('kind' in result)) return result
    switch (result.kind) {
      case 'manual':
        update({ manualModel: '' })
        return
      case 'confirm':
        setReplacement(result.model)
        return
      default:
        return result satisfies never
    }
  }
  const previewTest = async () => {
    const current = input()
    const models = await bridge.previewAccount(current)
    if (!models.length) {
      if (!isCustom) throw new Error(strings().models.menu.noModels)
      update({ manualModel: '' })
      return
    }
    setPreview({ input: current, models })
  }
  const test = async (current: AccountInput, model: string) => {
    setFeedback(undefined)
    try {
      const suggestion = await bridge.testAccount(current, model)
      setFeedback(suggestion ? { kind: 'protocol', protocol: suggestion } : { kind: 'reply', model })
    } finally {
      setPreview(undefined)
    }
  }

  const keyField = (
    <ApiKeyField
      key={baseURL}
      id="account-key"
      autoFocus={!isAddressShown}
      value={apiKey}
      onChange={(apiKey) => update({ apiKey })}
      placeholder={keyPlaceholder(service, account, keepsKey)}
    />
  )

  return (
    <>
      <ConnectionForm
        submitLabel={verbOf(service, account)}
        canSubmit={isChanged && isComplete && feedback?.kind !== 'protocol'}
        error={error}
        isPending={isPending}
        onSave={() => void run(save)}
        onClose={onClose}
        action={
          use !== 'search' && (
            <button
              type="button"
              className="h-8 rounded-md px-1 text-sm text-soft disabled:opacity-40"
              disabled={!isComplete}
              onClick={() => void run(previewTest)}
            >
              {words.test}
            </button>
          )
        }
        connection={
          account && {
            name: account.name,
            warning: words.disconnectWarning(usedFor, services.chat !== null && services.chat.accountId !== account.id),
            onDisconnect: () => void run(() => bridge.removeAccount(account.id)),
          }
        }
      >
        <header className="flex items-center gap-2.5 pt-4 pr-3 pl-5">
          {onBack && <IconButton icon="arrowLeft" label={words.back} onClick={onBack} className="-ml-2.5" />}
          {!isCustom && <ServiceLogo service={service.id} name={account?.name ?? service.name} size={28} />}
          <h2 id="account-title" className="min-w-0 flex-1 truncate text-lg font-semibold">
            {titleOf(service, account)}
          </h2>
          <IconButton icon="close" label={words.close} onClick={onClose} />
        </header>
        <div className="flex flex-col gap-3.5 px-5 pt-3">
          {account && <p className="text-sm text-muted">{strings().models.page.usedFor(usedFor)}</p>}
          {isCustom && (
            <FormField
              id="account-name"
              label={words.name}
              autoFocus={!account}
              value={name}
              onChange={(event) => onDraftChange({ ...fields, name: event.target.value })}
              placeholder={words.namePlaceholder}
              maxLength={ACCOUNT_NAME_MAX}
            />
          )}
          {service.kind === 'local' && <p className="text-sm text-soft">{words.openLocalFirst(service.name)}</p>}
          {service.kind === 'key' && keyField}
          {isAddressShown && (
            <FormField
              id="account-address"
              label={words.address}
              value={fields.baseURL}
              autoComplete="off"
              inputMode="url"
              onChange={({ target, nativeEvent }) => {
                const isTypingAddress =
                  isCustom && nativeEvent instanceof InputEvent && nativeEvent.inputType === 'insertText'
                const pasted = isCustom && !isTypingAddress ? splitModelAddress(target.value) : null
                update({ ...(pasted ?? { baseURL: target.value }), apiKey: '', isTypingAddress })
              }}
              onBlur={() => {
                if (endpoint) update({ ...endpoint, isTypingAddress: false })
              }}
              placeholder={isCustom ? 'https://…/v1' : service.baseURL}
            />
          )}
          {isCustom && (
            <ProtocolField value={protocol} onChange={(protocol) => update({ protocol })} disabled={isPending} />
          )}
          {service.kind !== 'key' && keyField}
          {service.kind === 'key' && (
            <div className="-mt-1.5 flex justify-between text-xs text-muted">
              {service.keyPage && (
                <a href={service.keyPage} target="_blank" rel="noreferrer" className="text-accent">
                  {words.getKeyAt(new URL(service.keyPage).host)}
                </a>
              )}
              {use !== 'search' && !isAddressShown && (
                <button
                  type="button"
                  onClick={() => onDraftChange({ ...fields, isAddressShown: true })}
                  className="rounded-sm px-1 text-soft"
                >
                  {words.customAddress}
                </button>
              )}
            </div>
          )}
          {isCustom && manualModel !== undefined && (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="account-model" className="text-sm text-soft">
                  {words.manualModel}
                </label>
                <button
                  type="button"
                  className="rounded-sm text-xs text-accent"
                  onClick={() => update({ manualModel: undefined })}
                >
                  {words.automatic}
                </button>
              </div>
              <TextInput
                id="account-model"
                className="h-9 w-full rounded-md px-3 font-mono"
                autoComplete="off"
                autoFocus={manualModel === ''}
                value={manualModel}
                onChange={(event) => update({ manualModel: event.target.value })}
              />
              {manualModel === '' && <p className="text-xs text-muted">{words.manualHint}</p>}
            </div>
          )}
          {feedback?.kind === 'reply' && (
            <p role="status" className="text-sm text-soft wrap-anywhere">
              {words.testSuccess(feedback.model)}
            </p>
          )}
          {feedback?.kind === 'protocol' && (
            <p role="status" className="text-sm text-danger">
              {words.protocolHint(MODEL_PROTOCOLS[feedback.protocol].name)}
              {isCustom && (
                <button
                  type="button"
                  className="rounded-sm text-accent"
                  onClick={() => update({ protocol: feedback.protocol })}
                >
                  {words.switchProtocol(MODEL_PROTOCOLS[feedback.protocol].name)}
                </button>
              )}
            </p>
          )}
        </div>
      </ConnectionForm>
      <AnimatePresence>
        {preview && (
          <TestAccountDialog
            name={preview.input.name || service.name}
            baseURL={preview.input.baseURL}
            protocol={accountProtocol({ ...preview.input, protocol: preview.input.protocol ?? account?.protocol })}
            models={preview.models}
            preferred={
              feedback?.kind === 'reply'
                ? feedback.model
                : services.chat?.accountId === account?.id
                  ? services.chat?.model
                  : undefined
            }
            isPending={isPending}
            onSend={(model) => void run(() => test(preview.input, model))}
            onClose={() => setPreview(undefined)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {replacement && (
          <ConfirmDialog
            title={words.replaceTitle}
            body={words.replaceWarning(replacement)}
            confirmLabel={words.replaceConfirm}
            onConfirm={() => void run(() => save(replacement))}
            onClose={() => setReplacement(undefined)}
          />
        )}
      </AnimatePresence>
    </>
  )
}

function keyPlaceholder(service: Service, account: AccountView | null, keepsKey: boolean): string {
  const words = strings().models.account
  if (account?.keyHint && keepsKey) return words.keyKept(account.keyHint)
  if (account?.keyHint) return words.keyAgain
  return service.kind === 'key' ? words.pasteKey : words.keyOptional
}

function titleOf(service: Service, account: AccountView | null): string {
  if (account) return account.name
  return service.kind === 'custom'
    ? strings().models.account.addCustom
    : strings().models.account.connectService(service.name)
}

function verbOf(service: Service, account: AccountView | null): string {
  const words = strings().models.account
  if (account) return words.save
  switch (service.kind) {
    case 'key':
      return words.connect
    case 'local':
      return words.attach
    case 'custom':
      return words.add
    default:
      return service.kind satisfies never
  }
}
