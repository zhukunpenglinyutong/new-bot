import { useState } from 'react'
import type { Bot } from '../../shared/bot'
import type { AppBridge } from '../../shared/bridge'
import type { Delegation } from '../../shared/platform/delegation'
import type { PlatformView } from '../../shared/platform/view'
import { strings } from '../../shared/strings'
import { ipcErrorMessage } from '../ipcErrorMessage'

interface Props {
  bridge: AppBridge
  delegationId: string
  recommended: { botId: string; name: string }
  candidates: { botId: string; name: string }[]
}

/** 「开工」：没开自动开工时，一件委派等用户在这里挑一个 Bot、点了才开始。路由卡和任务板的详情里各放一个。 */
export function StartDelegation({ bridge, delegationId, recommended, candidates }: Props) {
  const words = strings().platform.routingCard
  const options = [recommended, ...candidates.filter((candidate) => candidate.botId !== recommended.botId)]
  const [picked, setPicked] = useState(recommended.botId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const start = async () => {
    setBusy(true)
    setError('')
    try {
      await bridge.assignDelegation(delegationId, picked)
    } catch (cause) {
      setError(ipcErrorMessage(cause))
    }
    setBusy(false)
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {options.map((option) => (
        <button
          key={option.botId}
          aria-pressed={picked === option.botId}
          onClick={() => setPicked(option.botId)}
          className="flex h-7 items-center rounded-full border border-line px-2.5 text-xs aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white"
        >
          {option.name}
        </button>
      ))}
      <button
        disabled={busy}
        onClick={() => void start()}
        className="flex h-7 items-center rounded-full bg-ink px-3 text-xs font-medium text-white aria-disabled:opacity-40 active:scale-99"
      >
        {words.start}
      </button>
      {error && <p className="w-full text-xs text-danger">{error}</p>}
    </div>
  )
}

/** 任务板的详情里的那一个：推荐的是这件委派点名的 Bot（没点名的落接收 Bot），候选是清单里的其余 Bot。 */
export function StartReceivedDelegation({
  bridge,
  delegation,
  bots,
  view,
}: {
  bridge: AppBridge
  delegation: Delegation
  bots: Bot[]
  view: PlatformView
}) {
  const nameOf = (botId: string) => bots.find((bot) => bot.id === botId)?.name ?? botId
  const recommendedBotId = delegation.toBotId?.split(':')[1] ?? view.receivingBotId ?? ''
  const candidates = view.exposure
    .filter((item) => item.localBotId !== recommendedBotId)
    .map((item) => ({ botId: item.localBotId, name: nameOf(item.localBotId) }))
  return (
    <StartDelegation
      bridge={bridge}
      delegationId={delegation.id}
      recommended={{ botId: recommendedBotId, name: nameOf(recommendedBotId) }}
      candidates={candidates}
    />
  )
}
