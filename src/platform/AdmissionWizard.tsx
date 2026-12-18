import { useState } from 'react'
import { BIO_MAX, type ExposureItem } from '../../shared/platform/exposure'
import type { Bot } from '../../shared/bot'
import { strings } from '../../shared/strings'
import { BotAvatar } from '../bot/BotAvatar'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { PaneHead } from './PaneHead'
import type { PlatformHandle } from './usePlatform'

interface Props {
  platform: PlatformHandle
  bots: Bot[]
  bioOf: (botId: string) => string
  hasModel: boolean
  onClose: () => void
}

/** 准入向导：平台地址、用户名、要暴露的 bot（手动添加，附简介）、接收 bot——一次带齐，审批的人一次看全。 */
export function AdmissionWizard({ platform, bots, bioOf, hasModel, onClose }: Props) {
  const words = strings().platform.apply
  const connectionWords = strings().platform.connection
  const view = platform.state.view
  const [serverUrl, setServerUrl] = useState('')
  const [username, setUsername] = useState('')
  const saved = view?.exposure ?? []
  const known = new Set(bots.map((bot) => bot.id))
  // it starts from what the plugin saved: at install the butler, marked as receiving
  const [bios, setBios] = useState<Record<string, string>>(() =>
    Object.fromEntries(saved.filter((item) => known.has(item.localBotId)).map((item) => [item.localBotId, item.bio])),
  ) // localBotId → bio; its keys are the exposed bots
  const [receivingBotId, setReceivingBotId] = useState(() => view?.receivingBotId ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const awaiting = view?.admission === 'pending' || view?.connection.kind === 'awaiting'
  const rejected = view?.admission === 'rejected'
  const blocked = view?.minClientBlocked
  const exposed = bots.filter((bot) => bot.id in bios)
  const unexposed = bots.filter((bot) => !(bot.id in bios))

  const add = (bot: Bot) => {
    setBios((current) => ({ ...current, [bot.id]: bioOf(bot.id) }))
    setReceivingBotId((current) => current || bot.id)
  }
  const remove = (botId: string) => {
    setBios((current) => Object.fromEntries(Object.entries(current).filter(([id]) => id !== botId)))
    setReceivingBotId((current) => (current === botId ? (exposed.find((bot) => bot.id !== botId)?.id ?? '') : current))
  }

  const submit = async () => {
    setError('')
    setBusy(true)
    const exposedBots: ExposureItem[] = exposed.map((bot) => ({
      localBotId: bot.id,
      bio: bios[bot.id] ?? '',
      isDefaultReceiving: bot.id === receivingBotId,
    }))
    try {
      await platform.apply({
        serverUrl: serverUrl.trim(),
        platformUsername: username.trim(),
        bots: exposedBots,
        receivingBotId: receivingBotId || exposedBots[0]?.localBotId || '',
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
    setBusy(false)
  }

  if (awaiting)
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <PaneHead title={words.title}>
          <IconButton icon="close" label={strings().ui.close} onClick={onClose} />
        </PaneHead>
        <div className="flex flex-col items-center justify-center gap-3 px-5 py-16 text-center">
          <p className="text-md font-medium">{words.pending}</p>
          <p className="max-w-90 text-sm text-muted">{words.pendingHint}</p>
          <button
            onClick={() => void platform.refresh()}
            className="mt-2 rounded-full border border-line px-4 py-1.5 text-sm active:scale-99"
          >
            {words.retry}
          </button>
        </div>
      </div>
    )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PaneHead title={words.title} sub={words.intro}>
        <IconButton icon="close" label={strings().ui.close} onClick={onClose} />
      </PaneHead>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 pb-5">
        {rejected && (
          <p className="rounded-lg bg-danger/10 p-3 text-sm text-danger">
            {connectionWords.rejected}
            {view?.admissionReason ? ` · ${view.admissionReason}` : ''}
          </p>
        )}
        {blocked && (
          <p className="rounded-lg bg-danger/10 p-3 text-sm text-danger">{connectionWords.blocked(blocked)}</p>
        )}
        <section className="flex flex-col gap-3 rounded-lg bg-surface p-4 shadow-card">
          <h3 className="text-base font-semibold">{words.connection}</h3>
          <div className="grid grid-cols-2 gap-4">
            <Field
              label={words.serverUrl}
              value={serverUrl}
              placeholder="https://platform.example.com"
              onChange={setServerUrl}
            />
            <Field
              label={words.username}
              value={username}
              placeholder={words.usernamePlaceholder}
              onChange={setUsername}
            />
          </div>
        </section>
        <section className="flex flex-col gap-3 rounded-lg bg-surface p-4 shadow-card">
          <div>
            <h3 className="text-base font-semibold">{words.bots}</h3>
            <p className="mt-0.5 text-sm text-soft">{words.botsHint}</p>
          </div>
          {exposed.length === 0 && (
            <p className="rounded-md border border-dashed border-line py-6 text-center text-sm text-muted">
              {words.emptyBots}
            </p>
          )}
          {exposed.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-xs text-soft">{words.receivingLegend(words.receiving, words.receivingHint)}</p>
              {exposed.map((bot) => (
                <div
                  key={bot.id}
                  className="grid grid-cols-[auto_32px_auto_minmax(0,1fr)_auto] items-center gap-3 rounded-md bg-canvas p-2.5 shadow-ring"
                >
                  <input
                    type="radio"
                    name="platform-receiving"
                    checked={bot.id === receivingBotId}
                    onChange={() => setReceivingBotId(bot.id)}
                    title={words.receivingHint}
                    aria-label={words.receivingOf(bot.name)}
                    className="accent-accent"
                  />
                  <BotAvatar bot={bot} size={32} />
                  <span title={bot.name} className="max-w-32 truncate text-md font-medium">
                    {bot.name}
                  </span>
                  <label className="flex min-w-0 items-center gap-1.5 rounded-md bg-surface px-2.5 py-1.5 shadow-ring">
                    <Icon name="pencil" size={13} className="shrink-0 text-soft" />
                    <input
                      value={bios[bot.id] ?? ''}
                      onChange={(event) =>
                        setBios((current) => ({ ...current, [bot.id]: event.target.value.slice(0, BIO_MAX) }))
                      }
                      aria-label={words.bioOf(bot.name)}
                      placeholder={words.bioHint}
                      className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-muted"
                    />
                  </label>
                  <IconButton
                    icon="close"
                    label={words.removeOf(bot.name)}
                    iconSize={14}
                    onClick={() => remove(bot.id)}
                  />
                </div>
              ))}
            </div>
          )}
          {unexposed.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-soft">{strings().platform.exposure.add}</span>
              {unexposed.map((bot) => (
                <button
                  key={bot.id}
                  onClick={() => add(bot)}
                  className="flex h-7 items-center gap-1.5 rounded-full bg-canvas pr-2.5 pl-1 text-sm shadow-ring active:scale-99"
                >
                  <BotAvatar bot={bot} size={20} />
                  {bot.name}
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
      <div className="flex items-center gap-3 border-t border-line px-5 py-3">
        {(error || !hasModel) && (
          <p data-error={error ? '' : undefined} className="min-w-0 flex-1 text-sm text-muted data-error:text-danger">
            {error ? words.failed(error) : words.needModel}
          </p>
        )}
        {!error && hasModel && <span className="flex-1" />}
        <button
          onClick={() => void submit()}
          disabled={busy || !serverUrl.trim() || !username.trim() || exposed.length === 0}
          className="rounded-full bg-ink px-5 py-2 text-sm font-medium text-white aria-disabled:opacity-40 active:scale-99"
        >
          {busy ? words.submitting : words.submit}
        </button>
      </div>
    </div>
  )
}

function Field({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string
  value: string
  placeholder: string
  onChange: (value: string) => void
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-sm text-soft">{label}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="min-w-0 rounded-md border border-line bg-canvas px-3 py-2 text-md outline-none placeholder:text-muted"
      />
    </label>
  )
}
