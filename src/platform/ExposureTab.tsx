import { useState } from 'react'
import { BIO_MAX, type ExposureItem, type RoutingMode } from '../../shared/platform/exposure'
import { strings } from '../../shared/strings'
import type { Bot } from '../../shared/bot'
import { Icon } from '../ui/Icon'
import { Pill } from '../ui/Pill'
import { Switch } from '../ui/Switch'
import { useFlash } from '../ui/useFlash'
import { BotAvatar } from '../bot/BotAvatar'
import { PaneHead } from './PaneHead'
import type { PlatformHandle } from './usePlatform'

interface Props {
  platform: PlatformHandle
  bots: Bot[]
  /** 简介默认值：职责第一句（App 从各自的面板里拿）。 */
  bioOf: (botId: string) => string
  mainBotId: string
}

/** 清单与角色：Bot 卡片网格（简介、接收、命令开关）、添加 chips、路由两张单选卡、脏了才出现的保存条。 */
export function ExposureTab({ platform, bots, bioOf, mainBotId }: Props) {
  const words = strings().platform.exposure
  const view = platform.state.view
  const exposure = view?.exposure ?? []
  const [draft, setDraft] = useState<ExposureItem[]>(exposure)
  const [publishingBotId, setPublishingBotId] = useState(view?.publishingBotId ?? mainBotId)
  const [routingMode, setRoutingMode] = useState<RoutingMode>(view?.routingMode ?? 'butler')
  const [autoStart, setAutoStart] = useState(view?.autoStart ?? false)
  const [flash, say] = useFlash<string>()
  const dirty =
    JSON.stringify(draft) !== JSON.stringify(exposure) ||
    publishingBotId !== (view?.publishingBotId ?? mainBotId) ||
    routingMode !== (view?.routingMode ?? 'butler') ||
    autoStart !== (view?.autoStart ?? false)
  const add = (bot: Bot) => {
    if (draft.some((item) => item.localBotId === bot.id)) return
    setDraft([...draft, { localBotId: bot.id, bio: bioOf(bot.id), isDefaultReceiving: false }])
  }
  const save = async () => {
    try {
      const receiving = draft.some((item) => item.isDefaultReceiving)
        ? draft
        : draft.map((item) => ({ ...item, isDefaultReceiving: item.localBotId === mainBotId }))
      await platform.setExposure(receiving)
      await platform.setPrefs({ publishingBotId, routingMode, autoStart })
      say(strings().platform.settings.saved)
    } catch (cause) {
      say(cause instanceof Error ? cause.message : String(cause))
    }
  }
  const unexpose = (localBotId: string) => {
    const next = draft.filter((item) => item.localBotId !== localBotId)
    const receiving = next.some((item) => item.isDefaultReceiving)
      ? next
      : next.map((item) => ({ ...item, isDefaultReceiving: item.localBotId === mainBotId }))
    setDraft(receiving)
  }
  const commandsAllowedGlobally = view?.org?.allowTaskCommands ?? false
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <PaneHead title={words.title} sub={words.intro} />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-5">
        <div className="grid grid-cols-2 content-start gap-2.5">
          {draft.map((item) => {
            const bot = bots.find((candidate) => candidate.id === item.localBotId)
            return (
              <section
                key={item.localBotId}
                className="grid grid-cols-[44px_1fr_auto] items-start gap-2.5 rounded-lg bg-surface p-3.5 shadow-card"
              >
                {bot ? <BotAvatar bot={bot} size={44} /> : <span className="size-11 rounded-md bg-bubble" />}
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-1.5 text-md font-semibold">
                    {bot?.name ?? item.localBotId}
                    {item.isDefaultReceiving && <Pill tone="ok">{words.receivingTag}</Pill>}
                    {!item.isDefaultReceiving && (
                      <button
                        onClick={() =>
                          setDraft((current) =>
                            current.map((each) => ({
                              ...each,
                              isDefaultReceiving: each.localBotId === item.localBotId,
                            })),
                          )
                        }
                        className="rounded-full px-2 py-0.5 text-xs text-accent"
                      >
                        {words.setReceiving}
                      </button>
                    )}
                  </p>
                </div>
                <button
                  onClick={() => unexpose(item.localBotId)}
                  title={words.removeNote}
                  className="grid size-6 place-items-center rounded-full text-muted"
                >
                  <Icon name="close" size={13} />
                </button>
                <label className="col-span-3 flex items-center gap-1.5 rounded-md bg-canvas px-2.5 py-1.5 shadow-ring">
                  <Icon name="pencil" size={13} className="shrink-0 text-soft" />
                  <input
                    value={item.bio}
                    maxLength={BIO_MAX}
                    aria-label={words.bioOf(bot?.name ?? item.localBotId)}
                    onChange={(event) =>
                      setDraft((current) =>
                        current.map((each) =>
                          each.localBotId === item.localBotId ? { ...each, bio: event.target.value } : each,
                        ),
                      )
                    }
                    placeholder={words.bioPlaceholder}
                    className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-muted"
                  />
                </label>
                <div className="col-span-3 flex items-center gap-2 text-xs text-soft">
                  <span>{words.commandsBot}</span>
                  {/* 组织开了才有按 bot 覆盖的意义：开 = 允许（缺省跟组织走），关 = 这个 bot 明确禁 */}
                  <Switch
                    label={words.commandsBot}
                    isOn={commandsAllowedGlobally ? item.allowTaskCommands !== false : commandsAllowedGlobally}
                    disabled={!commandsAllowedGlobally}
                    onChange={(on) =>
                      setDraft((current) =>
                        current.map((each) =>
                          each.localBotId === item.localBotId ? { ...each, allowTaskCommands: on } : each,
                        ),
                      )
                    }
                  />
                  {!commandsAllowedGlobally && <span className="text-muted">{words.commandsDisallowed}</span>}
                </div>
              </section>
            )
          })}
        </div>
        {draft.length === 0 && <p className="py-8 text-center text-sm text-muted">{words.empty}</p>}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-soft">{words.add}</span>
          {bots
            .filter((bot) => !draft.some((item) => item.localBotId === bot.id))
            .map((bot) => (
              <button
                key={bot.id}
                onClick={() => add(bot)}
                className="flex h-7 items-center gap-1.5 rounded-full bg-surface pr-2.5 pl-1 text-sm shadow-ring"
              >
                <BotAvatar bot={bot} size={20} />
                {bot.name}
              </button>
            ))}
        </div>
        <section className="mt-3 grid grid-cols-2 gap-2.5 rounded-lg bg-surface p-3.5 shadow-card">
          {(
            [
              { value: 'butler', label: words.routingButler, hint: words.routingButlerHint },
              { value: 'direct', label: words.routingDirect, hint: words.routingDirectHint },
            ] as const
          ).map((option) => (
            <label
              key={option.value}
              className="flex items-start gap-2.5 rounded-md bg-canvas p-3 shadow-ring has-checked:bg-surface has-checked:ring-2 has-checked:ring-accent"
            >
              <input
                type="radio"
                name="platform-routing"
                checked={routingMode === option.value}
                onChange={() => setRoutingMode(option.value)}
                className="mt-0.5 accent-accent"
              />
              <span>
                <b className="block text-sm font-semibold">{option.label}</b>
                <span className="mt-0.5 block text-xs leading-relaxed text-soft">{option.hint}</span>
              </span>
            </label>
          ))}
          <div className="col-span-2 flex items-center gap-2.5 border-t border-line pt-2.5 text-sm">
            <span className="text-soft">{words.publishing}</span>
            <select
              value={publishingBotId}
              onChange={(event) => setPublishingBotId(event.target.value)}
              className="rounded-full border border-line bg-surface px-2.5 py-1 text-sm font-medium"
            >
              {bots.map((bot) => (
                <option key={bot.id} value={bot.id}>
                  {bot.name}
                </option>
              ))}
            </select>
            <span className="text-xs text-soft">{words.publishingHint}</span>
          </div>
          <div className="col-span-2 flex items-center gap-2.5 border-t border-line pt-2.5 text-sm">
            <span className="shrink-0 text-soft whitespace-nowrap">{words.autoStart}</span>
            <Switch label={words.autoStart} isOn={autoStart} onChange={setAutoStart} />
            <span className="text-xs text-soft">{words.autoStartHint}</span>
          </div>
        </section>
        {commandsAllowedGlobally && (
          <p className="mt-2 text-xs text-muted">
            {words.commandsOrg} · {words.tasksCommandHint}
          </p>
        )}
        {flash && <p className="mt-2 text-sm text-accent">{flash}</p>}
        {dirty && (
          <div className="sticky bottom-0 -mx-5 -mb-5 mt-3 flex items-center gap-2.5 border-t border-line bg-canvas px-5 py-2.5 text-sm text-soft">
            <Icon name="pencil" size={14} />
            {words.unsaved}
            <span className="flex-1" />
            <button
              onClick={() => {
                setDraft(exposure)
                setPublishingBotId(view?.publishingBotId ?? mainBotId)
                setRoutingMode(view?.routingMode ?? 'butler')
                setAutoStart(view?.autoStart ?? false)
              }}
              className="rounded-full px-3 py-1 text-sm"
            >
              {words.discard}
            </button>
            <button
              onClick={() => void save()}
              className="rounded-full bg-ink px-4 py-1 text-sm font-medium text-white active:scale-99"
            >
              {strings().platform.settings.save}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
