import { AnimatePresence } from 'motion/react'
import { useRef, useState } from 'react'
import type { Bot } from '../../shared/bot'
import type { AppBridge } from '../../shared/bridge'
import { CUSTOM_PROMPT_MAX_CHARS } from '../../shared/limits'
import { strings } from '../../shared/strings'
import { ipcErrorMessage, type Loaded } from '../ipcErrorMessage'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { useFlash } from '../ui/useFlash'
import { useReadOnMount } from '../ui/useReadOnMount'
import { BotAvatar } from './BotAvatar'
import { PanelSectionTitle } from './PanelCard'
import type { PromptDrafts } from './promptDrafts'

interface Props {
  bot: Bot
  bridge: Pick<AppBridge, 'getCustomPrompt' | 'setCustomPrompt'>
  drafts: PromptDrafts
}

export function CustomPrompt({ bot, bridge, drafts }: Props) {
  const words = strings().bot.customPrompt
  const [prompt, setPrompt] = useState<Loaded<string>>()
  const [isEditing, setIsEditing] = useState(false)
  const [notice, flash] = useFlash<string>()
  const read = () => bridge.getCustomPrompt(bot.id)
  const loaded = (value: string) => setPrompt((current) => current ?? { kind: 'loaded', value })
  const failed = (error: unknown) =>
    setPrompt((current) => current ?? { kind: 'failed', message: ipcErrorMessage(error) })
  useReadOnMount(read, loaded, failed)

  const retry = () => {
    setPrompt(undefined)
    read().then(loaded, failed)
  }
  const open = () => setIsEditing(true)
  const saved = (value: string) => {
    setPrompt({ kind: 'loaded', value })
    setIsEditing(false)
    flash(value ? words.saved(bot.name) : words.cleared(bot.name))
  }

  if (prompt?.kind !== 'loaded') {
    return (
      <>
        <PanelSectionTitle>{words.title}</PanelSectionTitle>
        {prompt ? (
          <div className="flex items-center gap-2 text-sm">
            <p role="alert" className="flex-1 wrap-anywhere text-danger">
              {prompt.message}
            </p>
            <button type="button" className="rounded-md bg-bubble px-3 py-1" onClick={retry}>
              {words.retry}
            </button>
          </div>
        ) : (
          <p role="status" className="text-sm text-soft">
            {words.loading}
          </p>
        )}
      </>
    )
  }

  const text = prompt.value
  return (
    <>
      <PanelSectionTitle>
        <span className="flex items-center justify-between">
          {words.title}
          <button
            type="button"
            onClick={open}
            className="-my-1 -mr-1.5 flex items-center gap-1 rounded-sm px-1.5 py-1 text-sm"
          >
            <Icon name={text ? 'pencil' : 'plus'} size={15} />
            {text ? words.edit : words.add}
          </button>
        </span>
      </PanelSectionTitle>
      <button
        type="button"
        aria-label={words.editFor(bot.name)}
        onClick={open}
        className="flex w-full flex-col rounded-lg bg-surface px-3.5 py-3 text-left shadow-ring"
      >
        <span
          data-empty={!text || undefined}
          className="line-clamp-3 text-md leading-[1.65] whitespace-pre-line wrap-anywhere data-empty:text-soft"
        >
          {text ? text.trim().replace(/\n+/g, '\n') : words.empty(bot.name)}
        </span>
        <span className="mt-2 flex items-center gap-1.5 text-xs wrap-anywhere text-soft">
          {notice ? (
            <span role="status">{notice}</span>
          ) : (
            <>
              <Icon name="lock" size={14} />
              {words.scope}
            </>
          )}
        </span>
      </button>
      <AnimatePresence>
        {isEditing && (
          <PromptDialog
            bot={bot}
            bridge={bridge}
            drafts={drafts}
            initial={text}
            onSaved={saved}
            onClose={() => setIsEditing(false)}
          />
        )}
      </AnimatePresence>
    </>
  )
}

interface DialogProps extends Props {
  initial: string
  onSaved: (value: string) => void
  onClose: () => void
}

