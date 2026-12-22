import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { type KeyboardEvent, memo, useId, useMemo, useRef, useState } from 'react'
import type { AppBridge } from '../../shared/bridge'
import { searchTokens } from '../../shared/chatSearch'
import type { ModelChoice, ModelServicesView } from '../../shared/modelServices'
import { strings } from '../../shared/strings'
import { HighlightText } from '../ui/HighlightText'
import { Icon } from '../ui/Icon'
import { POP } from '../ui/motion'
import { useLightDismiss } from '../ui/useLightDismiss'
import { useTopLayer } from '../ui/useTopLayer'
import { type ModelRequest, readModelLists, useModelLists } from '../useModelLists'
import { ModelMark, ServiceLogo } from './ModelLogo'

interface Props {
  bridge: Pick<AppBridge, 'listModels'>
  services: ModelServicesView
  onPick: (choice: ModelChoice) => void
  onAdd: () => void
}

export function MainModelPicker({ bridge, services: { accounts, chat }, onPick, onAdd }: Props) {
  const [request, setRequest] = useState<ModelRequest>()
  const row = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()
  const account = accounts.find((account) => account.id === chat?.accountId)
  useLightDismiss(row, !!request, close)

  function close() {
    setRequest(undefined)
    trigger.current?.focus({ preventScroll: true })
  }

  return (
    <div
      ref={row}
      role="group"
      aria-label={strings().models.page.mainModel}
      style={{ anchorName: `--${id}` }}
      className="flex max-h-20 min-w-0 max-w-[62%] shrink-0 items-center self-stretch"
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setRequest(undefined)
      }}
    >
      <button
        type="button"
        ref={trigger}
        aria-haspopup="dialog"
        aria-expanded={!!request}
        aria-controls={request ? id : undefined}
        title={account && chat ? `${account.name} · ${chat.model}` : undefined}
        onClick={(event) => {
          if (request) return close()
          setRequest({ key: event.timeStamp, accounts: readModelLists(bridge, accounts) })
        }}
        className="flex h-9 max-w-full items-center gap-2 rounded-md border border-line bg-surface pr-2.5 pl-2 text-sm aria-expanded:bg-bubble"
      >
        {account && chat ? (
          <>
            <ServiceLogo service={account.service} name={account.name} size={20} />
            <span className="truncate font-mono">{chat.model}</span>
          </>
        ) : (
          <span className="px-1 text-soft">{strings().models.page.notSet}</span>
        )}
        <span className="text-muted">
          <Icon name="down" size={14} />
        </span>
      </button>
      <AnimatePresence>
        {request && (
          <ModelMenu
            key={request.key}
            id={id}
            request={request}
            chosen={chat}
            onClose={close}
            onAdd={() => {
              close()
              onAdd()
            }}
            onPick={(choice) => {
              close()
              if (choice.accountId !== chat?.accountId || choice.model !== chat.model) onPick(choice)
            }}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

interface MenuProps extends Pick<Props, 'onPick' | 'onAdd'> {
  id: string
  request: ModelRequest
  chosen: ModelChoice | null
  onClose: () => void
}

function ModelMenu({ id, request, chosen, onPick, onAdd, onClose }: MenuProps) {
  const { page, menu } = strings().models
  const popup = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const isPresent = useIsPresent()
  useTopLayer(popup, id)
  const { lists, error } = useModelLists(request, () => input.current?.focus({ preventScroll: true }))
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState('')
  const [highlight, setHighlight] = useState<string | null>()
  const { tokens, groups, total, results, notes } = useMemo(
    () => modelResults(lists, chosen, query, scope),
    [lists, chosen, query, scope],
  )
  if (highlight === undefined && results.length) setHighlight(results[0].key)
  const active = results.findIndex((row) => row.key === highlight)
  const optionId = (index: number) => `${id}-model-${index}`

  function filter(text: string, accountId = scope) {
    setQuery(text)
    setScope(accountId)
    setHighlight(undefined)
    if (list.current) list.current.scrollTop = 0
    input.current?.focus({ preventScroll: true })
  }

  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !list.current) return
    const panel = list.current
    const current = results[active]
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      if (current && isVisible(panel, active)) onPick(current.choice)
      return
    }
    const steps: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, PageDown: 6, PageUp: -6 }
    const step = steps[event.key]
    if (!step || !results.length) return
    event.preventDefault()
    const index =
      current && isVisible(panel, active)
        ? Math.min(results.length - 1, Math.max(0, active + step))
        : step > 0
          ? results.findIndex((_, index) => isVisible(panel, index))
          : results.findLastIndex((_, index) => isVisible(panel, index))
    if (index < 0) return
    setHighlight(results[index].key)
    panel.children[index]?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <motion.div
      id={id}
      ref={popup}
      popover={typeof HTMLElement.prototype.showPopover === 'function' ? 'manual' : undefined}
      role="dialog"
      tabIndex={-1}
      aria-label={page.mainModel}
      {...POP}
      inert={!isPresent}
      style={{
        positionAnchor: `--${id}`,
        positionArea: 'bottom span-left',
        positionTryFallbacks: 'flip-block',
        positionTryOrder: 'most-height',
      }}
      className="fixed inset-auto my-1.5 -mr-[21px] ml-0 flex max-h-[calc(100%-12px)] w-[580px] max-w-[calc(100vw-24px)] origin-top-right flex-col overflow-hidden rounded-xl border-0 bg-surface p-0 text-md text-ink shadow-pop"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
        event.preventDefault()
        event.stopPropagation()
        if (query) filter('')
        else onClose()
      }}
      onFocus={(event) => {
        if (event.target === event.currentTarget) input.current?.focus({ preventScroll: true })
      }}
    >
      <div className="m-2.5 flex h-9 shrink-0 items-center gap-2 rounded-md border border-line px-2.5 text-soft transition-shadow focus-within:border-accent/70 focus-within:ring-3 focus-within:ring-accent/10">
        <Icon name="search" />
        <input
          ref={input}
          role="combobox"
          aria-label={menu.search}
          aria-controls={`${id}-results`}
          aria-expanded="true"
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? optionId(active) : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder={menu.search}
          value={query}
          onChange={(event) => filter(event.target.value)}
          onKeyDown={navigate}
          className="min-w-0 flex-1 bg-transparent text-ink caret-accent outline-none placeholder:text-muted"
        />
        {query && (
          <>
            <span role="status" className="text-xs text-muted">
              {menu.results(results.length)}
            </span>
            <button
              type="button"
              aria-label={menu.clear}
              className="grid size-6 place-items-center rounded-sm"
              onClick={() => filter('')}
            >
              <Icon name="close" size={16} />
            </button>
          </>
        )}
      </div>
      <div className="flex min-h-0 max-h-72 border-y border-line">
        <Providers groups={groups} total={total} scope={scope} onSelect={(id) => filter(query, id)} />
        <div
          id={`${id}-results`}
          ref={list}
          role="listbox"
          aria-label={page.mainModel}
          data-model-scroll=""
          className="relative min-w-0 flex-1 scroll-py-1.5 overflow-y-auto overscroll-contain p-1.5"
          onScroll={(event) => {
            if (active >= 0 && !isVisible(event.currentTarget, active)) setHighlight(null)
          }}
        >
          {results.map((row, index) => (
            <ModelOption
              key={row.key}
              id={optionId(index)}
              row={row}
              tokens={tokens}
              isActive={active === index}
              onPick={onPick}
              onHighlight={setHighlight}
            />
          ))}
          {notes.map(({ account, label, note }) => (
            <p key={account.id} className="px-3 py-2 text-sm text-soft wrap-anywhere">
              {label} · {note}
            </p>
          ))}
          {!results.length && !notes.length && (
            <div className="flex flex-col items-center gap-2 p-5 text-sm text-soft">
              <p>{error ?? (lists.length ? menu.noMatches : menu.loading)}</p>
              {lists.length > 0 && (
                <button
                  type="button"
                  className="rounded-md px-2 py-1 text-accent"
                  onClick={() => (total ? filter(query, '') : filter(''))}
                >
                  {total ? menu.showOthers(total) : menu.clear}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      <PickerFooter onAdd={onAdd} />
    </motion.div>
  )
}

interface ProvidersProps {
  groups: ReturnType<typeof modelResults>['groups']
  total: number
  scope: string
  onSelect: (id: string) => void
}

function Providers({ groups, total, scope, onSelect }: ProvidersProps) {
  const menu = strings().models.menu
  const items = [
    { id: '', label: menu.all, icon: <Icon name="layers" />, count: total },
    ...groups.map(({ account, label, matches, note }) => ({
      id: account.id,
      label,
      icon: <ServiceLogo service={account.service} name={account.name} size={20} />,
      count: note ? '…' : matches.length,
    })),
  ]
  return (
    <div
      role="group"
      aria-label={menu.providers}
      data-model-scroll=""
      className="w-[max(166px,11.5em)] shrink-0 overflow-y-auto overscroll-contain border-r border-line bg-canvas p-2"
    >
      {items.map(({ id, label, icon, count }) => (
        <div key={id}>
          <button
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={scope === id}
            onClick={() => onSelect(id)}
            className="flex h-10 w-full items-center gap-2 rounded-md px-2.5 text-left aria-pressed:bg-surface aria-pressed:font-medium aria-pressed:shadow-card"
          >
            <span className="grid w-5 shrink-0 place-items-center">{icon}</span>
            <span className="min-w-0 flex-1 truncate">{label}</span>
            <span className="text-xs font-normal text-muted tabular-nums">{count}</span>
          </button>
          {!id && groups.length > 0 && <p className="mt-3 mb-1 px-2.5 text-xs text-soft">{menu.providers}</p>}
        </div>
      ))}
    </div>
  )
}

interface OptionProps extends Pick<Props, 'onPick'> {
  id: string
  row: ReturnType<typeof modelResults>['results'][number]
  tokens: string[]
  isActive: boolean
  onHighlight: (key: string) => void
}

const ModelOption = memo(function ModelOption({ id, row, tokens, isActive, onPick, onHighlight }: OptionProps) {
  const { key, label, choice, selected } = row
  const prefix = selected || tokens.length ? 0 : choice.model.indexOf('/') + 1
  return (
    <button
      id={id}
      type="button"
      role="option"
      aria-label={choice.model}
      aria-description={label}
      aria-selected={selected}
      data-active={isActive || undefined}
      tabIndex={-1}
      title={`${label} · ${choice.model}`}
      onClick={() => onPick(choice)}
      onPointerMove={(event) => {
        if (event.pointerType === 'mouse' && (event.movementX || event.movementY)) onHighlight(key)
      }}
      className="flex min-h-[39px] w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left data-active:bg-bubble aria-selected:data-active:bg-accent/10 aria-selected:bg-none aria-selected:font-medium aria-selected:text-accent"
    >
      <span className="shrink-0">
        <ModelMark model={choice.model} size={17} />
      </span>
      <span className="min-w-0 flex-1 leading-snug wrap-anywhere">
        {prefix > 0 && <span className="text-soft">{choice.model.slice(0, prefix)}</span>}
        <HighlightText text={choice.model.slice(prefix)} tokens={tokens} />
      </span>
      <span className="max-w-[24%] truncate text-xs font-normal text-soft">
        <HighlightText text={label} tokens={tokens} />
      </span>
      <span className="w-4 shrink-0">{selected && <Icon name="check" size={16} />}</span>
    </button>
  )
})

function PickerFooter({ onAdd }: Pick<Props, 'onAdd'>) {
  const { page, menu } = strings().models
  return (
    <footer className="flex shrink-0 items-center justify-between gap-2 px-3 py-1.5 text-sm text-soft">
      <button type="button" className="flex items-center gap-1.5 rounded-md px-2 py-1.5" onClick={onAdd}>
        <Icon name="plus" size={16} />
        {page.addProvider}
      </button>
      <span
        aria-hidden="true"
        className="flex items-center gap-1 text-xs [&_kbd]:rounded-sm [&_kbd]:border [&_kbd]:border-line [&_kbd]:bg-canvas [&_kbd]:px-1 [&_kbd]:font-sans"
      >
        <kbd>↑</kbd>
        <kbd>↓</kbd>
        {menu.move}
        <kbd className="ml-2">↵</kbd>
        {menu.select}
        <kbd className="ml-2">esc</kbd>
        {strings().ui.close}
      </span>
    </footer>
  )
}

function isVisible(panel: HTMLDivElement, index: number) {
  const button = panel.children[index]
  if (!(button instanceof HTMLElement)) return false
  const middle = button.offsetTop + button.offsetHeight / 2
  return middle >= panel.scrollTop && middle <= panel.scrollTop + panel.clientHeight
}

function modelResults(
  lists: ReturnType<typeof useModelLists>['lists'],
  chosen: ModelChoice | null,
  query: string,
  scope: string,
) {
  const words = strings().models.menu
  const tokens = searchTokens(query.toLowerCase())
  const groups = lists.map(({ account, label, models }) => {
    const values = models?.kind === 'loaded' ? models.value : []
    const note = !models
      ? words.loading
      : models.kind === 'failed'
        ? words.loadFailed(models.message)
        : !values.length
          ? words.noModels
          : null
    const matches = [...new Set(values)].flatMap((model) => {
      const text = `${label} ${model}`.toLowerCase()
      if (!tokens.every((token) => text.includes(token))) return []
      const choice = { accountId: account.id, model }
      return [
        {
          key: JSON.stringify(choice),
          choice,
          label,
          selected: chosen?.accountId === account.id && chosen.model === model,
        },
      ]
    })
    return { account, label, matches, note }
  })
  const total = groups.reduce((count, group) => count + group.matches.length, 0)
  const filtered = groups.filter((group) => !scope || group.account.id === scope)
  const results = filtered.flatMap((group) => group.matches)
  const selected = results.find((row) => row.selected)
  return {
    tokens,
    groups,
    total,
    results: selected ? [selected, ...results.filter((row) => !row.selected)] : results,
    notes: filtered.filter((group) => group.note),
  }
}
