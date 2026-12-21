import { useState } from 'react'
import type { AppBridge } from '../../shared/bridge'
import { ACCOUNT_NAME_MAX, ModelBaseURL, type ModelServicesView, SERVICES } from '../../shared/modelServices'
import { strings } from '../../shared/strings'
import { ipcErrorMessage } from '../ipcErrorMessage'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { TextInput } from '../ui/TextInput'
import { StepFooter } from './StepFooter'
import { StepHeading } from './StepHeading'

const words = strings().onboarding.model
const accountWords = strings().models.account
const EMPTY_KEY = { value: '', isShown: false, isCleared: false }

export type ModelBridge = Pick<AppBridge, 'saveAccount' | 'listModels' | 'setChatModel'>

interface Props {
  services: ModelServicesView | null
  bridge: ModelBridge
  onServicesChange: (services: ModelServicesView) => void
  onBack: () => void
  onNext: () => void
}

interface ModelSelection {
  accountId: string
  models: string[]
  model: string
}

interface Address {
  value: string
  accountId?: string
}

export function ModelStep({ services, bridge, onServicesChange, onBack, onNext }: Props) {
  const [address, setAddress] = useState<Address | null>(null)
  const [keyInput, setKeyInput] = useState(EMPTY_KEY)
  const [selection, setSelection] = useState<ModelSelection | null>(null)
  const [isPending, setIsPending] = useState(false)
  const [error, setError] = useState('')

  const current = services?.accounts.find((account) => account.id === services.chat?.accountId)
  const value = address?.value ?? current?.baseURL ?? services?.accounts.at(-1)?.baseURL ?? SERVICES.deepseek.baseURL
  const parsed = ModelBaseURL.safeParse(value)
  const baseURL = parsed.data
  const matches = services?.accounts.filter((account) => account.baseURL === baseURL) ?? []
  const preferredId = address?.accountId ?? current?.id
  const saved = matches.length === 1 ? matches[0] : matches.find((account) => account.id === preferredId)
  const provider = serviceAt(baseURL)
  const service = saved ? SERVICES[saved.service] : matches.length ? SERVICES.custom : provider
  const apiKey = keyInput.value.trim()
  const active = current && saved === current && !apiKey && !error ? services?.chat : null
  const isConnected = Boolean(selection || active)
  const needsKey = service.kind === 'key' && !saved?.keyHint
  const isDisabled = !services || isPending
  const isComplete = selection ? Boolean(selection.model) : Boolean(value.trim() && (!needsKey || apiKey || active))

  const changeAddress = (next: string) => {
    setAddress({ value: next })
    setKeyInput({ ...EMPTY_KEY, isCleared: keyInput.isCleared || Boolean(apiKey) })
    setSelection(null)
    setError('')
  }

  const connect = async (url: string) => {
    let accountId = saved?.id
    let chat = services?.chat
    if (!accountId || apiKey) {
      const name = service.kind === 'custom' ? (saved?.name ?? new URL(url).host.slice(0, ACCOUNT_NAME_MAX)) : ''
      const input = { id: accountId ?? null, service: service.id, name, baseURL: url, apiKey }
      const next = await bridge.saveAccount(input, 'chat')
      onServicesChange(next)
      setKeyInput(EMPTY_KEY)
      accountId ??= next.accounts.find(
        (item) => item.service === service.id && item.baseURL === url && !matches.some((known) => known.id === item.id),
      )?.id
      if (!accountId) throw new Error(strings().main.accounts.disconnected)
      chat = next.chat
    }
    setAddress({ value: url, accountId })
    const models = await bridge.listModels(accountId)
    if (!models.length) throw new Error(strings().main.accounts.noChatModels)
    if (chat?.accountId === accountId && models.includes(chat.model)) return
    setSelection({ accountId, models, model: models.length === 1 ? models[0] : '' })
  }

  const submit = async () => {
    if (isDisabled || !isComplete) return
    if (!parsed.success) return setError(parsed.error.issues[0].message)
    if (active && !selection) return onNext()
    setError('')
    setIsPending(true)
    try {
      if (selection) {
        const { accountId, model } = selection
        onServicesChange(await bridge.setChatModel({ accountId, model }))
        onNext()
      } else {
        await connect(parsed.data)
      }
    } catch (failure) {
      const reason = ipcErrorMessage(failure)
      setError(selection ? words.saveFailed(reason) : words.connectFailed(reason))
    } finally {
      setIsPending(false)
    }
  }

  const pendingLabel = selection ? words.saving : words.connecting
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <StepHeading top={56} title={words.title} sub={words.lede} />
      <div className="absolute inset-x-0 top-[166px] mx-auto flex w-[420px] flex-col">
        <div className="mb-1.5 flex items-center justify-between">
          <label htmlFor="onboarding-url" className="text-sm font-semibold">
            {words.baseURL}
          </label>
          {value !== SERVICES.deepseek.baseURL && (
            <button
              type="button"
              disabled={isPending}
              onClick={() => changeAddress(SERVICES.deepseek.baseURL)}
              className="rounded-sm px-1 text-xs text-soft"
            >
              {words.reset}
            </button>
          )}
        </div>
        <TextInput
          id="onboarding-url"
          inputMode="url"
          autoComplete="off"
          value={value}
          placeholder="https://…/v1"
          aria-invalid={Boolean(error) && !parsed.success}
          disabled={isDisabled}
          onChange={(event) => changeAddress(event.target.value)}
          className="h-11 rounded-lg px-3.5 font-mono"
        />
        <div className="mt-5 mb-1.5 flex items-center justify-between">
          <label htmlFor="onboarding-key" className="text-sm font-semibold">
            {accountWords.apiKey}
          </label>
          {provider.id === 'deepseek' && provider.keyPage && (
            <a href={provider.keyPage} target="_blank" rel="noreferrer" className="rounded-sm text-xs text-accent">
              {words.keyLink}
            </a>
          )}
        </div>
        <div className="relative">
          <TextInput
            id="onboarding-key"
            type={keyInput.isShown ? 'text' : 'password'}
            autoComplete="off"
            autoFocus
            placeholder={keyPlaceholder(saved?.keyHint, keyInput.isCleared, needsKey)}
            value={keyInput.value}
            disabled={isDisabled}
            onChange={(event) => {
              setKeyInput(event.target.value ? { ...keyInput, value: event.target.value, isCleared: false } : EMPTY_KEY)
              setSelection(null)
              setError('')
            }}
            className="h-11 w-full rounded-lg pr-11 pl-3.5 font-mono"
          />
          <IconButton
            icon={keyInput.isShown ? 'eyeOff' : 'eye'}
            iconSize={17}
            label={keyInput.isShown ? accountWords.hideKey : accountWords.showKey}
            disabled={isDisabled || !keyInput.value}
            onClick={() => setKeyInput({ ...keyInput, isShown: !keyInput.isShown })}
            className="absolute top-1 right-1"
          />
        </div>
        <p className="mt-2 text-xs text-muted">{words.keyNote}</p>
        {selection && (
          <ModelPicker
            selection={selection}
            disabled={isPending}
            onChange={(model) => {
              setSelection({ ...selection, model })
              setError('')
            }}
          />
        )}
        <p role="status" className="mt-4 flex items-center gap-2 text-sm text-soft">
          {error ? (
            <span className="wrap-anywhere text-danger">{error}</span>
          ) : isPending ? (
            <span className="shimmer-text">{pendingLabel}</span>
          ) : isConnected ? (
            <>
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent text-white">
                <Icon name="check" size={13} />
              </span>
              <span className="truncate">
                {words.connected}
                {active && !selection && ` · ${active.model}`}
              </span>
            </>
          ) : null}
        </p>
      </div>
      <StepFooter
        onBack={isPending ? undefined : onBack}
        forwardLabel={isPending ? pendingLabel : isConnected ? strings().onboarding.next : words.connect}
        isForwardDisabled={isDisabled || !isComplete}
        tertiaryLabel={isConnected || isPending ? undefined : words.later}
        onTertiary={onNext}
      />
    </form>
  )
}

