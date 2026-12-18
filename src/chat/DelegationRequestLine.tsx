import { useState } from 'react'
import type { ExtractEntry } from '../../shared/platform/view'
import { strings } from '../../shared/strings'
import { timeLabel } from '../timeLabel'
import { usePlatformContext } from '../platform/PlatformContext'
import { StartDelegation } from '../platform/StartDelegation'

type DelegationRequestEntry = ExtractEntry<'delegation-request'>

interface Props {
  entry: DelegationRequestEntry
  now: number
}

/** 平台委派的路由卡：到达、路由中、改派、拒绝、超时开工各状态的折叠行；等路由时用户本人挑一个 Bot 点「开工」，或者拒绝。
 * 返工的单显示第几轮与退回说明，转给别人的收起并写明去向。 */
export function DelegationRequestLine({ entry, now }: Props) {
  const words = strings().platform.routingCard
  const { bridge, statusOf, autoStart } = usePlatformContext()
  const delegation = statusOf(entry.delegationId)
  const status = delegation?.status ?? 'accepted'
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const outcome =
    status === 'rejected'
      ? words.rejected(delegation?.rejectReason ?? '')
      : delegation?.relayFrom
        ? words.relayedAway(delegation.relayFrom.userName)
        : status === 'running' && delegation?.executorBotName
          ? words.assigned(delegation.executorBotName)
          : status === 'completed' || status === 'approved' || status === 'closed' || status === 'failed'
            ? words.assigned(delegation?.executorBotName ?? entry.recommendedBotName)
            : autoStart
              ? words.routing
              : words.waiting
  return (
    <div className="my-1 max-w-[min(600px,80%)] self-start rounded-xl bg-surface px-3.5 py-2.5 text-sm">
      <p className="text-xs text-muted">
        {words.from(entry.fromUserName)} · {timeLabel(entry.at, now)}
      </p>
      <p className="mt-0.5 font-medium">
        {entry.title}
        {entry.round ? (
          <span className="ml-2 text-xs font-normal text-soft">
            {strings().platform.board.reworkRound(entry.round)}
          </span>
        ) : null}
      </p>
      {entry.reworkNote && (
        <p className="mt-0.5 text-xs text-muted">{strings().platform.board.reworkNoteLine(entry.reworkNote)}</p>
      )}
      <p className="mt-0.5 line-clamp-2 whitespace-pre-wrap text-soft">{entry.instruction}</p>
      <p className="mt-1 text-xs text-muted">
        {words.recommended(entry.recommendedBotName)}
        {entry.attachments?.length
          ? ` · ${words.attachments(strings().platform.board.attachmentsJoin(entry.attachments))}`
          : ''}
      </p>
      <p className="mt-1 text-sm text-soft">{outcome}</p>
      {status === 'accepted' && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <StartDelegation
            bridge={bridge}
            delegationId={entry.delegationId}
            recommended={{ botId: entry.recommendedBotId, name: entry.recommendedBotName }}
            candidates={entry.candidates}
          />
          {rejecting ? (
            <div className="flex w-full gap-2">
              <input
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder={strings().platform.board.rejectPrompt}
                className="min-w-0 flex-1 rounded-md border border-line px-2 py-1 text-sm outline-none"
              />
              <button
                disabled={!reason.trim()}
                onClick={() => {
                  setRejecting(false)
                  void bridge.rejectDelegation(entry.delegationId, reason.trim()).catch(() => undefined)
                }}
                className="rounded-full bg-danger px-3 py-1 text-xs font-medium text-white aria-disabled:opacity-40 active:scale-99"
              >
                {strings().platform.board.reject}
              </button>
            </div>
          ) : (
            <button
              onClick={() => setRejecting(true)}
              className="rounded-full border border-line px-2.5 py-0.5 text-xs active:scale-99"
            >
              {strings().platform.board.reject}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
