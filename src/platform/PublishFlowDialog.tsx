import { useState } from 'react'
import type { Bot } from '../../shared/bot'
import type { Flow } from '../../shared/flow'
import type { AppBridge } from '../../shared/bridge'
import type { SharedFlow } from '../../shared/platform/sharedFlow'
import { strings } from '../../shared/strings'
import { Dialog } from '../ui/Dialog'
import type { PlatformHandle } from './usePlatform'

interface Props {
  bridge: AppBridge
  bots: Bot[]
  flowsOf: (botId: string) => Flow[]
  onClose: () => void
}

/** Publish a flow: pick a local flow of one of your bots and send it to the library, saying what it depends on. */
export function PublishFlowDialog({
  bridge,
  platform,
  bots,
  flowsOf,
  onClose,
  onPublished,
}: Props & {
  platform: PlatformHandle
  onPublished: (name: string) => Promise<void> | void
}) {
  const words = strings().platform.flows
  const [botId, setBotId] = useState(platform.state.view?.publishingBotId ?? '')
  const [flowId, setFlowId] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const publish = async () => {
    if (busy) return // a double click on a slow publish would send two flows: the button does nothing until the first one is back
    setBusy(true)
    setError('')
    try {
      const detail = await bridge.publishSharedFlow(botId, flowId, note)
      await onPublished(detail.flow.name)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setBusy(false)
    }
  }
  return (
    <Dialog labelledBy="publish-flow-title" onClose={onClose} className="w-[min(480px,94vw)] rounded-xl bg-canvas p-5">
      <h3 id="publish-flow-title" className="text-lg font-semibold">
        {words.publish}
      </h3>
      <LocalFlowPick
        bots={bots}
        flowsOf={flowsOf}
        botId={botId}
        flowId={flowId}
        onPick={(bot, flow) => {
          setBotId(bot)
          setFlowId(flow)
        }}
      />
      <label className="mt-3 block text-md">
        {words.dependencyNote}
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={2}
          placeholder={words.dependencyHint}
          className="mt-1 w-full resize-none rounded-md border border-line px-3 py-2 text-sm outline-none"
        />
      </label>
      {error && <p className="mt-3 rounded-card bg-danger/10 p-2.5 text-sm text-danger">{error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button onClick={onClose} className="h-9 rounded-full bg-bubble px-4 text-md">
          {strings().ui.cancel}
        </button>
        <button
          onClick={() => void publish()}
          disabled={!botId || !flowId || busy}
          className="h-9 rounded-full bg-ink px-5 text-md font-medium text-white aria-disabled:opacity-40 active:scale-99"
        >
          {words.publish}
        </button>
      </div>
      <p className="mt-3 text-xs text-muted">{words.reviewPending}</p>
    </Dialog>
  )
}

/** Publish a new version: the author picks the local flow they changed, from one of their bots, and it goes out as this flow's next version. */
export function PublishFlowVersionDialog({
  flow,
  bridge,
  bots,
  flowsOf,
  onClose,
  onPublished,
}: Props & { flow: SharedFlow; onPublished: (version: number) => Promise<void> | void }) {
  const words = strings().platform.flows
  // what the author changed is the flow of the same name: it is the default pick when the bot changes too
  const sameNamed = (botId: string) => flowsOf(botId).find((candidate) => candidate.name === flow.name)?.id ?? ''
  const firstBot = bots.find((bot) => sameNamed(bot.id))?.id ?? ''
  const [botId, setBotId] = useState(firstBot)
  const [flowId, setFlowId] = useState(sameNamed(firstBot))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const publish = async () => {
    if (busy) return // a double click on a slow publish would send two versions: the button does nothing until the first one is back
    setBusy(true)
    setError('')
    try {
      const detail = await bridge.publishFlowVersion(flow.id, botId, flowId)
      await onPublished(detail.flow.latestVersion)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setBusy(false)
    }
  }
  return (
    <Dialog
      labelledBy="publish-flow-version-title"
      onClose={onClose}
      className="w-[min(480px,94vw)] rounded-xl bg-canvas p-5"
    >
      <h3 id="publish-flow-version-title" className="text-lg font-semibold">
        {words.newVersion} · {flow.name}
      </h3>
      <LocalFlowPick
        bots={bots}
        flowsOf={flowsOf}
        botId={botId}
        flowId={flowId}
        onPick={(bot) => {
          setBotId(bot)
          setFlowId(sameNamed(bot))
        }}
      />
      {error && <p className="mt-3 rounded-card bg-danger/10 p-2.5 text-sm text-danger">{error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button onClick={onClose} className="h-9 rounded-full bg-bubble px-4 text-md">
          {strings().ui.cancel}
        </button>
        <button
          onClick={() => void publish()}
          disabled={!botId || !flowId || busy}
          className="h-9 rounded-full bg-ink px-5 text-md font-medium text-white aria-disabled:opacity-40 active:scale-99"
        >
          {words.newVersion}
        </button>
      </div>
      <p className="mt-3 text-xs text-muted">{words.reviewPending}</p>
    </Dialog>
  )
}

/** 从自己的 Bot 挑一个本地流程：发布流程、发新版本都用它。 */
function LocalFlowPick({
  bots,
  flowsOf,
  botId,
  flowId,
  onPick,
}: {
  bots: Bot[]
  flowsOf: (botId: string) => Flow[]
  botId: string
  flowId: string
  onPick: (botId: string, flowId: string) => void
}) {
  const words = strings().platform.flows
  return (
    <>
      <label className="mt-3 flex items-center gap-3 text-md">
        {words.publishFrom}
        <select
          value={botId}
          onChange={(event) => onPick(event.target.value, '')}
          className="min-w-0 flex-1 rounded-md border border-line px-2 py-1.5 text-sm"
        >
          <option value="">—</option>
          {bots.map((bot) => (
            <option key={bot.id} value={bot.id}>
              {bot.name}
            </option>
          ))}
        </select>
      </label>
      <label className="mt-3 flex items-center gap-3 text-md">
        {words.publishPick('')}
        <select
          value={flowId}
          onChange={(event) => onPick(botId, event.target.value)}
          className="min-w-0 flex-1 rounded-md border border-line px-2 py-1.5 text-sm"
        >
          <option value="">—</option>
          {flowsOf(botId).map((flow) => (
            <option key={flow.id} value={flow.id}>
              {flow.name}
            </option>
          ))}
        </select>
      </label>
    </>
  )
}