function serviceAt(baseURL: string | undefined) {
  if (!baseURL) return SERVICES.custom
  const url = new URL(baseURL)
  if (url.origin === SERVICES.deepseek.baseURL) return SERVICES.deepseek
  return Object.values(SERVICES).find((service) => service.baseURL === url.href) ?? SERVICES.custom
}

function keyPlaceholder(hint: string | undefined, isCleared: boolean, needsKey: boolean) {
  if (hint) return words.savedKey(hint)
  if (isCleared) return accountWords.keyAgain
  return needsKey ? accountWords.pasteKey : accountWords.keyOptional
}

interface ModelPickerProps {
  selection: ModelSelection
  disabled: boolean
  onChange: (model: string) => void
}

function ModelPicker({ selection, disabled, onChange }: ModelPickerProps) {
  return (
    <div className="mt-4 flex items-center justify-between gap-4">
      <label htmlFor="onboarding-model" className="shrink-0 text-sm font-semibold">
        {strings().models.page.mainModel}
      </label>
      <select
        id="onboarding-model"
        value={selection.model}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 min-w-0 flex-1 truncate rounded-md border border-line bg-surface px-3 text-sm focus-visible:ring-2 focus-visible:ring-accent"
      >
        <option value="" disabled>
          {words.pickModel}
        </option>
        {selection.models.map((model) => (
          <option key={model}>{model}</option>
        ))}
      </select>
    </div>
  )
}