function PromptDialog({ bot, bridge, drafts, initial, onSaved, onClose }: DialogProps) {
  const words = strings().bot.customPrompt
  const [draft, setDraft] = useState(() => drafts.read(bot.id) ?? { text: initial, previous: '' })
  const [isPreview, setIsPreview] = useState(false)
  const [isConfirming, setIsConfirming] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [failure, setFailure] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const { text, previous } = draft
  const value = text.trim() ? text : ''
  const isDirty = value !== initial
  const isTooLong = text.length > CUSTOM_PROMPT_MAX_CHARS
  const canSave = isDirty && !isTooLong && !isSaving && !isConfirming

  const change = (text: string, previous = '') => {
    const next = { text, previous }
    drafts.change(bot.id, next)
    setDraft(next)
    setFailure('')
  }
  const discard = () => {
    drafts.clear(bot.id, draft)
    onClose()
  }
  const requestClose = () => {
    if (isSaving) return
    if (isDirty) setIsConfirming(true)
    else discard()
  }
  const save = async () => {
    if (!canSave) return
    setIsSaving(true)
    setFailure('')
    try {
      await bridge.setCustomPrompt(bot.id, value)
      drafts.clear(bot.id, draft)
      onSaved(value)
    } catch (error) {
      setFailure(ipcErrorMessage(error))
      setIsSaving(false)
    }
  }

  return (
    <Dialog
      labelledBy="custom-prompt-title"
      onClose={requestClose}
      onKeyDown={(event) => {
        if (isConfirming || isSaving) return
        if (event.key === 'Escape' && !event.nativeEvent.isComposing && isPreview) {
          event.preventDefault()
          setIsPreview(false)
        }
        if (event.key === 'Enter' && !event.nativeEvent.isComposing && (event.metaKey || event.ctrlKey)) {
          event.preventDefault()
          save()
        }
      }}
      className="max-h-[calc(100dvh-32px)] w-[560px] max-w-[calc(100vw-32px)] overflow-y-auto rounded-2xl bg-surface p-0"
    >
      <div className="p-6">
        <header className="flex items-center gap-3">
          <BotAvatar bot={bot} size={48} />
          <div className="min-w-0 flex-1">
            <h2 id="custom-prompt-title" className="text-xl leading-snug font-semibold">
              {isPreview ? words.previewTitle : words.title}
            </h2>
            <p className="mt-0.5 flex items-center gap-2 text-sm text-soft">
              <span className="truncate">{bot.name}</span>
              <span className="size-1 shrink-0 rounded-full bg-current" />
              <span className="shrink-0">{words.chatOnly}</span>
            </p>
          </div>
          <IconButton
            icon="close"
            label={strings().ui.close}
            disabled={isSaving}
            onClick={requestClose}
            className="-mt-1 -mr-2 self-start"
          />
        </header>
        <p className="mt-5 mb-3 text-md text-soft">{isPreview ? words.previewHint : words.hint}</p>
        <div className="h-[clamp(200px,28vh,290px)]">
          {isPreview ? (
            <PromptPreview bot={bot} text={value} />
          ) : (
            <div className="flex h-full flex-col overflow-hidden rounded-lg border border-hover transition-colors duration-150 focus-within:border-accent">
              <textarea
                ref={(element) => {
                  field.current = element
                  if (element) element.autofocus = true
                }}
                autoFocus
                aria-label={words.title}
                aria-invalid={isTooLong}
                readOnly={isSaving}
                spellCheck={false}
                value={text}
                onChange={(event) => change(event.target.value)}
                placeholder={words.placeholder(bot.name)}
                className="min-h-0 w-full flex-1 resize-none px-4 pt-3.5 pb-1 text-base leading-[1.78] caret-accent outline-none placeholder:text-muted"
              />
              <div className="flex h-10 items-center pt-1 pr-3.5 pb-2 pl-2">
                {(text || previous) && (
                  <button
                    type="button"
                    disabled={isSaving}
                    className="rounded-sm px-2 py-1 text-sm text-soft"
                    onClick={() => {
                      change(previous, text)
                      field.current?.focus()
                    }}
                  >
                    {previous ? words.undo : words.clear}
                  </button>
                )}
                <span className="ml-auto text-xs text-soft tabular-nums">{words.count(text.length)}</span>
              </div>
            </div>
          )}
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-sm text-soft">
          <Icon name="lock" size={15} />
          {words.permission}
        </p>
        {(isTooLong || failure) && (
          <p role="alert" className="mt-2 text-sm wrap-anywhere text-danger">
            {isTooLong ? strings().harness.customPromptTooLong(CUSTOM_PROMPT_MAX_CHARS) : failure}
          </p>
        )}
        <footer className="mt-6 flex items-center gap-2">
          <button
            type="button"
            aria-pressed={isPreview}
            disabled={isSaving}
            onClick={() => setIsPreview(!isPreview)}
            className="mr-auto -ml-2 flex items-center gap-1.5 rounded-sm px-2 py-1 text-sm text-soft"
          >
            <Icon name={isPreview ? 'arrowLeft' : 'eye'} size={16} />
            {isPreview ? words.back : words.preview}
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={requestClose}
            className="h-9 min-w-[68px] rounded-md border border-hover px-4 text-md"
          >
            {strings().ui.cancel}
          </button>
          <button
            type="button"
            title={words.saveShortcut}
            disabled={!canSave}
            onClick={save}
            className="h-9 min-w-[68px] rounded-md bg-ink px-4 text-md text-canvas disabled:opacity-40"
          >
            {isSaving ? words.saving : words.save}
          </button>
        </footer>
      </div>
      <AnimatePresence>
        {isConfirming && (
          <ConfirmDialog
            title={words.discardTitle}
            body={words.discardBody}
            confirmLabel={words.discard}
            onConfirm={discard}
            onClose={() => setIsConfirming(false)}
          />
        )}
      </AnimatePresence>
    </Dialog>
  )
}

function PromptPreview({ bot, text }: { bot: Bot; text: string }) {
  const words = strings().bot.customPrompt
  return (
    <div className="h-full overflow-y-auto rounded-lg bg-canvas px-4 py-3.5 text-md leading-relaxed wrap-anywhere select-text">
      <h3 className="mb-1 font-semibold">{words.builtIn}</h3>
      <p className="text-sm whitespace-pre-wrap text-soft">{words.excerpt(bot.name)}</p>
      {text && (
        <div className="mt-2.5 border-t border-line pt-2.5">
          <h3 className="mb-1 font-semibold">{words.title}</h3>
          <p className="whitespace-pre-wrap">{text}</p>
        </div>
      )}
    </div>
  )
}
