import { AnimatePresence } from 'motion/react'
import { useState } from 'react'
import type { AppBridge } from '../../shared/bridge'
import {
  ACCOUNT_NAME_MAX,
  accountProtocol,
  type AccountView,
  modelBaseFor,
  ModelBaseURL,
  type ModelProtocol,
  type ModelServicesView,
  SERVICES,
  splitModelAddress,
} from '../../shared/modelServices'
import { strings } from '../../shared/strings'
import { ipcErrorMessage } from '../ipcErrorMessage'
import { ModelCredentialNotice } from '../ModelCredentialNotice'
import { ProtocolField } from '../ProtocolField'
import { ConfirmDialog } from '../ui/ConfirmDialog'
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
  isTypingAddress?: boolean
  accountId?: string | null
  protocol?: ModelProtocol
  manualModel?: string
}

export function ModelStep(props: Props) {
  const { services, onBack, onNext } = props
  const [isReconfiguring, setIsReconfiguring] = useState(false)
  const issue = services?.credentialIssue
  if (!issue || (issue === 'damaged' && isReconfiguring)) return <ModelForm {...props} />
  return (
    <>
      <StepHeading top={36} title={strings().models.page.title} />
      <div className="absolute inset-x-0 top-[88px] bottom-14 mx-auto w-[560px] overflow-y-auto">
        <ModelCredentialNotice
          issue={issue}
          hasFallback={!!services.chat}
          onReconfigure={() => setIsReconfiguring(true)}
        />
      </div>
      <StepFooter onBack={onBack} forwardLabel={words.later} onForward={onNext} />
    </>
  )
}

