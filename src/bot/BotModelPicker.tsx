import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { type KeyboardEvent, useId, useRef, useState } from 'react'
import type { AppBridge, BotModels } from '../../shared/bridge'
import type { AccountView, BotModelTarget, ModelChoice } from '../../shared/modelServices'
import { strings } from '../../shared/strings'
import { ipcErrorMessage, type Loaded, settle } from '../ipcErrorMessage'
import { ModelLogo } from '../settings/ModelLogo'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { POP } from '../ui/motion'
import { TextInput } from '../ui/TextInput'
import { useLightDismiss } from '../ui/useLightDismiss'
import { useReadOnMount } from '../ui/useReadOnMount'
import { useTopLayer } from '../ui/useTopLayer'

export type BotModelBridge = Pick<AppBridge, 'getModelServices' | 'listModels' | 'setBotModel'>

interface Props {
  bridge: BotModelBridge
  botId: string
  target: BotModelTarget
  main: string
  choice: BotModels[BotModelTarget]
}

interface Request {
  key: number
  accounts: ReturnType<typeof readAccounts>
}

export function BotModelPicker({ bridge, botId, target, main, choice }: Props) {
  const words = strings().bot.models
  const [request, setRequest] = useState<Request>()
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string>()
  const row = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const id = useId()
  const current = choice?.model ?? main
  useLightDismiss(row, !!request, close)

  function close() {
    setRequest(undefined)
    button.current?.focus({ preventScroll: true })
  }

  async function pick(next: ModelChoice | null) {
    close()
    if (choice?.accountId === next?.accountId && choice?.model === next?.model) return
    setIsSaving(true)
    try {
      await bridge.setBotModel(botId, target, next)
    } catch (error) {
      setError(ipcErrorMessage(error))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div ref={row}>
      <button
        type="button"
        ref={button}
        aria-haspopup="menu"
        aria-expanded={!!request}
        aria-controls={request ? id : undefined}
        aria-disabled={isSaving || undefined}
        aria-busy={isSaving}
        title={current}
        style={{ anchorName: `--${id}` }}
        onClick={(event) => {
          if (isSaving) return
          if (request) return close()
          setError(undefined)
          setRequest({ key: event.timeStamp, accounts: readAccounts(bridge) })
        }}
        className="flex w-full items-center gap-3 rounded-md p-1.5 text-left leading-[1.4] text-ink aria-busy:opacity-60 aria-expanded:bg-bubble"
      >
        <ModelLogo model={current} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-1">
            <span className="text-md">{words[target]}</span>
            <small className="text-right text-xs text-muted">
              {choice ? (choice.isManual ? words.manual : words.inChat) : words.followsMain}
            </small>
          </span>
          <span className="mt-0.5 block truncate font-mono text-sm text-soft">{current}</span>
        </span>
        <span className="text-soft">
          <Icon name="down" size={16} />
        </span>
      </button>
      {error && (
        <p role="alert" className="px-1.5 pb-1.5 text-xs text-danger wrap-anywhere">
          {error}
        </p>
      )}
      <AnimatePresence>
        {request && (
          <ModelMenu
            key={request.key}
            id={id}
            request={request}
            target={target}
            main={main}
            choice={choice}
            onPick={pick}
            onClose={close}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

async function readAccounts(bridge: BotModelBridge) {
  const { accounts } = await bridge.getModelServices()
  return accounts.map((account) => ({
    id: account.id,
    label: accountLabel(account, accounts),
    models: settle(bridge.listModels(account.id)),
  }))
}

function accountLabel(account: AccountView, accounts: AccountView[]) {
  const same = accounts.filter((other) => other.name === account.name)
  if (same.length === 1) return account.name
  const suffix =
    account.keyHint && same.every((other) => other === account || account.keyHint !== other.keyHint)
      ? account.keyHint
      : `#${same.indexOf(account) + 1}`
  return `${account.name} · ${suffix}`
}

interface MenuProps extends Pick<Props, 'target' | 'main' | 'choice'> {
  id: string
  request: Request
  onPick: (choice: ModelChoice | null) => void
  onClose: () => void
}

interface AccountList {
  id: string
  label: string
  models?: Loaded<string[]>
}

const SEARCH_THRESHOLD = 10

function ModelMenu({ id, request, target, main, choice, onPick, onClose }: MenuProps) {
  const words = strings().bot.models
  const menu = strings().models.menu
  const title = target === 'chat' ? words.chatMenu : words.tasksMenu
  const [lists, setLists] = useState<AccountList[]>([])
  const [error, setError] = useState<string>()
  const [search, setSearch] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  const isPresent = useIsPresent()
  useTopLayer(ref, id)
  useReadOnMount(
    () => {
      ref.current?.querySelector<HTMLButtonElement>('[role="menuitemradio"]')?.focus()
      return request.accounts
    },
    (accounts) => {
      if (!accounts.length) return setError(menu.noAccounts)
      setLists(accounts.map(({ id, label }) => ({ id, label })))
      for (const account of accounts) {
        account.models.then((models) =>
          setLists((lists) => lists.map((list) => (list.id === account.id ? { ...list, models } : list))),
        )
      }
    },
    (error) => setError(menu.loadFailed(ipcErrorMessage(error))),
  )
  const query = search.trim().toLowerCase()
  const count = lists.reduce(
    (total, list) => total + (list.models?.kind === 'loaded' ? list.models.value.length : 0),
    0,
  )
  const options = lists.flatMap(({ id, label, models }) => {
    if (models?.kind !== 'loaded' || !models.value.length) {
      const note = !models ? menu.loading : models.kind === 'failed' ? menu.loadFailed(models.message) : menu.noModels
      return (
        <p key={id} className="px-2.5 py-2 text-sm text-muted wrap-anywhere">
          {label} · {note}
        </p>
      )
    }
    return [...new Set(models.value)]
      .filter((model) => `${label} ${model}`.toLowerCase().includes(query))
      .map((model) => (
        <Option
          key={`${id}:${model}`}
          label={label}
          model={model}
          checked={choice?.accountId === id && choice.model === model}
          onClick={() => onPick({ accountId: id, model })}
        />
      ))
  })

  return (
    <motion.div
      id={id}
      ref={ref}
      popover={typeof HTMLElement.prototype.showPopover === 'function' ? 'manual' : undefined}
      role="menu"
      aria-label={title}
      {...POP}
      inert={!isPresent}
      style={{
        positionAnchor: `--${id}`,
        positionArea: 'top span-left',
        positionTryFallbacks: 'flip-block',
        positionTryOrder: 'most-height',
      }}
      className="fixed inset-auto mx-0 my-1.5 flex max-h-[min(480px,calc(100%-12px))] w-[328px] max-w-[calc(100vw-20px)] origin-bottom-right flex-col overflow-hidden rounded-xl border-0 bg-surface p-1.5 text-ink shadow-pop"
      onKeyDown={(event) => navigate(event, onClose)}
    >
      <div className="flex items-center justify-between pl-2.5 text-md font-medium">
        {title}
        <IconButton icon="close" label={words.closeMenu} iconSize={17} onClick={onClose} />
      </div>
      {count > SEARCH_THRESHOLD && (
        <TextInput
          type="search"
          aria-label={words.search}
          placeholder={words.search}
          className="mx-1 mb-1 h-8 shrink-0 rounded-md px-2"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      )}
      <div className="min-h-0 overflow-y-auto overscroll-contain">
        <Option label={words.followsMain} model={main} checked={!choice} onClick={() => onPick(null)} />
        <div role="separator" className="mx-2.5 my-1.5 h-px bg-line" />
        {options.length ? (
          options
        ) : (
          <p className="px-2.5 py-2 text-sm text-muted wrap-anywhere">
            {error ?? (query ? words.noMatches : menu.loading)}
          </p>
        )}
      </div>
      <p className="px-2.5 pt-2 pb-1.5 text-xs text-muted">{target === 'chat' ? words.chatHint : words.tasksHint}</p>
    </motion.div>
  )
}

interface OptionProps {
  label: string
  model: string
  checked: boolean
  onClick: () => void
}

function Option({ label, model, checked, onClick }: OptionProps) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={checked}
      tabIndex={-1}
      ref={checked ? focusSelected : undefined}
      onClick={onClick}
      onPointerMove={(event) => event.currentTarget.focus({ preventScroll: true })}
      title={`${label} · ${model}`}
      className="flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left leading-[1.4] aria-checked:bg-bubble"
    >
      <ModelLogo model={model} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-md">{label}</span>
        <span className="mt-0.5 block truncate font-mono text-xs text-soft">{model}</span>
      </span>
      {checked && (
        <span className="text-accent">
          <Icon name="check" size={19} />
        </span>
      )}
    </button>
  )
}

function focusSelected(button: HTMLButtonElement | null) {
  const first = button?.closest('[role="menu"]')?.querySelector('[role="menuitemradio"]')
  if (document.activeElement === first) button?.focus()
}

function navigate(event: KeyboardEvent<HTMLDivElement>, onClose: () => void) {
  if (event.nativeEvent.isComposing) return
  const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')]
  const index = items.findIndex((item) => item === event.target)
  const input = event.currentTarget.querySelector('input')
  const inSearch = event.target === input
  if (inSearch && !['ArrowUp', 'ArrowDown', 'Tab'].includes(event.key)) return
  const keys: Record<string, () => void> = {
    ArrowDown: () => items[inSearch ? 1 : (index + 1) % items.length]?.focus(),
    ArrowUp: () => items[(index < 1 ? items.length : index) - 1]?.focus(),
    Home: () => items[0]?.focus(),
    End: () => items.at(-1)?.focus(),
    Tab: () => (input && !inSearch ? input.focus() : onClose()),
  }
  const run = keys[event.key]
  if (!run) return
  event.preventDefault()
  event.stopPropagation()
  run()
}
