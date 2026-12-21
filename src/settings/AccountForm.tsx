import { useState } from 'react'
import type { AppBridge } from '../../shared/bridge'
import {
  ACCOUNT_NAME_MAX,
  type AccountInput,
  type AccountUse,
  type AccountView,
  type ModelServicesView,
  type Service,
} from '../../shared/modelServices'
import { IconButton } from '../ui/IconButton'
import { ApiKeyField } from './ApiKeyField'
import { ConnectionForm } from './ConnectionForm'
import { FormField } from './FormField'
import { ServiceLogo } from './ModelLogo'
import { usesOf } from './usesOf'
import { strings } from '../../shared/strings'

export interface AccountDraft extends Pick<AccountInput, 'name' | 'baseURL' | 'apiKey'> {
  isAddressShown: boolean
}

interface Props {
  service: Service
  account: AccountView | null // null: connecting a new one
  draft: AccountDraft | undefined
  onDraftChange: (draft: AccountDraft) => void
  services: ModelServicesView
  use: AccountUse | null // what it is being connected for
  bridge: Pick<AppBridge, 'saveAccount' | 'removeAccount'>
  onBack: (() => void) | null // back to the list it was picked from
  isPending: boolean
  onPendingChange: (pending: boolean) => void
  onDone: (services: ModelServicesView) => void
  onClose: () => void
}

/** Connecting or changing one account. Saving checks the address and key first and keeps nothing that does not work. */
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
  const [restoredKey] = useState(draft?.apiKey)
  const fields = draft ?? {
    name: account?.name ?? '',
    baseURL: account?.baseURL ?? service.baseURL,
    apiKey: '',
    isAddressShown: service.kind !== 'key' || (account !== null && account.baseURL !== service.baseURL),
  }
  const { name, baseURL, apiKey, isAddressShown } = fields
  const usedFor = account ? usesOf(services, account) : []
  const isChanged = !account || apiKey.trim() !== '' || baseURL !== account.baseURL || name !== account.name
  const keepsKey = account !== null && baseURL === account.baseURL
  const isComplete =
    (service.kind !== 'key' || keepsKey || apiKey.trim() !== '') &&
    (service.kind !== 'custom' || (name.trim() !== '' && baseURL.trim() !== ''))

  const keyField = (
    <ApiKeyField
      id="account-key"
      autoFocus
      value={apiKey}
      onChange={(apiKey) => onDraftChange({ ...fields, apiKey })}
      placeholder={keyPlaceholder(service, account, keepsKey)}
    />
  )
  const addressField = (
    <FormField
      id="account-address"
      label={words.address}
      value={baseURL}
      onChange={(event) =>
        onDraftChange({ ...fields, baseURL: event.target.value, apiKey: apiKey === restoredKey ? '' : apiKey })
      }
      placeholder={service.kind === 'custom' ? 'https://…/v1' : service.baseURL}
    />
  )

  return (
    <ConnectionForm
      submitLabel={verbOf(service, account)}
      canSubmit={isChanged && isComplete}
      isPending={isPending}
      onPendingChange={onPendingChange}
      onSave={() => bridge.saveAccount({ id: account?.id ?? null, service: service.id, name, baseURL, apiKey }, use)}
      onDone={onDone}
      onClose={onClose}
      connection={
        account && {
          name: account.name,
          warning: words.disconnectWarning(usedFor, services.chat !== null && services.chat.accountId !== account.id),
          onDisconnect: () => bridge.removeAccount(account.id),
        }
      }
    >
      <header className="flex items-center gap-2.5 pt-4 pr-3 pl-5">
        {onBack && <IconButton icon="arrowLeft" label={words.back} onClick={onBack} className="-ml-2.5" />}
        <ServiceLogo service={service.id} name={account?.name ?? service.name} size={28} />
        <h2 id="account-title" className="min-w-0 flex-1 truncate text-lg font-semibold">
          {titleOf(service, account)}
        </h2>
        <IconButton icon="close" label={words.close} onClick={onClose} />
      </header>
      <div className="flex flex-col gap-3.5 px-5 pt-3">
        {account && <p className="text-sm text-muted">{strings().models.page.usedFor(usedFor)}</p>}
        {service.kind === 'custom' && (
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
        {isAddressShown && addressField}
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
      </div>
    </ConnectionForm>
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
    ? strings().models.account.addCompatible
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