function ModelForm({ services, bridge, onServicesChange, onBack, onNext }: Props) {
  const [address, setAddress] = useState<Address | null>(null)
  const [keyInput, setKeyInput] = useState(EMPTY_KEY)
  const [selection, setSelection] = useState<ModelSelection | null>(null)
  const [isPending, setIsPending] = useState(false)
  const [replacing, setReplacing] = useState<string>()
  const [error, setError] = useState('')

  const current = services?.accounts.find((account) => account.id === services.chat?.accountId)
  const value = address?.value ?? current?.baseURL ?? services?.accounts.at(-1)?.baseURL ?? SERVICES.deepseek.baseURL
  const endpoint = address?.isTypingAddress ? splitModelAddress(value) : null
  const parsed = ModelBaseURL.safeParse(endpoint?.baseURL ?? value)
  const requestedProtocol = endpoint?.protocol ?? address?.protocol
  const baseURL = parsed.data && modelBaseFor(parsed.data, requestedProtocol)
  const matches = services?.accounts.filter((account) => account.baseURL === baseURL) ?? []
  const saved =
    address?.accountId === undefined
      ? savedAccount(matches, current?.id, requestedProtocol)
      : matches.find((account) => account.id === address.accountId)
  const provider = serviceAt(baseURL, requestedProtocol)
  const service = saved ? SERVICES[saved.service] : matches.length ? SERVICES.custom : provider
  const isCustom = Boolean(baseURL && service.kind === 'custom')
  const protocol = requestedProtocol ?? saved?.protocol ?? 'chat'
  const manualModel = address?.manualModel ?? saved?.manualModel
  const isManual = manualModel !== undefined
  const apiKey = keyInput.value.trim()
  const hasChanges =
    Boolean(apiKey) ||
    (isCustom && (protocol !== (saved?.protocol ?? 'chat') || manualModel?.trim() !== saved?.manualModel))
  const active = current && saved === current && !hasChanges && !error ? services?.chat : null
  const isConnected = Boolean(selection || active)
  const needsKey = service.kind === 'key' && !saved?.keyHint
  const isDisabled = !services || isPending
  const isComplete = selection
    ? Boolean(selection.model)
    : Boolean(value.trim() && (!needsKey || apiKey || active) && (!isManual || manualModel.trim()))

  const changeAddress = (next: string, isTypingAddress = false) => {
    const pasted = isTypingAddress ? null : splitModelAddress(next)
    setAddress(pasted ? { value: pasted.baseURL, protocol: pasted.protocol } : { value: next, isTypingAddress })
    setKeyInput({ ...EMPTY_KEY, isCleared: keyInput.isCleared || Boolean(apiKey) })
    setSelection(null)
    setError('')
  }

  const changeProtocol = (next: ModelProtocol) => {
    const account = savedAccount(matches, address?.accountId ?? current?.id, next)
    if (next === protocol && (isManual || account === saved)) return
    if (account !== saved) setKeyInput(EMPTY_KEY)
    setAddress({ value, protocol: next, accountId: account?.id })
    setSelection(null)
    setError('')
  }

  const connect = async (url: string, replaceModel?: string) => {
    let accountId = saved?.id
    let chat = services?.chat
    if (!accountId || hasChanges) {
      const name = isCustom ? (saved?.name ?? new URL(url).host.slice(0, ACCOUNT_NAME_MAX)) : ''
      const input = {
        id: accountId ?? null,
        service: service.id,
        name,
        baseURL: url,
        apiKey,
        ...(isCustom && { protocol, manualModel: manualModel?.trim() }),
        ...(replaceModel && { replaceModel }),
      }
      const next = await bridge.saveAccount(input, 'chat')
      if ('kind' in next) {
        switch (next.kind) {
          case 'manual':
            setAddress({ value: url, accountId: input.id, protocol, manualModel: '' })
            return
          case 'confirm':
            setReplacing(next.model)
            return
          default:
            return next satisfies never
        }
      }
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
    if (!models.length && isCustom) {
      setAddress({ value: url, accountId, protocol, manualModel: '' })
      return
    }
    if (!models.length) throw new Error(strings().main.accounts.noChatModels)
    if (chat?.accountId === accountId && models.includes(chat.model)) return
    setSelection({ accountId, models, model: models.length === 1 ? models[0] : '' })
  }

  const submit = async (replaceModel?: string) => {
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
        await connect(baseURL ?? parsed.data, replaceModel)
      }
    } catch (failure) {
      const reason = ipcErrorMessage(failure)
      setError(selection ? words.saveFailed(reason) : words.connectFailed(reason))
    } finally {
      setIsPending(false)
    }
  }

  const pendingLabel = selection || isManual ? words.saving : words.connecting
  const submitLabel = isManual ? accountWords.save : words.connect
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <StepHeading top={56} title={words.title} sub={words.lede} />
      <div
        data-custom={isCustom || undefined}
        className="absolute inset-x-0 top-[166px] bottom-12 mx-auto flex w-[420px] flex-col data-custom:top-[146px]"
      >
        <div className="mb-1.5 flex items-center justify-between">
          <label
            htmlFor="onboarding-url"
            className="text-sm font-semibold in-data-custom:font-normal in-data-custom:text-soft"
          >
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
          onChange={(event) => {
            const input = event.nativeEvent
            changeAddress(event.target.value, input instanceof InputEvent && input.inputType === 'insertText')
          }}
          onBlur={() => {
            if (endpoint) setAddress({ value: endpoint.baseURL, protocol: endpoint.protocol })
          }}
          className="h-11 shrink-0 rounded-lg px-3.5 font-mono in-data-custom:h-9 in-data-custom:rounded-md"
        />
        {isCustom && (
          <div className="mt-3">
            <ProtocolField value={protocol} onChange={changeProtocol} disabled={isDisabled} />
          </div>
        )}
        <div className="mt-5 mb-1.5 flex items-center justify-between in-data-custom:mt-3">
          <label
            htmlFor="onboarding-key"
            className="text-sm font-semibold in-data-custom:font-normal in-data-custom:text-soft"
          >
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
            className="h-11 w-full rounded-lg pr-11 pl-3.5 font-mono in-data-custom:h-9 in-data-custom:rounded-md"
          />
          <IconButton
            icon={keyInput.isShown ? 'eyeOff' : 'eye'}
            iconSize={17}
            label={keyInput.isShown ? accountWords.hideKey : accountWords.showKey}
            disabled={isDisabled || !keyInput.value}
            onClick={() => setKeyInput({ ...keyInput, isShown: !keyInput.isShown })}
            className="absolute top-1 right-1 in-data-custom:top-0 in-data-custom:right-0"
          />
        </div>
        <p className="mt-2 text-xs text-muted">{words.keyNote}</p>
        {isManual && (
          <div className="mt-4 flex items-center justify-between gap-4">
            <label htmlFor="onboarding-manual" className="shrink-0 text-sm text-soft">
              {accountWords.manualModel}
            </label>
            <TextInput
              id="onboarding-manual"
              autoComplete="off"
              autoFocus={!saved?.manualModel}
              disabled={isDisabled}
              value={manualModel}
              onChange={(event) => {
                setAddress({ ...address, value, manualModel: event.target.value })
                setSelection(null)
                setError('')
              }}
              className="h-10 min-w-0 flex-1 rounded-md px-3 font-mono"
            />
          </div>
        )}
        {selection && !isManual && (
          <ModelPicker
            selection={selection}
            disabled={isPending}
            onChange={(model) => {
              setSelection({ ...selection, model })
              setError('')
            }}
          />
        )}
        <p role="status" className="mt-3 flex items-start gap-2 overflow-y-auto text-sm text-soft">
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
                {isManual ? strings().models.page.saved : words.connected}
                {active && !selection && !isManual && ` · ${active.model}`}
              </span>
            </>
          ) : isManual ? (
            accountWords.manualHint
          ) : null}
        </p>
      </div>
      <StepFooter
        onBack={isPending ? undefined : onBack}
        forwardLabel={isPending ? pendingLabel : isConnected ? strings().onboarding.next : submitLabel}
        isForwardDisabled={isDisabled || !isComplete}
        tertiaryLabel={isConnected || isPending ? undefined : words.later}
        onTertiary={onNext}
      />
      <AnimatePresence>
        {replacing && (
          <ConfirmDialog
            title={accountWords.replaceTitle}
            body={accountWords.replaceWarning(replacing)}
            confirmLabel={accountWords.replaceConfirm}
            onConfirm={() => void submit(replacing)}
            onClose={() => setReplacing(undefined)}
          />
        )}
      </AnimatePresence>
    </form>
  )
}

function savedAccount(matches: AccountView[], preferredId?: string, protocol?: ModelProtocol) {
  if (matches.length === 1 && matches[0].service === 'custom') return matches[0]
  const choices = protocol ? matches.filter((account) => accountProtocol(account) === protocol) : matches
  return choices.length === 1 ? choices[0] : choices.find((account) => account.id === preferredId)
}

function serviceAt(baseURL: string | undefined, protocol?: ModelProtocol) {
  if (!baseURL) return SERVICES.custom
  const url = new URL(baseURL)
  const service =
    url.origin === SERVICES.deepseek.baseURL
      ? SERVICES.deepseek
      : Object.values(SERVICES).find((candidate) => candidate.baseURL === url.href)
  if (!service || (protocol && accountProtocol({ id: null, service: service.id, baseURL }) !== protocol))
    return SERVICES.custom
  return service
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
